import { TRACKERS, shiftDay, sumMoney, formatAmount, amountOf } from './trackers.js';
import { addMonths, daysUntil, monthStart, fullDate, monthName } from './due.js';

export const RANGES = [30, 90];
export const MONTHS_SHOWN = 12;
export const CHARTED = TRACKERS.filter(({ type }) => type !== 'note' && type !== 'due');

const HIGHEST_ON_TOP = new Set(['mood', 'energy', 'stress']);
// plan.md lists these as daily; Weight is weekly and Learning is "when done".
const DAILY_NUMBERS = new Set(['sleep', 'water', 'work']);
// A weekly reading that slips a few days still belongs on the same line.
const LONGEST_JOINED_GAP = { weight: 10 };
const NORMAL_DAYS = 14;
const NORMAL_READINGS = 7;
const TICK_INTERVALS = 3;
const NICE_STEPS = [1, 2, 5, 10];

export const dayAxis = (today, length) => {
  const start = shiftDay(today, 1 - length);
  return { start, length, slot: (date) => daysUntil(date, start), dateAt: (slot) => shiftDay(start, slot) };
};

const monthNumber = (date) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));

export const monthAxis = (today) => {
  const start = addMonths(monthStart(today), 1 - MONTHS_SHOWN);
  return {
    start,
    length: MONTHS_SHOWN,
    slot: (date) => monthNumber(date) - monthNumber(start),
    dateAt: (slot) => addMonths(start, slot),
  };
};

export function segments(points, longestGap) {
  const runs = [];
  for (const point of points) {
    const run = runs.at(-1);
    if (run && point.slot - run.at(-1).slot <= longestGap) run.push(point);
    else runs.push([point]);
  }
  return runs;
}

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function normalOf(readings, today) {
  if (!readings.length) return null;
  const first = readings.map(({ date }) => date).sort()[0];
  if (daysUntil(today, first) < NORMAL_DAYS) return null;
  const end = shiftDay(first, NORMAL_DAYS);
  const early = readings.filter(({ date }) => date < end);
  return early.length < NORMAL_READINGS ? null : median(early.map(({ value }) => value));
}

const tidy = (number) => Number(number.toPrecision(12));

function niceStep(rough) {
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  return NICE_STEPS.find((step) => step * magnitude >= rough) * magnitude;
}

export function niceTicks(lowest, highest, { integer = false } = {}) {
  let [low, high] = [lowest, highest];
  if (low === high) {
    const margin = Math.max(1, Math.abs(high) * 0.05);
    [low, high] = [Math.max(0, low - margin), high + margin];
  }
  const rough = niceStep((high - low) / TICK_INTERVALS);
  const step = integer ? Math.max(1, rough) : rough;
  const first = Math.floor(tidy(low / step));
  const last = Math.ceil(tidy(high / step));
  return Array.from({ length: last - first + 1 }, (_, index) => tidy((first + index) * step));
}

export function dailyTotals(entries) {
  const amounts = Map.groupBy(entries, ({ date }) => date);
  return [...amounts].map(([date, sameDay]) => ({ date, value: sumMoney(sameDay.map(({ value }) => amountOf(value))) }));
}

export const chosenOptions = (tracker, value) => {
  if (tracker.type === 'done') return [tracker.doneLabel ?? 'Done'];
  return [value].flat();
};

function dayGrid(tracker, entries, axis) {
  const listed = tracker.type === 'done' ? chosenOptions(tracker) : [...tracker.options];
  if (HIGHEST_ON_TOP.has(tracker.id)) listed.reverse();
  const rows = [...new Set([...listed, ...entries.flatMap(({ value }) => chosenOptions(tracker, value))])];
  const cells = entries.flatMap(({ date, value }) =>
    chosenOptions(tracker, value).map((option) => ({ slot: axis.slot(date), row: rows.indexOf(option) })));
  const readings = entries.map(({ date, value }) => ({ date, text: chosenOptions(tracker, value).join(', ') }));
  return { form: 'grid', rows, cells, readings };
}

const withUnit = (value, unit) => (unit ? `${formatAmount(value)} ${unit}` : formatAmount(value));

function plot(tracker, entries, axis, everything, today) {
  const bars = tracker.type === 'amount';
  const values = bars ? dailyTotals(entries) : entries;
  const points = values.map(({ date, value }) => ({ date, value, slot: axis.slot(date) }));
  const normal = DAILY_NUMBERS.has(tracker.id) ? normalOf(everything, today) : null;
  const spread = [...points.map(({ value }) => value), ...(normal === null ? [] : [normal])];
  const ticks = bars
    ? niceTicks(0, Math.max(...spread))
    : niceTicks(Math.min(...spread), Math.max(...spread), tracker);
  const readings = points.map(({ date, value }) => ({ date, text: withUnit(value, tracker.unit) }));
  if (bars) return { form: 'bars', points, ticks, readings };
  return {
    form: 'line',
    points,
    ticks,
    readings,
    runs: segments(points, LONGEST_JOINED_GAP[tracker.id] ?? 1),
    normal,
    normalText: normal === null
      ? null
      : `Dashed line: your normal, ${withUnit(normal, tracker.unit)}, from your first two weeks.`,
  };
}

export function chartFor(tracker, records, decisions, today, days) {
  const monthly = tracker.type === 'monthly';
  const axis = monthly ? monthAxis(today) : dayAxis(today, days);
  const everything = records
    .filter((record) => record.trackerId === tracker.id && !record.deleted)
    .sort((a, b) => a.date.localeCompare(b.date));
  const inRange = ({ date }) => date >= axis.start && date <= today;
  const entries = everything.filter(inRange);
  if (!entries.length) return null;

  const drawn = ['choice', 'multi', 'done'].includes(tracker.type)
    ? dayGrid(tracker, entries, axis)
    : plot(tracker, entries, axis, everything, today);
  const nameDate = monthly ? monthName : fullDate;
  const markers = decisions
    .filter((record) => !record.deleted && record.value.trackers?.includes(tracker.id) && inRange(record))
    .map(({ date, value }) => ({ date, slot: axis.slot(date), text: value.decision }));
  return {
    ...drawn,
    axis,
    monthly,
    markers,
    readings: drawn.readings.reverse().map(({ date, text }) => ({ date: nameDate(date), text })),
  };
}
