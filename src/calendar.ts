import ICAL from 'ical.js';
import { t } from './i18n';
import { dayStart, Item, moveDay } from './model';

export interface CalendarSource { name: string; url: string; color: string }
export const DEFAULT_CALENDAR_COLOR = '#4285f4';
type TimerHost = Pick<Window, 'setTimeout' | 'clearTimeout'>;

const REFRESH_MS = 15 * 60000;
// Focus/visibility refreshes are skipped if the last attempt is more recent than this.
const MIN_REFRESH_GAP_MS = 60000;
// Old daily series have to be walked from their first occurrence; stop runaway rules.
const MAX_OCCURRENCES = 20000;

/** Google exposes `webcal://` links for the same HTTPS feed. */
export const calendarUrl = (url: string) => url.trim().replace(/^webcal:\/\//i, 'https://');
/** Google Calendar page links need a signed-in browser; only the `/calendar/ical/…` secret address is a feed. */
export const isGoogleWebLink = (url: string) => /^https:\/\/calendar\.google\.com\//i.test(calendarUrl(url)) && !/^https:\/\/calendar\.google\.com\/calendar\/ical\//i.test(calendarUrl(url));

async function fetchFeed(request: (url: string) => Promise<string>, url: string): Promise<string> {
  if (isGoogleWebLink(url)) throw new Error(t("Googleカレンダーの「iCal形式の非公開URL」を指定してください（…/calendar/ical/…/basic.ics）。"));
  let text: string;
  try { text = await request(calendarUrl(url)); }
  catch (error) {
    // Obsidian's requestUrl reports HTTP failures as "Request failed, status N".
    const status = (error instanceof Error ? error.message : String(error)).match(/status (\d{3})/)?.[1];
    throw status ? new Error(t("URLにアクセスできません（HTTP {0}）。iCal形式の非公開URLか確認してください。", status)) : error;
  }
  if (!/^\s*BEGIN:VCALENDAR/i.test(text)) throw new Error(t("iCal形式のデータではありません。iCal形式の非公開URLか確認してください。"));
  return text;
}

// Error messages are shown in the UI; never echo the secret URL itself.
const sourceLabel = (source: CalendarSource) => { try { return source.name || new URL(calendarUrl(source.url)).host; } catch { return source.name || '?'; } };

function googleDayLink(day: string) {
  const [y, m, d] = day.split('-').map(Number);
  return `https://calendar.google.com/calendar/r/day/${y}/${m}/${d}`;
}

/** Recurring series with their moved/overridden occurrences attached, ready to expand for any day. */
export type ParsedCalendar = ICAL.Event[];

export function parseCalendar(ics: string): ParsedCalendar {
  const root = new ICAL.Component(ICAL.parse(ics) as unknown[]);
  for (const zone of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(zone);
  const masters = new Map<string, ICAL.Event>(), exceptions: ICAL.Event[] = [];
  for (const component of root.getAllSubcomponents('vevent')) {
    const event = new ICAL.Event(component);
    if (event.isRecurrenceException()) exceptions.push(event);
    else masters.set(event.uid, event);
  }
  for (const exception of exceptions) masters.get(exception.uid)?.relateException(exception);
  return [...masters.values()];
}

/** Events overlapping local `day`, expanded from recurrences, as read-only timeline items. */
export function calendarDayItems(events: ParsedCalendar, day: string, source: CalendarSource, sourceIndex: number): Item[] {
  const from = dayStart(day), to = dayStart(moveDay(day, 1));
  const items: Item[] = [];
  const add = (event: ICAL.Event, startTime: ICAL.Time, endTime: ICAL.Time) => {
    if (String(event.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return;
    const start = startTime.toJSDate().getTime(), end = endTime.toJSDate().getTime();
    if (!(start < to && end > from)) return;
    const link = event.component.getFirstPropertyValue('url');
    items.push({
      path: `calendar:${sourceIndex}:${event.uid}:${start}`, title: event.summary || '—', kind: 'event', status: 'todo', targetDate: day,
      start, end: end > start ? end : start + 60000, due: null, projectPath: null, projectLabel: source.name, archived: false,
      calendar: { name: source.name, color: source.color, link: typeof link === 'string' && /^https?:\/\//.test(link) ? link : googleDayLink(day) },
      allDay: startTime.isDate,
    });
  };
  for (const event of events) {
    if (!event.isRecurring()) { add(event, event.startDate, event.endDate ?? event.startDate); continue; }
    const iterator = event.iterator();
    for (let next = iterator.next(), count = 0; next && count < MAX_OCCURRENCES; next = iterator.next(), count++) {
      if (next.toJSDate().getTime() >= to) break;
      const details = event.getOccurrenceDetails(next);
      add(details.item, details.startDate, details.endDate);
    }
  }
  return items.sort((a, b) => a.start! - b.start! || a.title.localeCompare(b.title));
}

export const parseCalendarDay = (ics: string, day: string, source: CalendarSource, sourceIndex: number) => calendarDayItems(parseCalendar(ics), day, source, sourceIndex);

/**
 * Events from subscribed iCal feeds for any day. Fetches only when at least one URL is configured;
 * a failed fetch keeps the last successfully fetched feed.
 */
export class CalendarFeed {
  private sources: CalendarSource[] = [];
  private feeds = new Map<string, ParsedCalendar>();
  private listeners = new Set<() => void>();
  private timer: number | null = null;
  private revision = 0;
  // Expanded items per day; recurrences are expanded once per viewed day until the next fetch.
  private days = new Map<string, Item[]>();
  private lastAttempt = 0;
  fetchedAt: number | null = null;
  error = '';
  loading = false;
  constructor(private request: (url: string) => Promise<string>, private host: TimerHost, private now: () => number = Date.now) {}
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  snapshot = () => this.revision;
  get enabled() { return this.sources.length > 0; }
  itemsFor(day: string): Item[] {
    let items = this.days.get(day);
    if (!items) {
      items = this.sources.flatMap((source, index) => {
        const feed = this.feeds.get(calendarUrl(source.url));
        return feed ? calendarDayItems(feed, day, source, index) : [];
      });
      this.days.set(day, items);
    }
    return items;
  }
  configure(sources: CalendarSource[]): Promise<void> {
    this.sources = sources.filter(source => calendarUrl(source.url));
    const urls = new Set(this.sources.map(source => calendarUrl(source.url)));
    for (const url of this.feeds.keys()) if (!urls.has(url)) this.feeds.delete(url);
    this.fetchedAt = null; this.error = '';
    this.changed();
    return this.refresh();
  }
  /** Refresh on focus/visibility, at most once per minute. */
  refreshIfStale() { if (this.now() - this.lastAttempt >= MIN_REFRESH_GAP_MS) void this.refresh(); }
  async refresh() {
    if (this.timer !== null) { this.host.clearTimeout(this.timer); this.timer = null; }
    if (!this.enabled || this.loading) return;
    this.loading = true; this.lastAttempt = this.now(); this.changed();
    const sources = this.sources;
    const results = await Promise.allSettled(sources.map(async source => parseCalendar(await fetchFeed(this.request, source.url))));
    if (this.sources !== sources) { this.loading = false; return; }
    const failures: string[] = [];
    results.forEach((result, index) => {
      const source = sources[index];
      if (result.status === 'fulfilled') this.feeds.set(calendarUrl(source.url), result.value);
      else failures.push(`${sourceLabel(source)}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
    });
    if (failures.length < results.length) this.fetchedAt = this.now();
    this.error = failures.join('\n');
    this.loading = false;
    this.timer = this.host.setTimeout(() => void this.refresh(), REFRESH_MS);
    this.changed();
  }
  stop() {
    if (this.timer !== null) { this.host.clearTimeout(this.timer); this.timer = null; }
    this.sources = []; this.feeds.clear(); this.changed();
  }
  private changed() {
    this.days.clear(); this.revision++;
    for (const listener of this.listeners) listener();
  }
}
