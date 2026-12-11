import { dayKey, dayStart, hasSchedule, isActive, Item, moveDay } from './model';

/** Additional occurrences for one visible local day; the original item is rendered separately. */
export function repeatEvents(items: Item[], day: string): Item[] {
  const from = dayStart(day), to = dayStart(moveDay(day, 1));
  return items.flatMap(item => {
    if (item.kind !== 'event' || !isActive(item) || !hasSchedule(item) || !['daily', 'weekdays', 'weekly'].includes(item.repeat ?? '')) return [];
    const start = item.start!, end = item.end!, base = dayKey(start);
    const days = Math.max(1, Math.ceil((end - start) / 86400000) + 1);
    const output: Item[] = [];
    for (let offset = 0; offset <= days; offset++) {
      const date = moveDay(day, -offset);
      if (date <= base) continue;
      const diff = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${base}T00:00:00Z`)) / 86400000);
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      if (item.repeat === 'weekdays' && (weekday === 0 || weekday === 6)) continue;
      if (item.repeat === 'weekly' && diff % 7 !== 0) continue;
      const shiftedStart = new Date(start), shiftedEnd = new Date(end);
      shiftedStart.setDate(shiftedStart.getDate() + diff); shiftedEnd.setDate(shiftedEnd.getDate() + diff);
      const s = shiftedStart.getTime(), e = shiftedEnd.getTime();
      if (s < to && e > from) output.push({ ...item, start: s, end: e, targetDate: date });
    }
    return output;
  });
}
