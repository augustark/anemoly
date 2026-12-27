import { TRACKERS, shiftDay, sumMoney, formatAmount, formatNumber, amountOf } from './trackers.js';
import { addMonths, daysUntil, monthStart, fullDate, monthName } from './due.js';
import { KINDS, historyOf } from './workout.js';
import { withWeightUnit, nameWithUnit, weightUnit } from './units.js';

export const RANGES = [30, 90];
export const MONTHS_SHOWN = 12;
export const CHARTED = TRACKERS.filter(({ type }) => type !== 'note' && type !== 'due');

const HIGHEST_ON_TOP = new Set(['mood', 'energy', 'stress']);
// plan.md lists these as daily; Weight is weekly and Learning is "when done".
const DAILY_NUMBERS = new Set(['sleep', 'water', 'work']);
// A weekly reading that slips a few days still belongs on the same line.
const LONGEST_JOINED_GAP = { weight: 10 };
const NORMAL_DAYS = 14;
const SHORTEST_EXERCISE_CHART = 30;
// ponytail: six months, so day-and-month labels stay unambiguous; add a range choice if older progress matters.
const LONGEST_EXERCISE_CHART = 180;
const LONGEST_WORKOUT_GAP = 14;
export const AVERAGE_WINDOW_DAYS = 14;
export const AVERAGE_MINIMUM_READINGS = 4;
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

const MONEY_TYPES = ['amount', 'monthly'];

const shownValue = (value, { type, unit }) => {
  if (MONEY_TYPES.includes(type)) return formatAmount(value);
  return unit ? `${formatNumber(value)} ${unit}` : formatNumber(value);
};

function plot(tracker, entries, axis, everything, today) {
  const bars = tracker.type === 'amount';
  const values = bars ? dailyTotals(entries) : entries;
  const points = values.map(({ date, value }) => ({ date, value, slot: axis.slot(date) }));
  const normal = DAILY_NUMBERS.has(tracker.id) ? normalOf(everything, today) : null;
  const spread = [...points.map(({ value }) => value), ...(normal === null ? [] : [normal])];
  const ticks = bars
    ? niceTicks(0, Math.max(...spread))
    : niceTicks(Math.min(...spread), Math.max(...spread), tracker);
  const readings = points.map(({ date, value }) => ({ date, text: shownValue(value, tracker) }));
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
      : `Dashed line: your normal, ${shownValue(normal, tracker)}, from your first two weeks.`,
  };
}

export function chartFor(charted, records, decisions, today, days) {
  const tracker = withWeightUnit(charted, records);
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

export const averagePoints = (readings) => readings.flatMap(({ date }) => {
  const recent = readings.filter((other) => other.date <= date && daysUntil(date, other.date) < AVERAGE_WINDOW_DAYS);
  if (recent.length < AVERAGE_MINIMUM_READINGS) return [];
  return [{ date, value: recent.reduce((sum, { value }) => sum + value, 0) / recent.length }];
});

// Readings are left unjoined, so the only line on this chart is the average.
export function weightChart(records, today, days) {
  const tracker = TRACKERS.find(({ id }) => id === 'weight');
  const chart = chartFor(tracker, records, [], today, days);
  if (!chart) return null;
  const readings = records.filter(({ trackerId, deleted }) => trackerId === tracker.id && !deleted);
  const inRange = averagePoints(readings.sort((a, b) => a.date.localeCompare(b.date)))
    .filter(({ date }) => date >= chart.axis.start && date <= today)
    .map((point) => ({ ...point, slot: chart.axis.slot(point.date) }));
  const average = segments(inRange, AVERAGE_WINDOW_DAYS).filter((run) => run.length > 1);
  if (!average.length) return { ...chart, runs: [] };
  const values = [...chart.points, ...average.flat()].map(({ value }) => value);
  return {
    ...chart,
    runs: [],
    ticks: niceTicks(Math.min(...values), Math.max(...values)),
    average,
    averageText: `The line is the average of the readings in the ${AVERAGE_WINDOW_DAYS} days up to each one, `
      + `drawn where there are at least ${AVERAGE_MINIMUM_READINGS}.`,
  };
}

const highest = (sets, field) => Math.max(...sets.map((set) => set[field]));

function dayLine(name, days, axis, integer) {
  const points = days.map(({ date, value }) => ({ date, value, slot: axis.slot(date) }));
  const values = points.map(({ value }) => value);
  return {
    name,
    chart: {
      form: 'line',
      points,
      ticks: niceTicks(Math.min(...values), Math.max(...values), { integer }),
      runs: segments(points, LONGEST_WORKOUT_GAP),
      normal: null,
      normalText: null,
      axis,
      monthly: false,
      markers: [],
    },
  };
}

export function measurementChart(points, today, days) {
  const axis = dayAxis(today, days);
  const inRange = points.filter(({ date }) => date >= axis.start && date <= today);
  return inRange.length ? dayLine('', inRange, axis, false).chart : null;
}

export function exerciseCharts(records, exerciseId, today) {
  const earliest = shiftDay(today, 1 - LONGEST_EXERCISE_CHART);
  const history = historyOf(records, exerciseId)
    .filter(({ date }) => date >= earliest && date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!history.length) return [];

  const axis = dayAxis(today, Math.max(SHORTEST_EXERCISE_CHART, daysUntil(today, history[0].date) + 1));
  const { field } = KINDS[history[0].kind];
  const timed = field === 'seconds';
  const days = [...Map.groupBy(history, ({ date }) => date)]
    .map(([date, sessions]) => ({ date, sets: sessions.flatMap(({ sets }) => sets) }));
  // Once an exercise has weights, a set without one is a missing reading, not a weight of zero.
  const weighted = days
    .map(({ date, sets }) => ({ date, sets: sets.filter(({ weight }) => weight !== undefined) }))
    .filter(({ sets }) => sets.length);
  if (!weighted.length) {
    const best = days.map(({ date, sets }) => ({ date, value: highest(sets, field) }));
    return [dayLine(timed ? 'Longest set, seconds' : 'Most reps in a set', best, axis, true)];
  }

  const heaviest = weighted.map(({ date, sets }) => ({ date, sets, value: highest(sets, 'weight') }));
  const atHeaviest = heaviest.map(({ date, sets, value }) =>
    ({ date, value: highest(sets.filter(({ weight }) => weight === value), field) }));
  return [
    dayLine(nameWithUnit('Heaviest weight', weightUnit(records)), heaviest, axis, false),
    dayLine(timed ? 'Longest set at that weight, seconds' : 'Most reps at that weight', atHeaviest, axis, true),
  ];
}
