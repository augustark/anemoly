import { TRACKERS, DAY_DETAILS, localDate } from './trackers.js';
import { addMonths, monthStart } from './due.js';
import { HABITS, HABIT_DONE, FIRST_HABIT_ID, isHabitId, habitDoneId } from './habits.js';
import { readingId } from './store.js';

export const NOTED = ['meditation', 'medication', 'spiritual', 'helping'];
export const TIMED = ['meditation', 'spiritual'];
export const DAY_NOTE_LIMIT = 500;
export const MINUTE_RULES = { min: 1, max: 1440, integer: true };

// A target is a tracker id or a habit id.
export const isDetailTarget = (of) => NOTED.includes(of)
  || (isHabitId(of) && (of === FIRST_HABIT_ID || !TRACKERS.some(({ id }) => id === of)));

export const dayDetailsId = (date, of) => `${date}-${DAY_DETAILS.id}-${of}`;

// The first habit and the trackers are read one a day; every other habit has its own done records.
const isOneADay = (of) => NOTED.includes(of) || of === FIRST_HABIT_ID;

export const readingSource = (of) => (isOneADay(of) ? of : HABIT_DONE.id);

const readingRecordId = (date, of) => (isOneADay(of) ? readingId({ id: of }, date) : habitDoneId(date, of));

const liveById = (records, id) => records.find((record) => record.id === id && !record.deleted);

export const hasReading = (records, date, of) => Boolean(liveById(records, readingRecordId(date, of)));

const removed = (record) => ({ ...record, value: null, deleted: true });

export const detailsOn = (records, date, of) => liveById(records, dayDetailsId(date, of))?.value;

// Records hold the details and the target's readings, so nothing is written once the reading has been cleared.
export function planDayDetails(records, date, of, patch) {
  if (!hasReading(records, date, of)) return { writes: [] };
  const id = dayDetailsId(date, of);
  const previous = liveById(records, id);
  const { minutes = null, note = '' } = { ...previous?.value, ...patch };
  const text = note.trim();
  if (minutes === null && !text) return { writes: previous ? [removed(previous)] : [] };
  const value = { of, ...(minutes !== null && { minutes }), ...(text && { note: text }) };
  return { writes: [{ id, trackerId: DAY_DETAILS.id, date, value }] };
}

// Details are dropped on a tap either way, so a tap after a restore starts empty too.
export function planDayReading(tracker, date, value, records) {
  const stale = liveById(records, dayDetailsId(date, tracker.id));
  const reading = { id: readingId(tracker, date), trackerId: tracker.id, date, value, ...(value === null && { deleted: true }) };
  return [reading, ...(stale ? [removed(stale)] : [])];
}

export const isDetailOf = (entry, tracker) => entry.trackerId === DAY_DETAILS.id
  && (tracker.id === HABITS.id ? !NOTED.includes(entry.value.of) : entry.value.of === tracker.id);

export function minuteSums(records, of, readings, today = localDate()) {
  const timed = records.filter(({ trackerId, date, value, deleted }) =>
    trackerId === DAY_DETAILS.id && !deleted && value.of === of && value.minutes && readings.has(date));
  if (!timed.length) return null;
  const sum = (month) => timed.filter(({ date }) => monthStart(date) === month)
    .reduce((total, { value }) => total + value.minutes, 0);
  return { thisMonth: sum(monthStart(today)), lastMonth: sum(addMonths(monthStart(today), -1)) };
}
