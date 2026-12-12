import * as i18n from '../src/i18n';
i18n.setLanguage('ja');
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalendarFeed, calendarUrl, parseCalendarDay } from '../src/calendar';
import { dateTime, timeLabel } from '../src/model';

const source = { name: 'Work', url: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics', color: '#ff0000' };
// Google-style feed: a VTIMEZONE, a weekly series with an exclusion and a moved occurrence,
// a UTC one-off, a cancelled event, an all-day event and an event on another day.
const tokyo = `BEGIN:VTIMEZONE\r\nTZID:Asia/Tokyo\r\nBEGIN:STANDARD\r\nTZOFFSETFROM:+0900\r\nTZOFFSETTO:+0900\r\nTZNAME:JST\r\nDTSTART:19700101T000000\r\nEND:STANDARD\r\nEND:VTIMEZONE`;
const ics = (body: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Google Inc//Google Calendar 70.9054//EN\r\n${tokyo}\r\n${body}\r\nEND:VCALENDAR\r\n`;
const event = (lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');
const feed = ics([
  event(['UID:weekly@google.com', 'SUMMARY:Weekly sync', 'DTSTART;TZID=Asia/Tokyo:20261127T100000', 'DTEND;TZID=Asia/Tokyo:20261127T103000', 'RRULE:FREQ=WEEKLY;BYDAY=FR', 'EXDATE;TZID=Asia/Tokyo:20261204T100000']),
  event(['UID:weekly@google.com', 'RECURRENCE-ID;TZID=Asia/Tokyo:20261211T100000', 'SUMMARY:Weekly sync (moved)', 'DTSTART;TZID=Asia/Tokyo:20261211T140000', 'DTEND;TZID=Asia/Tokyo:20261211T143000']),
  event(['UID:utc@google.com', 'SUMMARY:UTC call', 'DTSTART:20261211T000000Z', 'DTEND:20261211T010000Z', 'URL:https://meet.example.com/abc']),
  event(['UID:cancelled@google.com', 'SUMMARY:Cancelled', 'STATUS:CANCELLED', 'DTSTART;TZID=Asia/Tokyo:20261211T120000', 'DTEND;TZID=Asia/Tokyo:20261211T130000']),
  event(['UID:allday@google.com', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20261211', 'DTEND;VALUE=DATE:20261212']),
  event(['UID:other@google.com', 'SUMMARY:Tomorrow', 'DTSTART;TZID=Asia/Tokyo:20261212T090000', 'DTEND;TZID=Asia/Tokyo:20261212T100000']),
].join('\r\n'));

test('iCal feeds expand recurrences, apply exclusions and moved occurrences, and skip cancelled or other-day events', () => {
  const items = parseCalendarDay(feed, '2026-12-11', source, 0);
  assert.deepEqual(items.map(item => item.title).sort(), ['Holiday', 'UTC call', 'Weekly sync (moved)']);
  const moved = items.find(item => item.title === 'Weekly sync (moved)')!;
  // 14:00 Asia/Tokyo, compared as an absolute instant so the test is independent of the host time zone.
  assert.equal(moved.start, Date.UTC(2026, 11, 11, 5, 0));
  assert.equal(moved.end! - moved.start!, 30 * 60000);
  assert.equal(moved.calendar?.color, '#ff0000');
  assert.equal(moved.kind, 'event');
  assert.equal(items.find(item => item.title === 'UTC call')!.calendar?.link, 'https://meet.example.com/abc');
  assert.equal(items.find(item => item.title === 'Holiday')!.allDay, true);
  assert.equal(parseCalendarDay(feed, '2026-12-04', source, 0).some(item => item.title.startsWith('Weekly')), false);
  assert.equal(parseCalendarDay(feed, '2026-12-18', source, 0).find(item => item.title === 'Weekly sync')?.start, Date.UTC(2026, 11, 18, 1, 0));
  assert.equal(calendarUrl(' webcal://calendar.google.com/x.ics '), 'https://calendar.google.com/x.ics');
});

test('feed serves any day from the fetched feed, keeps it on failure and reports the error', async () => {
  let now = dateTime('2026-12-11T09:00:00')!, fail = false, requests = 0;
  const host = { setTimeout: () => 1, clearTimeout: () => {} } as unknown as Pick<Window, 'setTimeout' | 'clearTimeout'>;
  const calendar = new CalendarFeed(async () => { requests++; if (fail) throw new Error('offline'); return feed; }, host, () => now);
  await calendar.configure([{ ...source, url: '  ' }]);
  assert.equal(requests, 0);
  assert.equal(calendar.enabled, false);
  // Use a local-time day so the expected items exist regardless of the host zone.
  const localFeed = ics([
    event(['UID:local@google.com', 'SUMMARY:Standup', 'DTSTART:20261211T093000', 'DTEND:20261211T094500']),
    event(['UID:next@google.com', 'SUMMARY:Planning', 'DTSTART:20261223T140000', 'DTEND:20261223T150000']),
  ].join('\r\n'));
  const local = new CalendarFeed(async () => { requests++; if (fail) throw new Error('offline'); return localFeed; }, host, () => now);
  await local.configure([source]);
  const labels = (day: string) => local.itemsFor(day).map(item => `${timeLabel(item.start!)} ${item.title}`);
  assert.deepEqual(labels('2026-12-11'), ['09:30 Standup']);
  assert.deepEqual(labels('2026-12-23'), ['14:00 Planning']);
  assert.deepEqual(labels('2026-12-12'), []);
  assert.equal(local.fetchedAt, now);
  fail = true; now = dateTime('2026-12-12T09:00:00')!;
  await local.refresh();
  assert.deepEqual(labels('2026-12-23'), ['14:00 Planning'], 'the last fetched feed stays available after a failure, even on a later day');
  assert.match(local.error, /offline/);
  assert.equal(local.fetchedAt, dateTime('2026-12-11T09:00:00'));
});

test('web links, HTTP failures and non-iCal responses explain the secret iCal address without echoing the URL', async () => {
  const host = { setTimeout: () => 1, clearTimeout: () => {} } as unknown as Pick<Window, 'setTimeout' | 'clearTimeout'>;
  const requested: string[] = [];
  const run = async (url: string, respond: () => Promise<string>) => {
    const calendar = new CalendarFeed(async target => { requested.push(target); return respond(); }, host, () => dateTime('2026-12-11T09:00:00')!);
    await calendar.configure([{ name: '', url, color: '#000000' }]);
    assert.ok(!calendar.error.includes(url), 'the secret URL must not appear in the UI error');
    return calendar.error;
  };
  const web = 'https://calendar.google.com/calendar/u/1?cid=c2VjcmV0';
  assert.match(await run(web, async () => ''), /calendar\.google\.com: .*iCal形式の非公開URL.*\/calendar\/ical\//);
  assert.deepEqual(requested, [], 'a page link is rejected before any request');
  const secret = 'https://calendar.google.com/calendar/ical/me%40example.com/private-abc/basic.ics';
  assert.match(await run(secret, async () => { throw new Error('Request failed, status 401'); }), /HTTP 401/);
  assert.match(await run(secret, async () => '<!doctype html><title>Sign in</title>'), /iCal形式のデータではありません/);
});
