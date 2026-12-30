import { TRACKERS, DAY_DETAILS, localDate, shiftDay } from './trackers.js';
import { startOfWeek, weekdayOf } from './workout.js';
import { PAST_WEEKS, readingsOf } from './facts.js';

// The one-habit tracker that came first: its switch now covers every habit, and its readings are the first habit's days.
export const HABITS = TRACKERS.find(({ id }) => id === 'custom-habit');
export const FIRST_HABIT_ID = HABITS.id;
export const HABIT = { id: 'habit', label: 'Habit', type: 'habit', multiple: true };
export const HABIT_DONE = { id: 'habit-done', label: 'Habit day', type: 'habitDone', multiple: true };
export const HABIT_SKIP = { id: 'habit-skip', label: 'Habit not today', type: 'habitSkip', multiple: true };
export const HABIT_SOURCES = [HABIT.id, HABIT_DONE.id, HABIT_SKIP.id, FIRST_HABIT_ID, DAY_DETAILS.id];
export const HABIT_NAME_LIMIT = 40;
export const REMOVED_HABIT = 'Removed habit';
export const SKIP_REASON_LIMIT = 120;
export const ANY_TIME = 'Any time';
export const DAY_PARTS = [ANY_TIME, 'Morning', 'Day', 'Evening'];
export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const PART_STARTS_AT_HOUR = { Day: 12, Evening: 18 };

const UNNAMED_FIRST = 'Custom habit';
const WATCH_PREFIX = 'habit:';
// No slash, so an id can neither pass for a one-a-day reading nor break an address.
const HABIT_ID = /^[\w-]+$/;

export const isHabitId = (id) => typeof id === 'string' && HABIT_ID.test(id);

export const habitDoneId = (date, habit) => `${date}-${HABIT_DONE.id}-${habit}`;

export const watchId = (habitId) => (habitId === FIRST_HABIT_ID ? habitId : `${WATCH_PREFIX}${habitId}`);

export const isHabitWatch = (id) => id.startsWith(WATCH_PREFIX) && isHabitId(id.slice(WATCH_PREFIX.length))
  && id !== `${WATCH_PREFIX}${FIRST_HABIT_ID}`;

export const isTimeFor = (part, hour) => hour >= (PART_STARTS_AT_HOUR[part] ?? 0);

export const byDayPart = (a, b) => DAY_PARTS.indexOf(a.part ?? ANY_TIME) - DAY_PARTS.indexOf(b.part ?? ANY_TIME);

export const plannedOn = ({ days = EVERY_DAY }, date) => days.includes(weekdayOf(date));

export const habitSkipId = (date, habit) => `${date}-${HABIT_SKIP.id}-${habit}`;

const liveOf = (records, trackerId) => records.filter((record) => record.trackerId === trackerId && !record.deleted);

const removed = (record) => ({ ...record, value: null, deleted: true });

const detailsOf = (records, habitId) => liveOf(records, DAY_DETAILS.id).filter(({ value }) => value.of === habitId);

// Until it is renamed, put away or removed, the first habit has no record of its own.
function unrecordedFirst(records, settings, watched, today) {
  if (records.some(({ id, trackerId }) => trackerId === HABIT.id && id === FIRST_HABIT_ID)) return [];
  const setting = settings.get(FIRST_HABIT_ID);
  const days = liveOf(records, FIRST_HABIT_ID).map(({ date }) => date).sort();
  if (!setting?.on && !setting?.name && !days.length && !watched.includes(FIRST_HABIT_ID)) return [];
  return [{ id: FIRST_HABIT_ID, name: setting?.name || UNNAMED_FIRST, date: days[0] ?? today }];
}

const firstThenOldest = (a, b) => (b.id === FIRST_HABIT_ID) - (a.id === FIRST_HABIT_ID)
  || a.date.localeCompare(b.date) || a.name.localeCompare(b.name);

// Records must include the first habit's record even when it is deleted.
export const habitList = (records, settings, watched = [], today = localDate()) => [
  ...liveOf(records, HABIT.id).map(({ id, date, value }) => ({ id, date, ...value })),
  ...unrecordedFirst(records, settings, watched, today),
].sort(firstThenOldest);

export const habitName = (records, settings, watched) =>
  habitList(records, settings, [watched]).find(({ id }) => watchId(id) === watched)?.name ?? REMOVED_HABIT;

export const habitDays = (records, habitId, today) => (habitId === FIRST_HABIT_ID
  ? readingsOf(records, FIRST_HABIT_ID, today)
  : readingsOf(records.filter(({ value }) => value?.habit === habitId), HABIT_DONE.id, today));

export const doneOn = (records, date) => new Set(records
  .filter((record) => record.date === date && !record.deleted)
  .flatMap(({ trackerId, value }) => {
    if (trackerId === FIRST_HABIT_ID) return [FIRST_HABIT_ID];
    return trackerId === HABIT_DONE.id ? [value.habit] : [];
  }));

// The reason, which may be empty, by habit.
export const skipsOn = (records, date) => new Map(liveOf(records, HABIT_SKIP.id)
  .filter((record) => record.date === date)
  .map(({ value }) => [value.habit, value.why ?? '']));

export const skippedDays = (records, habitId) => new Set(liveOf(records, HABIT_SKIP.id)
  .filter(({ value }) => value.habit === habitId)
  .map(({ date }) => date));

// Without a date every current habit is offered. A done habit always is.
export const dayHabits = (habits, done, date, skips = new Map()) => habits.filter((habit) => done.has(habit.id)
  || (!habit.away && (!date || (plannedOn(habit, date) && !skips.has(habit.id)))));

export const habitTrackers = (habits) => habits.map(({ id, name, away }) =>
  ({ ...HABITS, id: watchId(id), label: name, switchId: HABITS.id, away }));

export const asHabitReading = (record) => (record.trackerId === HABIT_DONE.id && !record.deleted
  ? { ...record, trackerId: watchId(record.value.habit) }
  : record);

// For readers that work tracker by tracker: each current habit stands where the single habit did.
export function withHabits(trackers, records, settings) {
  const current = habitTrackers(habitList(records, settings).filter(({ away }) => !away));
  return {
    trackers: trackers.flatMap((tracker) => (tracker.id === HABITS.id ? current : [tracker])),
    records: records.map(asHabitReading),
  };
}

export function fourWeeks(today) {
  const start = shiftDay(startOfWeek(today), -7 * (PAST_WEEKS - 1));
  return Array.from({ length: 7 * PAST_WEEKS }, (_, index) => shiftDay(start, index));
}

// The plans below take every record of HABIT_SOURCES, and return what to write or why nothing is.
export function planHabit(records, settings, { id, name, part, days }, today, newId) {
  const habits = habitList(records, settings, [], today);
  const previous = habits.find((habit) => habit.id === id);
  if (id && !previous) return { writes: [] };
  const trimmed = name.trim();
  if (!trimmed) return { error: 'Enter a name.' };
  if (trimmed.length > HABIT_NAME_LIMIT) return { error: `Use at most ${HABIT_NAME_LIMIT} characters.` };
  const taken = habits.find((habit) => habit.id !== id && habit.name.toLowerCase() === trimmed.toLowerCase());
  if (taken) return { error: `There is already a habit called ${taken.name}.` };
  return {
    writes: [habitRecord({
      ...(previous ?? { id: newId, date: today }), name: trimmed, ...(part && { part }), ...(days && { days }),
    })],
  };
}

// Any time and every day are the defaults, so they are not stored.
const habitRecord = ({ id, date, name, away, part, days }) => ({
  id,
  trackerId: HABIT.id,
  date,
  value: {
    name,
    ...(away && { away }),
    ...(part && part !== ANY_TIME && { part }),
    ...(days && days.length < EVERY_DAY.length && { days: [...days].sort() }),
  },
});

export const planHabitAway = (records, settings, id, away, today) => ({
  writes: habitList(records, settings, [], today)
    .filter((habit) => habit.id === id)
    .map((habit) => habitRecord({ ...habit, away })),
});

export function planRemoveHabit(records, settings, id, today) {
  const habit = habitList(records, settings, [], today).find((candidate) => candidate.id === id);
  if (!habit) return { writes: [] };
  const days = id === FIRST_HABIT_ID
    ? liveOf(records, FIRST_HABIT_ID)
    : liveOf(records, HABIT_DONE.id).filter(({ value }) => value.habit === id);
  const skips = liveOf(records, HABIT_SKIP.id).filter(({ value }) => value.habit === id);
  return { writes: [habitRecord(habit), ...days, ...skips, ...detailsOf(records, id)].map(removed) };
}

export function planTapHabit(records, settings, id, date, today) {
  if (date > today || !habitList(records, settings, [], today).some((habit) => habit.id === id)) return { writes: [] };
  const day = id === FIRST_HABIT_ID
    ? { id: `${date}/${id}`, trackerId: id, date, value: true }
    : { id: habitDoneId(date, id), trackerId: HABIT_DONE.id, date, value: { habit: id } };
  const tapped = records.find((record) => record.id === day.id && !record.deleted);
  const details = detailsOf(records, id).filter((record) => record.date === date);
  const skip = records.find((record) => record.id === habitSkipId(date, id) && !record.deleted);
  return { writes: [tapped ? removed(tapped) : day, ...[...details, ...(skip && !tapped ? [skip] : [])].map(removed)] };
}

// A null reason takes "Not today" back. Marking it also clears that day's tick.
export function planSkipHabit(records, settings, id, date, why, today) {
  if (date > today || !habitList(records, settings, [], today).some((habit) => habit.id === id)) return { writes: [] };
  const skipId = habitSkipId(date, id);
  const previous = records.find((record) => record.id === skipId && !record.deleted);
  if (why === null) return { writes: previous ? [removed(previous)] : [] };
  const trimmed = why.trim().slice(0, SKIP_REASON_LIMIT);
  const dayId = id === FIRST_HABIT_ID ? `${date}/${id}` : habitDoneId(date, id);
  const done = records.filter((record) => record.id === dayId && !record.deleted);
  const details = detailsOf(records, id).filter((record) => record.date === date);
  return {
    writes: [
      { id: skipId, trackerId: HABIT_SKIP.id, date, value: { habit: id, ...(trimmed && { why: trimmed }) } },
      ...[...done, ...details].map(removed),
    ],
  };
}
