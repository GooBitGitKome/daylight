import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MINUTE_MS } from '../src/event';
import type { Item } from '../src/model';
import { startEventReminders } from '../src/reminders';

test('event reminders follow the default and per-event offsets, without duplicates after a rename', context => {
  const now = new Date(2026, 11, 12, 9).getTime();
  context.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const timerHost = { setTimeout, clearTimeout } as unknown as Pick<Window, 'setTimeout' | 'clearTimeout'>;
  const start = now + 12 * MINUTE_MS;
  const event: Item = {
    kind: 'event', path: 'Event.md', title: 'Review', start, end: start + MINUTE_MS,
    status: 'todo', targetDate: '2026-12-12', due: null, projectPath: null, projectLabel: '', archived: false,
  };
  const renamed = { ...event, path: 'Renamed.md', title: 'Renamed' };
  const inherited = { ...event, path: 'Default.md', title: 'Default' };
  const items = [
    { ...event, reminderMinutes: [10, 5, 0] },
    inherited,
    { ...event, path: 'Off.md', reminderMinutes: [] },
    { ...event, path: 'Paused.md', remindersEnabled: false, reminderMinutes: [10] },
    { ...event, path: 'Cancelled.md', status: 'cancelled' },
    { ...event, path: 'Old.md', start: now },
  ];
  const file = {};
  const files = new Map(items.map(item => [item.path, {}]));
  files.set(event.path, file);
  const app = { vault: { getAbstractFileByPath: (path: string) => files.get(path) } } as unknown as Parameters<typeof startEventReminders>[1]['app'];
  let listener: (() => void) | undefined;
  const store = {
    app, isReady: () => true, items: () => items, defaultReminderMinutes: 10,
    subscribe(callback: () => void) {
      listener = callback;
      return () => { listener = undefined; };
    },
  };
  const notifications: [string, number][] = [];
  const stop = startEventReminders(timerHost, store, (title, time) => notifications.push([title, time]));
  assert.deepEqual(notifications, []);

  context.mock.timers.tick(MINUTE_MS);
  store.defaultReminderMinutes = 9;
  listener?.();
  context.mock.timers.tick(MINUTE_MS);
  assert.deepEqual(notifications, [['Review', start]]);
  files.delete(event.path);
  files.set(renamed.path, file);
  items[0] = { ...renamed, reminderMinutes: [10, 5, 0] };
  listener?.();
  assert.deepEqual(notifications, [['Review', start]]);

  context.mock.timers.tick(MINUTE_MS);
  assert.deepEqual(notifications, [['Review', start], ['Default', start]]);
  for (let minute = 0; minute < 4; minute++) context.mock.timers.tick(MINUTE_MS);
  assert.deepEqual(notifications, [['Review', start], ['Default', start], ['Renamed', start]]);
  stop();
  context.mock.timers.tick(6 * MINUTE_MS);
  assert.equal(notifications.length, 3);
  assert.equal(listener, undefined);
});

test('repeat occurrences use the series reminder settings, and finished or paused series stay silent', context => {
  const now = new Date(2026, 11, 14, 9).getTime();
  context.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const timerHost = { setTimeout, clearTimeout } as unknown as Pick<Window, 'setTimeout' | 'clearTimeout'>;
  // The series started three days ago at 09:30; today's occurrence starts 30 minutes from now.
  const firstStart = new Date(2026, 11, 11, 9, 30).getTime();
  const series: Item = {
    kind: 'event', path: 'Standup.md', title: 'Standup', start: firstStart, end: firstStart + 15 * MINUTE_MS,
    status: 'todo', targetDate: '2026-12-11', due: null, projectPath: null, projectLabel: '', archived: false, repeat: 'daily', reminderMinutes: [20],
  };
  const items: Item[] = [
    series,
    { ...series, path: 'Paused.md', title: 'Paused', remindersEnabled: false },
    { ...series, path: 'Done.md', title: 'Done', status: 'done' },
    { ...series, path: 'Once.md', title: 'Once', repeat: '' },
  ];
  const files = new Map(items.map(item => [item.path, {}]));
  const app = { vault: { getAbstractFileByPath: (path: string) => files.get(path) } } as unknown as Parameters<typeof startEventReminders>[1]['app'];
  const store = { app, isReady: () => true, items: () => items, defaultReminderMinutes: 10, subscribe: () => () => {} };
  const notifications: [string, number][] = [];
  const stop = startEventReminders(timerHost, store, (title, time) => notifications.push([title, time]));
  context.mock.timers.tick(9 * MINUTE_MS);
  assert.deepEqual(notifications, []);
  context.mock.timers.tick(MINUTE_MS);
  assert.deepEqual(notifications, [['Standup', new Date(2026, 11, 14, 9, 30).getTime()]]);
  context.mock.timers.tick(30 * MINUTE_MS);
  assert.equal(notifications.length, 1);
  stop();
});
