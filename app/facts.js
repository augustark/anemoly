import { shiftDay } from './trackers.js';
import { addMonths, daysUntil, monthStart } from './due.js';
import { chosenOptions, median } from './charts.js';
import { WEEKDAYS, weekdayOf, startOfWeek, historyByDate, workoutMinutes } from './workout.js';
import { SLEEP_TIMES, splitDay, sleptMinutes, clockMinutes, clockQuantiles } from './sleep.js';

export const USUAL_WINDOW_DAYS = 8 * 7;
export const USUAL_MINIMUM_DAYS = 4 * 7;
export const USUAL_WEEKDAY_READINGS = 3;
export const RECENT_DAYS = 14;
export const PAST_WEEKS = 4;
export const USUAL_LENGTH_WORKOUTS = 3;
// A longer session is taken for one that was left unfinished and closed later, not for training time.
export const LONGEST_BELIEVABLE_MINUTES = 6 * 60;
export const USUAL_TIMES_NIGHTS = 7;
export const MONTH_MEDIAN_DAYS = 5;
export const DAY_KIND_READINGS = 4;
export const USUAL_NAP_COUNT = 3;
export const REASON_LEVEL_DAYS = 3;
export const WEIGHT_NORMAL_READINGS = 4;
export const WEIGHT_MONTH_READINGS = 3;
const WEEKEND_FROM = 5;

export const readingsOf = (records, trackerId, today) => new Map(records
  .filter((record) => record.trackerId === trackerId && !record.deleted && record.date <= today)
  .sort((a, b) => a.date.localeCompare(b.date))
  .map(({ date, value }) => [date, value]));

export function monthDates(month) {
  const length = daysUntil(addMonths(month, 1), month);
  return Array.from({ length }, (_, index) => shiftDay(month, index));
}

const datesInMonth = (readings, month) => [...readings.keys()].filter((date) => monthStart(date) === month);

export function monthCounts(readings, today) {
  const thisMonth = monthStart(today);
  const count = (month) => datesInMonth(readings, month).length;
  return { thisMonth: count(thisMonth), lastMonth: count(addMonths(thisMonth, -1)) };
}

export function optionCounts(tracker, readings, today) {
  const thisMonth = monthStart(today);
  const count = (month, option) => datesInMonth(readings, month)
    .filter((date) => chosenOptions(tracker, readings.get(date)).includes(option)).length;
  return tracker.options.map((option) =>
    ({ option, thisMonth: count(thisMonth, option), lastMonth: count(addMonths(thisMonth, -1), option) }));
}

export const lastDate = (readings) => [...readings.keys()].at(-1) ?? null;

function usualWindow(readings, today) {
  const [first] = readings.keys();
  if (!first || daysUntil(today, first) < USUAL_MINIMUM_DAYS) return null;
  const earliest = shiftDay(today, -USUAL_WINDOW_DAYS);
  const start = first > earliest ? first : earliest;
  return Array.from({ length: daysUntil(today, start) }, (_, index) => shiftDay(start, index));
}

const byWeekday = (dates) => WEEKDAYS.map((_, day) => dates.filter((date) => weekdayOf(date) === day));

export function usualWeekdays(readings, today, isLogged = (date) => readings.has(date)) {
  const window = usualWindow(readings, today);
  return window && byWeekday(window).flatMap((dates, day) => {
    const logged = dates.filter(isLogged).length;
    return logged && logged * 2 >= dates.length ? [day] : [];
  });
}

export function usualValue(readings, today) {
  const values = usualWindow(readings, today)?.filter((date) => readings.has(date)).map((date) => readings.get(date));
  return values?.length ? median(values) : null;
}

export function usualByWeekday(readings, today) {
  const window = usualWindow(readings, today);
  return window && byWeekday(window.filter((date) => readings.has(date))).flatMap((dates, day) => {
    if (dates.length < USUAL_WEEKDAY_READINGS) return [];
    return [{ day, average: dates.reduce((sum, date) => sum + readings.get(date), 0) / dates.length }];
  });
}

export const CYCLE_WEEKS = 8;

// The last weeks, newest first, each as the dates of its seven days ending on the same weekday as today.
const lastWeeks = (today) => Array.from({ length: CYCLE_WEEKS }, (_, week) =>
  Array.from({ length: 7 }, (_, day) => shiftDay(today, -7 * week - day)));

const onlyPeak = (values) => {
  const most = Math.max(...values.map((value) => value ?? -1));
  const peaks = values.flatMap((value, day) => (value === most ? [day] : []));
  return most > 0 && peaks.length === 1 ? peaks[0] : null;
};

// Monday first: the usual reading on each weekday, and in how many of the last weeks the highest one had the week's largest.
export function weeklyAmounts(readings, today) {
  if (!usualWindow(readings, today)) return null;
  const weeks = lastWeeks(today);
  const dates = weeks.flat().filter((date) => readings.has(date));
  const byDay = byWeekday(dates);
  if (byDay.some((own) => own.length < USUAL_WEEKDAY_READINGS)) return null;
  const values = byDay.map((own) => median(own.map((date) => readings.get(date))));
  const peak = onlyPeak(values);
  const seen = peak === null ? 0 : weeks.filter((week) => {
    const logged = week.filter((date) => readings.has(date));
    const top = Math.max(...logged.map((date) => readings.get(date)));
    return logged.some((date) => weekdayOf(date) === peak && readings.get(date) === top);
  }).length;
  return { values, peak, seen };
}

// Monday first: in how many of the last weeks there was a reading on each weekday.
export function weeklyDays(readings, today) {
  if (!usualWindow(readings, today)) return null;
  const values = byWeekday(lastWeeks(today).flat().filter((date) => readings.has(date))).map((own) => own.length);
  const peak = onlyPeak(values);
  return { values, peak, seen: peak === null ? 0 : values[peak] };
}

export function weekTotals(readings, today) {
  const thisWeek = startOfWeek(today);
  const total = (start) => {
    const logged = Array.from({ length: 7 }, (_, index) => shiftDay(start, index)).filter((date) => readings.has(date));
    return logged.length ? logged.reduce((sum, date) => sum + readings.get(date), 0) : null;
  };
  return { thisWeek: total(thisWeek), lastWeek: total(shiftDay(thisWeek, -7)) };
}

export const recentDates = (readings) => [...readings.keys()].slice(-RECENT_DAYS).reverse();

export function daysPerWeek(readings, today) {
  const window = usualWindow(readings, today);
  return window && (window.filter((date) => readings.has(date)).length / window.length) * 7;
}

export function weeklyWorkoutCounts(records, today) {
  const thisWeek = startOfWeek(today);
  const dates = historyByDate(records).map(({ date }) => date).filter((date) => date <= today);
  return Array.from({ length: PAST_WEEKS }, (_, index) => {
    const start = shiftDay(thisWeek, -7 * index);
    const end = shiftDay(start, 7);
    return { start, count: dates.filter((date) => date >= start && date < end).length };
  });
}

export function usualWorkoutMinutes(records, today) {
  const earliest = shiftDay(today, -USUAL_WINDOW_DAYS);
  const lengths = historyByDate(records)
    .filter(({ date }) => date >= earliest && date <= today)
    .map(workoutMinutes)
    .filter((minutes) => minutes <= LONGEST_BELIEVABLE_MINUTES);
  return lengths.length < USUAL_LENGTH_WORKOUTS ? null : median(lengths);
}

export function setsByExercise(records, today) {
  const thisMonth = monthStart(today);
  const lastMonth = addMonths(thisMonth, -1);
  const rows = new Map();
  for (const { date, value } of historyByDate(records)) {
    const month = monthStart(date);
    if (date > today || (month !== thisMonth && month !== lastMonth)) continue;
    for (const { exerciseId, name, sets } of value.exercises) {
      const row = rows.get(exerciseId) ?? { name, thisMonth: 0, lastMonth: 0 };
      row[month === thisMonth ? 'thisMonth' : 'lastMonth'] += sets.length;
      rows.set(exerciseId, row);
    }
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function sleepDays(records, today) {
  const hours = readingsOf(records, 'sleep', today);
  const timed = Map.groupBy(
    records.filter(({ trackerId, date, deleted }) => trackerId === SLEEP_TIMES.id && !deleted && date <= today),
    ({ date }) => date);
  return new Map([...new Set([...hours.keys(), ...timed.keys()])].sort().map((date) =>
    [date, splitDay((timed.get(date) ?? []).map(({ value }) => value), hours.get(date) ?? null)]));
}

const sinceUsualStart = (dates, today) => {
  const earliest = shiftDay(today, -USUAL_WINDOW_DAYS);
  return [...dates].filter((date) => date >= earliest && date <= today);
};

export function usualSleepTimes(days, today) {
  const nights = sinceUsualStart(days.keys(), today).map((date) => days.get(date).night).filter(Boolean);
  if (nights.length < USUAL_TIMES_NIGHTS) return null;
  const asleep = nights.map(({ startedAt }) => clockMinutes(startedAt));
  const [bedFrom, bed, bedTo] = clockQuantiles(asleep, [0.25, 0.5, 0.75]);
  const [wake] = clockQuantiles(nights.map(({ wokeAt }) => clockMinutes(wokeAt)), [0.5]);
  return { bed, wake, bedFrom, bedTo };
}

export function recentMedian(readings, today, minimum) {
  const values = sinceUsualStart(readings.keys(), today).map((date) => readings.get(date));
  return values.length < minimum ? null : median(values);
}

export function monthMedians(readings, today, minimum = MONTH_MEDIAN_DAYS) {
  const thisMonth = monthStart(today);
  const of = (month) => {
    const values = datesInMonth(readings, month).map((date) => readings.get(date));
    return values.length < minimum ? null : median(values);
  };
  return { thisMonth: of(thisMonth), lastMonth: of(addMonths(thisMonth, -1)) };
}

export function weekdayAndWeekend(readings, today) {
  const dates = sinceUsualStart(readings.keys(), today).filter((date) => date < today);
  const of = (wanted) => {
    const values = dates.filter((date) => wanted(weekdayOf(date))).map((date) => readings.get(date));
    return values.length < DAY_KIND_READINGS ? null : median(values);
  };
  return { weekdays: of((day) => day < WEEKEND_FROM), weekends: of((day) => day >= WEEKEND_FROM) };
}

export function napFacts(days, today) {
  const thisMonth = monthStart(today);
  const napDays = (month) => [...days].filter(([date, { naps }]) => monthStart(date) === month && naps.length).length;
  const naps = sinceUsualStart(days.keys(), today).flatMap((date) => days.get(date).naps);
  return {
    thisMonth: napDays(thisMonth),
    lastMonth: napDays(addMonths(thisMonth, -1)),
    usualMinutes: naps.length < USUAL_NAP_COUNT ? null : median(naps.map(sleptMinutes)),
  };
}

const countsByLevel = (tracker, readings, dates) =>
  tracker.options.map((option) => dates.filter((date) => readings.get(date) === option).length);

export function commonLevels(tracker, readings, today) {
  const thisMonth = monthStart(today);
  const of = (month) => {
    const dates = datesInMonth(readings, month);
    const counts = countsByLevel(tracker, readings, dates);
    const most = Math.max(...counts);
    return dates.length < MONTH_MEDIAN_DAYS || !most ? null : tracker.options.filter((_, index) => counts[index] === most);
  };
  return { thisMonth: of(thisMonth), lastMonth: of(addMonths(thisMonth, -1)) };
}

export function levelsByWeekday(tracker, readings, today) {
  const window = usualWindow(readings, today);
  return window && byWeekday(window).map((dates) => countsByLevel(tracker, readings, dates));
}

export function levelsByTag(tracker, readings, tags) {
  const tagged = Map.groupBy([...readings.keys()].filter((date) => tags.has(date)), (date) => tags.get(date));
  return [...tagged].sort(([a], [b]) => a.localeCompare(b))
    .map(([tag, dates]) => ({ tag, counts: countsByLevel(tracker, readings, dates) }));
}

export function reasonsByLevel(tracker, days) {
  return [...tracker.options].reverse().flatMap((level) => {
    const explained = [...days.values()].filter((day) => day.level === level && day.reasons.length);
    if (explained.length < REASON_LEVEL_DAYS) return [];
    const reasons = [...Map.groupBy(explained.flatMap((day) => day.reasons), (reason) => reason)]
      .map(([reason, uses]) => ({ reason, count: uses.length }))
      .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
    return [{ level, days: explained.length, reasons }];
  });
}
