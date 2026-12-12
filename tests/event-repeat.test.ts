import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repeatEvents } from '../src/event-repeat';
import { dateTime, Item } from '../src/model';
import { monthDayCount } from '../src/DatePicker';

const event: Item = { path: 'Daylight/Events/A.md', title: 'A', kind: 'event', status: 'todo', targetDate: '2026-12-11', start: dateTime('2026-12-11T23:00:00'), end: dateTime('2026-12-12T01:00:00'), due: null, projectPath: null, projectLabel: '', archived: false, repeat: 'daily' };
test('repeating events preserve the original and show overlapping days without creating notes', () => {
  assert.equal(repeatEvents([event], '2026-12-11').length, 0);
  const next = repeatEvents([event], '2026-12-12');
  assert.equal(next.length, 1);
  assert.equal(next[0].path, event.path);
  assert.equal(next[0].start, dateTime('2026-12-12T23:00:00'));
  assert.equal(repeatEvents([event], '2026-12-13').length, 2);
  assert.equal(repeatEvents([{ ...event, status: 'done' }], '2026-12-13').length, 0);
  assert.equal(repeatEvents([{ ...event, status: 'cancelled' }], '2026-12-13').length, 0);
});
test('weekday and weekly rules use the original local day and never project before it', () => {
  const weekday = { ...event, repeat: 'weekdays', end: dateTime('2026-12-11T23:30:00') };
  assert.equal(repeatEvents([weekday], '2026-12-12').length, 0);
  assert.equal(repeatEvents([weekday], '2026-12-14').length, 1);
  assert.equal(repeatEvents([{ ...weekday, repeat: 'weekly' }], '2026-12-18').length, 1);
  assert.equal(repeatEvents([{ ...weekday, repeat: 'weekly' }], '2026-12-04').length, 0);
});

test('month picker dots leave repeating series out, even on their first day, but keep tasks and one-off events', () => {
  const task: Item = { ...event, path: 'Daylight/Tasks/T.md', kind: 'task', repeat: undefined, start: null, end: null };
  const oneOff: Item = { ...event, path: 'Daylight/Events/B.md', repeat: '' };
  const items = [task, event, { ...event, path: 'Daylight/Events/C.md', repeat: 'weekly' }, oneOff];
  assert.equal(monthDayCount(items, '2026-12-11'), 2);
  assert.equal(monthDayCount(items, '2026-12-12'), 1);
});
