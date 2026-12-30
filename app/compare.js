import { TRACKERS, DAY_TAG, shiftDay, sumMoney, formatAmount, amountOf } from './trackers.js';
import { fullDate, dayAndMonth, monthName } from './due.js';
import { CHARTED, chosenOptions } from './charts.js';
import { lengthText } from './sleep.js';
import { DECISION, answersOf, isOpenDecision } from './decisions.js';
import { withWeightUnit } from './units.js';
import { HABITS, HABIT, HABIT_DONE, habitList, habitTrackers, isHabitWatch, asHabitReading } from './habits.js';

export const PERIOD_DAYS = 42;
export const MINIMUM_DAYS = 14;
// Weight is logged weekly, so a full period holds only six readings.
export const MINIMUM_WEIGHT_READINGS = 4;
export const CAVEAT = 'This shows what changed, not why.';

const TOO_FEW_BEFORE = "There aren't enough readings from before this decision to compare.";
const TOO_FEW_SO_FAR = 'This compares once there are enough readings after the decision.';
const TOO_FEW_AFTER = "There aren't enough readings from after this decision to compare.";
const NO_LATER_MONTH = 'No later month to compare yet.';
const NO_AFTER_DAYS = 'no full days yet';
const SAME = 'About the same on average.';

const DAILY_TYPES = new Set(['choice', 'multi', 'done', 'number', 'amount', 'note']);
const DAILY_IDS = [...TRACKERS.filter(({ type }) => DAILY_TYPES.has(type)), DAY_TAG].map(({ id }) => id);
const SINGULAR = { hours: 'hour', minutes: 'minute', glasses: 'glass' };

export const trackersToRead = ({ value }) =>
  [...new Set([...DAILY_IDS, ...value.trackers, DECISION.id, HABIT.id, HABIT_DONE.id])];

export function periodsOf(record, today) {
  const fullEnd = shiftDay(record.date, PERIOD_DAYS);
  const ends = [fullEnd, shiftDay(today, -1)];
  const open = isOpenDecision(record);
  if (!open) ends.push(shiftDay(answersOf(record).at(-1).on, -1));
  const end = ends.sort()[0];
  return {
    before: { start: shiftDay(record.date, -PERIOD_DAYS), end: shiftDay(record.date, -1) },
    after: { start: shiftDay(record.date, 1), end },
    canGrow: open && end < fullEnd,
  };
}

const isWithin = (date, { start, end }) => date >= start && date <= end;

function rangeText({ start, end }) {
  if (end < start) return NO_AFTER_DAYS;
  if (start === end) return fullDate(end);
  const from = start.slice(0, 4) === end.slice(0, 4) ? dayAndMonth(start) : fullDate(start);
  return `${from} to ${fullDate(end)}`;
}

const oneDecimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const roundedToTenth = (number) => Math.round(number * 10) / 10;
const unitFor = (number, unit) => (number === 1 ? SINGULAR[unit] ?? unit : unit);
export const measured = (number, unit) =>
  [oneDecimal.format(number), unit && unitFor(roundedToTenth(number), unit)].filter(Boolean).join(' ');

const mean = (entries) => entries.reduce((sum, { value }) => sum + value, 0) / entries.length;

function duration(minutes) {
  const parts = [[Math.floor(minutes / 60), 'hours'], [minutes % 60, 'minutes']];
  return parts.filter(([count]) => count).map(([count, unit]) => `${count} ${unitFor(count, unit)}`).join(' ');
}

function differenceText(tracker, change) {
  if (tracker.unit === 'hours') {
    const minutes = Math.round(change * 60);
    if (!minutes) return SAME;
    const length = duration(Math.abs(minutes));
    if (tracker.id === 'sleep') return `You slept ${length} ${minutes > 0 ? 'longer' : 'shorter'} on average after this decision.`;
    return `${length} ${minutes > 0 ? 'more' : 'less'} on average after this decision.`;
  }
  const size = roundedToTenth(Math.abs(change));
  if (!size) return SAME;
  const less = tracker.unit === 'glasses' ? 'fewer' : 'less';
  return `${measured(size, tracker.unit)} ${change > 0 ? 'more' : less} on average after this decision.`;
}

const HOURS_AXIS = { sleep: [6, 8] };

function barsOf([before, after], text, [low, high]) {
  return {
    rows: [['Before', before], ['After', after]].map(([name, value]) => ({ name, value, text: text(value) })),
    from: Math.min(low, before, after),
    to: Math.max(high, before, after),
  };
}

function numberResult(tracker, sides) {
  const [before, after] = sides.map(({ entries }) => mean(entries));
  return {
    lines: [
      `${measured(before, tracker.unit)} before, ${measured(after, tracker.unit)} after, on average.`,
      differenceText(tracker, after - before),
    ],
    bars: barsOf([before, after],
      (value) => (tracker.unit === 'hours' ? lengthText(Math.round(value * 60)) : measured(value, tracker.unit)),
      tracker.id === 'weight' ? [Math.min(before, after) - 1, Math.max(before, after) + 1]
        : HOURS_AXIS[tracker.id] ?? [0, Math.max(before, after) * 1.2]),
  };
}

function amountResult(tracker, sides) {
  const [before, after] = sides.map(({ entries, loggedDays }) =>
    Math.round((sumMoney(entries.map(({ value }) => amountOf(value))) * 100) / loggedDays));
  const change = after - before;
  return {
    lines: [
      `${formatAmount(before / 100)} a day before, ${formatAmount(after / 100)} a day after, on average.`,
      change ? `${formatAmount(Math.abs(change) / 100)} a day ${change > 0 ? 'more' : 'less'} on average after this decision.` : SAME,
    ],
    bars: barsOf([before / 100, after / 100], (value) => `${formatAmount(value)} a day`, [0, (Math.max(before, after) / 100) * 1.2]),
  };
}

function tableResult(tracker, sides) {
  const listed = tracker.type === 'done' ? chosenOptions(tracker) : tracker.options;
  const counted = sides.map(({ entries, loggedDays }) => ({
    chosen: entries.map(({ value }) => chosenOptions(tracker, value)),
    total: tracker.type === 'choice' ? entries.length : loggedDays,
  }));
  const options = [...new Set([...listed, ...counted.flatMap(({ chosen }) => chosen.flat())])];
  return {
    rows: options.map((option) =>
      [option, ...counted.map(({ chosen, total }) => `${chosen.filter((day) => day.includes(option)).length} of ${total}`)]),
  };
}

const waitingFor = (text) => ({ lines: [text], waiting: true });

function monthlyResult(records, decisionDate, after) {
  const month = decisionDate.slice(0, 7);
  const newestFirst = [...records].sort((a, b) => b.date.localeCompare(a.date));
  const earlier = newestFirst.find(({ date }) => date.slice(0, 7) <= month);
  const later = newestFirst.find(({ date }) => date.slice(0, 7) > month && date <= after.end);
  if (!earlier) return waitingFor(TOO_FEW_BEFORE);
  if (!later) return waitingFor(NO_LATER_MONTH);
  const stated = ({ date, value }) => `${formatAmount(value)} in ${monthName(date)}`;
  return { lines: [`${stated(earlier)}, ${stated(later)}.`] };
}

const RESULTS = { number: numberResult, amount: amountResult, choice: tableResult, multi: tableResult, done: tableResult };

function trackerResult(tracker, records, record, { before, after, canGrow }, loggedDates) {
  const own = records.filter(({ trackerId }) => trackerId === tracker.id);
  if (tracker.type === 'monthly') return monthlyResult(own, record.date, after);
  const sides = [before, after].map((period) => ({
    entries: own.filter(({ date }) => isWithin(date, period)),
    loggedDays: loggedDates.filter((date) => isWithin(date, period)).length,
  }));
  const countsReadings = tracker.type === 'number' || tracker.type === 'choice';
  const minimum = tracker.id === 'weight' ? MINIMUM_WEIGHT_READINGS : MINIMUM_DAYS;
  const [enoughBefore, enoughAfter] = sides.map(({ entries, loggedDays }) =>
    (countsReadings ? entries.length : loggedDays) >= minimum);
  if (!enoughBefore) return waitingFor(TOO_FEW_BEFORE);
  if (!enoughAfter) return waitingFor(canGrow ? TOO_FEW_SO_FAR : TOO_FEW_AFTER);
  return RESULTS[tracker.type](tracker, sides);
}

function alsoText(record, records, { before, after }) {
  const others = records
    .filter(({ id, trackerId, date }) =>
      trackerId === DECISION.id && id !== record.id && (isWithin(date, before) || isWithin(date, after)))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ date, value }) => {
      const sameYear = date.slice(0, 4) === record.date.slice(0, 4);
      return `${value.decision}, ${sameYear ? dayAndMonth(date) : fullDate(date)}`;
    });
  return others.length ? `Also in this time: ${others.join('; ')}.` : null;
}

// Before and after in a few words, or null while there are too few readings. The levels that count are added up.
export function comparedWords(trackerId, { bars, rows }) {
  if (bars) return bars.rows.map(({ text }) => text);
  if (!rows) return null;
  const { counted } = TRACKERS.find(({ id }) => id === trackerId) ?? {};
  const shown = counted ? rows.filter(([option]) => counted.includes(option)) : rows.slice(0, 1);
  return [1, 2].map((side) => {
    const [, total] = shown[0][side].split(' of ');
    return `${shown.reduce((sum, row) => sum + Number(row[side].split(' of ')[0]), 0)} of ${total}`;
  });
}

// Takes live records that have been through asHabitReading.
export const loggedDatesOf = (records) => new Set(records
  .filter(({ trackerId }) => DAILY_IDS.includes(trackerId) || isHabitWatch(trackerId))
  .map(({ date }) => date));

export function comparisonOf(record, allRecords, today) {
  const records = allRecords.filter(({ deleted }) => !deleted).map(asHabitReading);
  const periods = periodsOf(record, today);
  const loggedDates = [...loggedDatesOf(records)];
  // A removed habit has no days left to count, so it gets no result.
  const habits = habitTrackers(habitList(allRecords, new Map(), record.value.trackers));
  const charted = CHARTED.flatMap((tracker) => (tracker.id === HABITS.id ? habits : [tracker]));
  return {
    periodText: `Before: ${rangeText(periods.before)}. After: ${rangeText(periods.after)}.`,
    results: record.value.trackers
      .map((id) => charted.find((tracker) => tracker.id === id))
      .filter(Boolean)
      .map((tracker) => withWeightUnit(tracker, records))
      .map((tracker) => ({ id: tracker.id, ...trackerResult(tracker, records, record, periods, loggedDates) })),
    also: alsoText(record, records, periods),
  };
}

// The empty id matches no decision, so every decision in the two periods is listed under "Also".
export function comparisonSince(date, trackers, records, today) {
  const { results, ...comparison } = comparisonOf({ id: '', date, value: { trackers } }, records, today);
  const ofDate = (text) => text.replace(/\b(this|the) decision\b/, 'this date');
  return {
    ...comparison,
    results: results.map((result) => (result.lines ? { ...result, lines: result.lines.map(ofDate) } : result)),
  };
}
