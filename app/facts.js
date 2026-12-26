import { shiftDay } from './trackers.js';
import { addMonths, daysUntil, monthStart } from './due.js';
import { chosenOptions, median } from './charts.js';
import { WEEKDAYS, weekdayOf } from './workout.js';

export const USUAL_WINDOW_DAYS = 8 * 7;
export const USUAL_MINIMUM_DAYS = 4 * 7;
export const USUAL_WEEKDAY_READINGS = 3;
export const RECENT_DAYS = 14;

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

export function usualWeekdays(readings, today) {
  const window = usualWindow(readings, today);
  return window && byWeekday(window).flatMap((dates, day) => {
    const logged = dates.filter((date) => readings.has(date)).length;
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

export function weekTotals(readings, today) {
  const thisWeek = shiftDay(today, -weekdayOf(today));
  const total = (start) => {
    const logged = Array.from({ length: 7 }, (_, index) => shiftDay(start, index)).filter((date) => readings.has(date));
    return logged.length ? logged.reduce((sum, date) => sum + readings.get(date), 0) : null;
  };
  return { thisWeek: total(thisWeek), lastWeek: total(shiftDay(thisWeek, -7)) };
}

export const recentDates = (readings) => [...readings.keys()].slice(-RECENT_DAYS).reverse();
