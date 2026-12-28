import { localDate, withWas } from './trackers.js';
import {
  SLEEP_STARTED_KEY, SLEEP_TIMES, isTooShort, isTooLong, hoursWith, hoursWithout, hoursAfterSaving, clockTime,
} from './sleep.js';
import { timer } from './timer.js';
import { changeTracker, readingId, savedValue } from './store.js';

const SLEEP_TIMER_ACTION = 'sleep-timer';

function hoursRecord(tracker, date, hours) {
  const reading = { id: readingId(tracker, date), trackerId: tracker.id, date, value: hours };
  return hours === null ? { ...reading, deleted: true } : reading;
}

const sleepRecords = (tracker, date, hours, times) => [hoursRecord(tracker, date, hours), times];

export async function finishSleep(tracker) {
  const startedAt = localStorage.getItem(SLEEP_STARTED_KEY);
  if (!startedAt) return;
  const now = new Date();
  const sleep = { startedAt, wokeAt: now.toISOString() };
  // The timer can pass 24 hours while Done is still on screen; the refresh then explains it.
  if (isTooLong(sleep)) return;
  if (!isTooShort(sleep)) {
    const wakeDate = localDate(now);
    const hours = hoursWith(await savedValue(tracker, wakeDate), sleep);
    const times = { id: crypto.randomUUID(), trackerId: SLEEP_TIMES.id, date: wakeDate, value: sleep };
    await changeTracker(SLEEP_TIMES.id, () => sleepRecords(tracker, wakeDate, hours, times));
  }
  localStorage.removeItem(SLEEP_STARTED_KEY);
}

export async function removeSleep(tracker, entry) {
  const hours = hoursWithout(await savedValue(tracker, entry.date), entry.value);
  await changeTracker(SLEEP_TIMES.id, () => sleepRecords(tracker, entry.date, hours, { ...entry, value: null, deleted: true }));
}

export async function saveSleep(tracker, sleep, entry) {
  const date = localDate(new Date(sleep.wokeAt));
  const hours = await savedValue(tracker, date);
  const leavesDay = entry && entry.date !== date;
  const hoursLeft = leavesDay ? hoursWithout(await savedValue(tracker, entry.date), entry.value) : null;
  await changeTracker(SLEEP_TIMES.id, (records) => {
    const sameDay = records.filter((record) => !record.deleted && record.date === date);
    const replaced = sameDay.find(({ id }) => id === entry?.id)?.value;
    const newHours = hoursAfterSaving(hours, sameDay.map(({ value }) => value), sleep, replaced);
    const times = withWas(entry, { id: entry?.id ?? crypto.randomUUID(), trackerId: SLEEP_TIMES.id, date, value: sleep });
    return [
      ...sleepRecords(tracker, date, newHours, times),
      ...(leavesDay ? [hoursRecord(tracker, entry.date, hoursLeft)] : []),
    ];
  });
}

export const sleepTimer = (tracker, save) => timer({
  action: SLEEP_TIMER_ACTION,
  startKey: SLEEP_STARTED_KEY,
  startLabel: 'Start sleep',
  cancel: { action: 'cancel-sleep', question: 'Stop without saving this sleep?' },
  sinceText: clockTime,
  isOver: (startedAt, now) => isTooLong({ startedAt, wokeAt: now }),
  overNote: 'The sleep timer has run for over 24 hours. Cancel it and enter the hours yourself.',
  done: { text: 'Done', 'aria-label': 'Done sleeping' },
  finish: () => finishSleep(tracker),
}, save);
