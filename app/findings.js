import { TRACKERS, DAY_TAG, sumMoney, formatAmount, amountOf } from './trackers.js';
import { loggedDatesOf, measured } from './compare.js';
import { median } from './charts.js';
import { sleepDays } from './facts.js';
import { clockMinutes, clockText, lengthText, SLEEP_TIMES } from './sleep.js';
import { HABITS, HABIT, HABIT_DONE, habitList, habitTrackers, asHabitReading } from './habits.js';
import { UNITS, KG_PER_LB, weightUnit } from './units.js';

export const CAVEAT = 'This shows what moved together, not why.';
export const MINIMUM_SIDE_DAYS = 8;
export const MINIMUM_SPAN_DAYS = 21;
export const MINIMUM_SIDE_WEEKS = 4;
export const WEEK_KNOWN_DAYS = 4;
export const KIND_SIDE_DAYS = 3;
const PRIOR_SHARE = 0.5;
export const SHUFFLES = 4000;
const SHUFFLE_SEED = 2027;
export const FALSE_DISCOVERY_RATE = 0.05;
const SMALLEST_SHARE = 0.2;
const SMALLEST_DIFFERENCE = { sleep: 15, bedtime: 15, water: 0.5, work: 0.5 };
const SMALLEST_WEIGHT_KG = 0.2;
const SMALLEST_OF_AVERAGE = 0.2;
// ponytail: a year at most, so the shuffles stay quick; offer a range choice if older days should count.
const LONGEST_DAYS = 365;
const BEDTIME_STEP = 15;
const NOON = 12 * 60;
const DAY_MINUTES = 24 * 60;
const DAY_MS = 86_400_000;
const WEEKEND_FROM = 5;
const TOLERANCE = 1e-9;

const BEDTIME = { id: 'bedtime', label: 'Bedtime', role: 'did', type: 'bedtime' };
const NIGHT_IDS = new Set(['sleep', BEDTIME.id]);
const YES_TYPES = new Set(['done', 'multi', 'note', 'choice']);

// A date alone parses as UTC midnight, so this is a whole number with no DST gaps.
const dayNumber = (date) => Date.parse(date) / DAY_MS;
// Day 0 was a Thursday.
const weekdayFromMonday = (day) => (day + 3) % 7;
const weekOf = (day) => Math.floor((day + 3) / 7);

const isYesKind = ({ type }) => YES_TYPES.has(type);
const minutesAfterNoon = (timestamp) => (clockMinutes(timestamp) - NOON + DAY_MINUTES) % DAY_MINUTES;
const bedtimeText = (minutes) => clockText(Math.round(minutes) + NOON);
const sum = (numbers) => numbers.reduce((total, number) => total + number, 0);
const mean = (numbers) => sum(numbers) / numbers.length;
const counted = (number, noun) => `${number} ${noun}${number === 1 ? '' : 's'}`;

const isOn = (tracker, settings) => settings.get(tracker.id)?.on ?? Boolean(tracker.defaultOn);

function thingsOf({ settings, records, today }) {
  const habits = habitTrackers(habitList(records, settings, [], today).filter(({ away }) => !away));
  return TRACKERS.filter((tracker) => tracker.role && isOn(tracker, settings)).flatMap((tracker) => {
    if (tracker.id === HABITS.id) return habits;
    return tracker.id === 'sleep' ? [tracker, BEDTIME] : [tracker];
  });
}

// What a note about a finding is about: bedtime is part of Sleep.
export const aboutIds = (ids) => [...new Set(ids.map((id) => (id === BEDTIME.id ? 'sleep' : id)))];

const canBeChosen = ({ id }) => id !== 'weight';

export const findingChoices = (data) => thingsOf(data)
  .filter(canBeChosen)
  .map(({ id, label, role }) => ({ id, label, role }));

export const findingSources = () =>
  [...TRACKERS, DAY_TAG, SLEEP_TIMES, HABIT, HABIT_DONE, UNITS].map(({ id }) => id);

function readingValue(tracker, values) {
  if (tracker.type === 'amount') return sumMoney(values.map(amountOf));
  const [value] = values;
  if (tracker.type === 'choice') return Number(tracker.counted.includes(value));
  if (isYesKind(tracker)) return 1;
  return tracker.id === 'sleep' ? Math.round(value * 60) : amountOf(value);
}

function readingsByDay(thing, { byTracker, nights }) {
  if (thing.type === 'bedtime') {
    return [...nights].flatMap(([date, { night }]) =>
      (night ? [[dayNumber(date), minutesAfterNoon(night.startedAt)]] : []));
  }
  const byDate = Map.groupBy(byTracker.get(thing.id) ?? [], ({ date }) => date);
  return [...byDate].map(([date, own]) => [dayNumber(date), readingValue(thing, own.map(({ value }) => value))]);
}

// A choice without a reading stays unknown; other yes-or-no things, and blank amounts, count as none.
const fillsBlanks = (thing) => thing.blankIsZero || (isYesKind(thing) && thing.type !== 'choice');

function valuesOf(thing, context) {
  const readings = new Map(readingsByDay(thing, context));
  if (fillsBlanks(thing) && readings.size) {
    const first = Math.min(...readings.keys());
    for (const day of context.logged) if (day >= first && !readings.has(day)) readings.set(day, 0);
  }
  const last = NIGHT_IDS.has(thing.id) ? context.today : context.today - 1;
  return new Map([...readings]
    .filter(([day]) => day >= context.today - LONGEST_DAYS && day <= last)
    .sort(([a], [b]) => a - b));
}

// The more even of "median or more" and "more than the median", so days equal to the usual are never dropped.
function numberCut(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = median(sorted);
  const unevenness = (cut) => Math.abs(2 * sorted.filter((value) => value >= cut).length - sorted.length);
  const cuts = [sorted.find((value) => value >= middle), sorted.find((value) => value > middle)]
    .filter((cut) => cut > sorted[0]);
  return cuts.length ? cuts.reduce((best, cut) => (unevenness(cut) < unevenness(best) ? cut : best)) : null;
}

function daySplit(thing, values) {
  if (!values.length) return null;
  if (isYesKind(thing)) return { isYes: Boolean };
  if (thing.type === 'bedtime') {
    const cut = Math.round(median(values) / BEDTIME_STEP) * BEDTIME_STEP;
    return { cut, isYes: (value) => value < cut };
  }
  const cut = numberCut(values);
  return cut === null ? null : { cut, isYes: (value) => value >= cut };
}

function weekSplit(thing, values) {
  const cut = values.length ? numberCut(values) : null;
  if (cut === null) return null;
  return { isYes: thing.type === 'bedtime' ? (value) => value < cut : (value) => value >= cut };
}

const byWeek = (values) => Map.groupBy(values, ([day]) => weekOf(day));

const weekAverages = (values) =>
  new Map([...byWeek(values)].map(([week, days]) => [week, mean(days.map(([, value]) => value))]));

function weeklyValues(thing, today) {
  return new Map([...byWeek(thing.values)]
    .filter(([week, days]) => week < weekOf(today) && days.length >= WEEK_KNOWN_DAYS)
    .map(([week, days]) => {
      const values = days.map(([, value]) => value);
      return [week, isYesKind(thing) ? sum(values) : mean(values)];
    }));
}

// Sleep is saved on the day I wake up, so what I did, or how long I slept, is followed by the next date's night.
const daysUntilResult = (chosen, result) =>
  (NIGHT_IDS.has(result.id) && (!NIGHT_IDS.has(chosen.id) || chosen.id === 'sleep') ? 1 : 0);

function dayUnits(chosen, result, split) {
  const shift = daysUntilResult(chosen, result);
  return [...chosen.values].flatMap(([day, value]) => (result.values.has(day + shift) ? [{
    date: day,
    side: split.isYes(value),
    value: result.values.get(day + shift),
    prior: result.values.get(day + shift - 1),
  }] : []));
}

function weightUnits(chosen, weight, today) {
  const weekly = weeklyValues(chosen, today);
  const split = weekSplit(chosen, [...weekly.values()]);
  if (!split) return [];
  const averages = weekAverages(weight.values);
  const change = (week) => (averages.has(week) && averages.has(week + 1)
    ? averages.get(week + 1) - averages.get(week) : undefined);
  return [...weekly].filter(([week]) => change(week) !== undefined).map(([week, value]) =>
    ({ date: week, side: split.isYes(value), value: change(week), prior: change(week - 1) }));
}

const sidesOf = (units, key) => [true, false].map((side) =>
  units.filter((unit) => unit.side === side && unit[key] !== undefined).map((unit) => unit[key]));

function difference(units, key = 'value') {
  const [yes, no] = sidesOf(units, key);
  return yes.length && no.length ? mean(yes) - mean(no) : null;
}

const pointsSameWay = (units, overall) => (difference(units) ?? 0) * overall > TOLERANCE;

function smallestDifference(result, units, unit) {
  if (result.id === 'weight') return unit === 'lb' ? SMALLEST_WEIGHT_KG / KG_PER_LB : SMALLEST_WEIGHT_KG;
  if (isYesKind(result)) return SMALLEST_SHARE;
  return SMALLEST_DIFFERENCE[result.id] ?? SMALLEST_OF_AVERAGE * mean(units.map(({ value }) => value));
}

function sameOnWeekdaysAndWeekends(units, overall) {
  const judged = [false, true]
    .map((weekend) => units.filter(({ date }) => (weekdayFromMonday(date) >= WEEKEND_FROM) === weekend))
    .filter((kind) => sidesOf(kind, 'value').every((side) => side.length >= KIND_SIDE_DAYS));
  return judged.length > 0 && judged.every((kind) => pointsSameWay(kind, overall));
}

function alreadyDifferent(units, overall) {
  const before = difference(units, 'prior');
  return before !== null && before * overall > 0 && Math.abs(before) >= PRIOR_SHARE * Math.abs(overall) - TOLERANCE;
}

// mulberry32, seeded the same every time so the page gives the same answer.
function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

// Within a stratum, (yes average - no average) * n1*n0/(n1+n0) equals the yes sum less a constant,
// so only the yes sum is shuffled. The smaller side is drawn and, if that is "no", taken from the total.
function permutationTest(units, stratumOf) {
  const strata = [...Map.groupBy(units, stratumOf).values()].map((members) => {
    const values = Float64Array.from(members, ({ value }) => value);
    const total = sum(values);
    const yes = members.filter(({ side }) => side);
    const drawYes = yes.length * 2 <= members.length;
    return {
      values,
      total,
      drawYes,
      draws: drawYes ? yes.length : members.length - yes.length,
      expected: (yes.length * total) / members.length,
      observed: sum(yes.map(({ value }) => value)),
    };
  });
  const statistic = sum(strata.map(({ observed, expected }) => observed - expected));
  const extreme = Math.abs(statistic) - TOLERANCE;
  const random = randomFrom(SHUFFLE_SEED);
  let atLeastAsExtreme = 0;
  for (let shuffle = 0; shuffle < SHUFFLES; shuffle += 1) {
    let shuffled = 0;
    for (const { values, total, drawYes, draws, expected } of strata) {
      let drawn = 0;
      for (let index = 0; index < draws; index += 1) {
        const other = index + Math.floor(random() * (values.length - index));
        const value = values[other];
        values[other] = values[index];
        values[index] = value;
        drawn += value;
      }
      shuffled += (drawYes ? drawn : total - drawn) - expected;
    }
    if (Math.abs(shuffled) >= extreme) atLeastAsExtreme += 1;
  }
  return { statistic, p: (1 + atLeastAsExtreme) / (1 + SHUFFLES) };
}

// The largest p that Benjamini-Hochberg still accepts.
function discoveryCutoff(pValues) {
  const sorted = [...pValues].sort((a, b) => a - b);
  return sorted.findLast((p, index) => p <= ((index + 1) / sorted.length) * FALSE_DISCOVERY_RATE) ?? 0;
}

function waitingText(units, weekly) {
  const smaller = Math.min(...sidesOf(units, 'value').map((side) => side.length));
  const needed = weekly ? MINIMUM_SIDE_WEEKS : MINIMUM_SIDE_DAYS;
  if (smaller < needed) return `${smaller} of the ${needed} ${weekly ? 'weeks' : 'days'} needed`;
  const span = units.at(-1).date - units[0].date + 1;
  return !weekly && span < MINIMUM_SPAN_DAYS ? `${span} of the ${MINIMUM_SPAN_DAYS} days needed` : null;
}

function judged(units, result, weekly, unit) {
  const overall = difference(units);
  const half = Math.floor(units.length / 2);
  const halves = [units.slice(0, half), units.slice(half)];
  const secondHalf = new Set(halves[1]);
  const { statistic, p } = permutationTest(units, (member) =>
    `${secondHalf.has(member)} ${!weekly && weekdayFromMonday(member.date) >= WEEKEND_FROM}`);
  const holds = Math.abs(overall) > TOLERANCE
    && Math.abs(overall) >= smallestDifference(result, units, unit) - TOLERANCE
    && (weekly || sameOnWeekdaysAndWeekends(units, overall))
    && halves.every((part) => pointsSameWay(part, overall))
    && !alreadyDifferent(units, overall)
    && statistic * overall > 0;
  return { holds, p };
}

function changeText(change, unit) {
  const size = Math.round(Math.abs(change) * 10) / 10;
  return size ? `${measured(size, unit)} ${change > 0 ? 'up' : 'down'}` : 'no change';
}

function weightText(chosen, [yes, no], unit) {
  const [more, fewer] = chosen.type === 'bedtime' ? ['earlier nights', 'later ones']
    : ['more', isYesKind(chosen) ? 'fewer' : 'less'];
  return `${changeText(mean(yes), unit)} on average over ${counted(yes.length, 'week')} with ${more}, `
    + `against ${changeText(mean(no), unit)} over ${no.length} with ${fewer}`;
}

function amountText(thing, value) {
  if (thing.type === 'bedtime') return bedtimeText(value);
  if (thing.id === 'sleep') return lengthText(Math.round(value));
  if (thing.id === 'work') return lengthText(Math.round(value * 60));
  if (thing.type === 'amount') return formatAmount(value);
  return measured(value, thing.unit);
}

function resultText(chosen, result, units, unit) {
  const sides = sidesOf(units, 'value');
  if (result.id === 'weight') return weightText(chosen, sides, unit);
  const [yes, no] = sides;
  if (isYesKind(result)) return `${sum(yes)} of ${counted(yes.length, 'day')}, against ${sum(no)} of ${no.length}`;
  const aDay = result.type === 'amount' ? ' a day' : '';
  return `${amountText(result, mean(yes))}${aDay} on average over ${counted(yes.length, 'day')}, `
    + `against ${amountText(result, mean(no))}${aDay} over ${no.length}`;
}

const resultLabel = ({ label, counted: options }) => (options ? `${label}, ${options.join(' or ')}` : label);

function sideTexts(chosen, split) {
  if (!split) {
    const needed = chosen.values.size ? 'Needs days with different values to compare.' : 'No days logged for this yet.';
    return { yesText: needed, noText: '' };
  }
  const values = [...chosen.values.values()];
  const yes = values.filter(split.isYes).length;
  const no = values.length - yes;
  if (isYesKind(chosen)) return { yesText: `${counted(yes, 'day')} with it`, noText: `${no} without` };
  if (chosen.type === 'bedtime') {
    return { yesText: `${counted(yes, 'night')} asleep before ${bedtimeText(split.cut)}`, noText: `${no} later` };
  }
  return { yesText: `${counted(yes, 'day')} with ${amountText(chosen, split.cut)} or more`, noText: `${no} with less` };
}

export function findingsFor(id, { settings, records, today }) {
  const live = records.filter(({ deleted }) => !deleted).map(asHabitReading);
  const context = {
    today: dayNumber(today),
    byTracker: Map.groupBy(live, ({ trackerId }) => trackerId),
    logged: [...loggedDatesOf(live)].map(dayNumber),
    nights: sleepDays(records, today),
  };
  const things = thingsOf({ settings, records, today }).map((thing) => ({ ...thing, values: valuesOf(thing, context) }));
  const chosen = things.find((thing) => thing.id === id);
  const split = daySplit(chosen, [...chosen.values.values()]);
  const unit = weightUnit(records);

  const compared = things.filter((thing) => thing !== chosen).map((result) => {
    const weekly = result.id === 'weight';
    const entry = { id: result.id, label: resultLabel(result) };
    if (!split) return { ...entry, waiting: 'Needs days with different values' };
    const units = weekly ? weightUnits(chosen, result, context.today) : dayUnits(chosen, result, split);
    const waiting = waitingText(units, weekly);
    if (waiting) return { ...entry, waiting };
    return { ...entry, text: resultText(chosen, result, units, unit), ...judged(units, result, weekly, unit) };
  });

  const tested = compared.filter(({ waiting }) => !waiting);
  const cutoff = discoveryCutoff(tested.map(({ p }) => p));
  const listed = (entries, textKey = 'text') =>
    entries.map((entry) => ({ id: entry.id, label: entry.label, text: entry[textKey] }));
  const isLinked = ({ holds, p }) => holds && p <= cutoff;
  return {
    ...sideTexts(chosen, split),
    linked: listed(tested.filter(isLinked)),
    none: listed(tested.filter((entry) => !isLinked(entry))),
    waiting: listed(compared.filter(({ waiting }) => waiting), 'waiting'),
  };
}
