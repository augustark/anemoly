import { TRACKERS, localDate, withWas, shiftDay, dateLabel } from './trackers.js';
import { addMonths, monthStart } from './due.js';
import { median } from './charts.js';
import { startOfWeek } from './workout.js';
import { clockTime, clockMinutes, clockQuantiles, lengthText, timestampAt } from './sleep.js';
import { PAST_WEEKS, USUAL_WINDOW_DAYS, readingsOf, usualWeekdays } from './facts.js';

export const FASTING = TRACKERS.find(({ id }) => id === 'fasting');
export const FAST_TIMES = { id: 'fast-times', label: 'Fast times', type: 'fastTimes', multiple: true };
export const FASTING_STARTED_KEY = 'anemoly.fastStartedAt';
export const USUAL_LENGTH_FASTS = 3;
export const USUAL_TIMES_FASTS = 5;

const MINUTE_MS = 60_000;
const LONGEST_DAYS = 30;
const LONGEST_MINUTES = LONGEST_DAYS * 24 * 60;
const TIMED_DAY = 'This day has a timed fast. Remove that first.';

export const fastedMinutes = ({ startedAt, endedAt }) =>
  Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / MINUTE_MS);

export const isTooShort = (fast) => fastedMinutes(fast) < 1;

export const isTooLong = (fast) => fastedMinutes(fast) > LONGEST_MINUTES;

export const isFast = (fast) => !isTooShort(fast) && !isTooLong(fast);

const overlaps = (a, b) =>
  Date.parse(a.startedAt) < Date.parse(b.endedAt) && Date.parse(b.startedAt) < Date.parse(a.endedAt);

// The date is left out only for today, so a start more than a day back cannot be misread.
export function startText(startedAt, today = localDate()) {
  const date = localDate(new Date(startedAt));
  const time = clockTime(startedAt);
  return date === today ? time : `${dateLabel(date, today)}, ${time}`;
}

const moment = (timestamp, today) => `${dateLabel(localDate(new Date(timestamp)), today)}, ${clockTime(timestamp)}`;

export const fastText = (fast, today = localDate()) =>
  `${moment(fast.startedAt, today)} to ${moment(fast.endedAt, today)}, ${lengthText(fastedMinutes(fast))}`;

export const fastFromTimes = (start, end, original) => ({
  startedAt: timestampAt(start.date, start.time, original?.startedAt),
  endedAt: timestampAt(end.date, end.time, original?.endedAt),
});

function fastProblem(fast, others, now) {
  if (Date.parse(fast.endedAt) > now) return 'That end time is still to come.';
  if (isTooShort(fast)) return 'The end must be after the start.';
  if (isTooLong(fast)) return `A fast can be at most ${LONGEST_DAYS} days long.`;
  const clash = others.find(({ value }) => overlaps(value, fast));
  return clash && `That overlaps another fast, ${fastText(clash.value)}.`;
}

const liveOf = (records, trackerId) => records.filter((record) => record.trackerId === trackerId && !record.deleted);

const removed = (record) => ({ ...record, value: null, deleted: true });

const dayReading = (date) => ({ id: `${date}/${FASTING.id}`, trackerId: FASTING.id, date, value: true });

const readingAdded = (records, date) =>
  (liveOf(records, FASTING.id).some((record) => record.date === date) ? [] : [dayReading(date)]);

const readingRemoved = (records, date) =>
  liveOf(records, FASTING.id).filter((record) => record.date === date).map(removed);

const hasTimedFast = (records, date) => liveOf(records, FAST_TIMES.id).some((record) => record.date === date);

// The plans below take the records of both trackers, and return what to write or why nothing is.
export function planSaveFast(records, fast, { id, newId, now = Date.now() }) {
  const timed = liveOf(records, FAST_TIMES.id);
  const previous = timed.find((record) => record.id === id);
  const others = timed.filter((record) => record !== previous);
  const problem = fastProblem(fast, others, now);
  if (problem) return { problem, writes: [] };
  const date = localDate(new Date(fast.endedAt));
  const leftEmpty = previous && previous.date !== date && !hasTimedFast(others, previous.date);
  return {
    writes: [
      withWas(previous, { id: id ?? newId, trackerId: FAST_TIMES.id, date, value: fast }),
      ...readingAdded(records, date),
      ...(leftEmpty ? readingRemoved(records, previous.date) : []),
    ],
  };
}

export function planRemoveFast(records, id) {
  const entry = liveOf(records, FAST_TIMES.id).find((record) => record.id === id);
  if (!entry) return { writes: [] };
  const others = records.filter((record) => record !== entry);
  return { writes: [removed(entry), ...(hasTimedFast(others, entry.date) ? [] : readingRemoved(records, entry.date))] };
}

export const planRemoveDay = (records, date) => (hasTimedFast(records, date)
  ? { problem: TIMED_DAY, writes: [] }
  : { writes: readingRemoved(records, date) });

export function planTapDay(records, date) {
  const added = readingAdded(records, date);
  return added.length ? { writes: added } : planRemoveDay(records, date);
}

// Newest first: each timed fast, and each day logged without times.
export function fastList(records, today) {
  const timed = Map.groupBy(liveOf(records, FAST_TIMES.id).filter(({ date }) => date <= today), ({ date }) => date);
  const dates = new Set([...readingsOf(records, FASTING.id, today).keys(), ...timed.keys()]);
  return [...dates].sort().reverse().flatMap((date) => (timed.has(date)
    ? [...timed.get(date)].sort((a, b) => Date.parse(b.value.endedAt) - Date.parse(a.value.endedAt))
      .map((entry) => ({ date, entry }))
    : [{ date }]));
}

const timedIn = (records, today, wanted) =>
  fastList(records, today).filter(({ date, entry }) => entry && wanted(date)).map(({ entry }) => entry.value);

const recentlyTimed = (records, today) => {
  const earliest = shiftDay(today, -USUAL_WINDOW_DAYS);
  return timedIn(records, today, (date) => date >= earliest);
};

const medianLength = (fasts) =>
  (fasts.length < USUAL_LENGTH_FASTS ? null : Math.round(median(fasts.map(fastedMinutes))));

export function fastLengths(records, today) {
  const thisMonth = monthStart(today);
  const of = (month) => medianLength(timedIn(records, today, (date) => monthStart(date) === month));
  return {
    usual: medianLength(recentlyTimed(records, today)),
    thisMonth: of(thisMonth),
    lastMonth: of(addMonths(thisMonth, -1)),
  };
}

export function usualFastTimes(records, today) {
  const fasts = recentlyTimed(records, today);
  if (fasts.length < USUAL_TIMES_FASTS) return null;
  const usual = (key) => clockQuantiles(fasts.map((fast) => clockMinutes(fast[key])), [0.5])[0];
  return { start: usual('startedAt'), end: usual('endedAt') };
}

export function weeklyFastCounts(records, today) {
  const thisWeek = startOfWeek(today);
  const fasts = fastList(records, today);
  return Array.from({ length: PAST_WEEKS }, (_, index) => {
    const start = shiftDay(thisWeek, -7 * index);
    const end = shiftDay(start, 7);
    return { start, count: fasts.filter(({ date }) => date >= start && date < end).length };
  });
}

export const usualFastDays = (records, today) => usualWeekdays(readingsOf(records, FASTING.id, today), today);
