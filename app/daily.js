import { shiftDay, localDate, sumMoney, formatAmount, amountOf, nearLabel, dayLabel, dateLabel } from './trackers.js';
import { monthStart, addMonths, daysUntil, budgetOf, dueItems, openItems, lastDone } from './due.js';
import { startOfWeek, nextWorkout, historyByDate, comingWorkouts } from './workout.js';
import { readingsOf, usualValue, USUAL_WINDOW_DAYS } from './facts.js';
import { lengthText } from './sleep.js';
import { occurrences, eventDetail, EVENT } from './events.js';
import { todos } from './notes.js';
import { doneOn, dayHabits, skipsOn } from './habits.js';
import { textsDone, answerOn } from './routines.js';

const AVERAGE_DAYS = 7;
const AVERAGE_READINGS = 4;
const AHEAD_DAYS = 7;
const LOWER_QUARTILE = 0.25;
const UPPER_QUARTILE = 0.75;

export const weekOf = (date) => Array.from({ length: 7 }, (_, index) => shiftDay(startOfWeek(date), index));

export const weekMarks = (date, stateOn) => weekOf(date).map((day) => (day > date ? 0 : stateOn(day)));

export const habitState = (habits, done, date, skips) => {
  const offered = dayHabits(habits, done, date, skips);
  const count = offered.filter(({ id }) => done.has(id)).length;
  if (!count) return 0;
  return count === offered.length ? 1 : 'half';
};

// The middle half of the recent values, or nothing until there are enough of them.
export function usualRange(values, minimum) {
  if (values.length < minimum) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (fraction) => {
    const position = (sorted.length - 1) * fraction;
    const below = sorted[Math.floor(position)];
    return below + (sorted[Math.ceil(position)] - below) * (position % 1);
  };
  return { low: at(LOWER_QUARTILE), high: at(UPPER_QUARTILE) };
}

export const recentValues = (records, trackerId, today) => {
  const earliest = shiftDay(today, -USUAL_WINDOW_DAYS);
  return [...readingsOf(records, trackerId, today)].filter(([date]) => date >= earliest).map(([, value]) => value);
};

const latestOf = (readings) => [...readings].at(-1) ?? [];

const dated = (date, shown, text) => [date === shown ? '' : `${nearLabel(date, localDate())}.`, text].filter(Boolean).join(' ');

export function againstUsual(hours, usual) {
  if (usual === null) return 'Your usual appears after 4 weeks.';
  const minutes = Math.round((hours - usual) * 60);
  if (!minutes) return 'Same as usual';
  return `${lengthText(Math.abs(minutes))} ${minutes > 0 ? 'more' : 'less'} than usual`;
}

export function sleepFacts(records, date) {
  const readings = readingsOf(records, 'sleep', date);
  const [day, hours] = latestOf(readings);
  if (!day) return { value: null, detail: 'No readings yet', on: null };
  return {
    value: lengthText(Math.round(hours * 60)), on: day,
    detail: dated(day, date, againstUsual(hours, usualValue(readings, day))),
  };
}

const meanOf = (values) => sumMoney(values) / values.length;

// The values of the days up to and including `date`.
const lastDays = (readings, date, days) => {
  const earliest = shiftDay(date, 1 - days);
  return [...readings].filter(([other]) => other >= earliest && other <= date).map(([, value]) => value);
};

// The average of the week up to `date`, once it has enough readings.
export function weekAverage(readings, date) {
  const week = lastDays(readings, date, AVERAGE_DAYS);
  return week.length >= AVERAGE_READINGS ? meanOf(week) : null;
}

export function againstValue(value, reference, unit, name) {
  const change = Math.round((value - reference) * 10) / 10;
  if (!change) return `Same as ${name}`;
  return `${Math.abs(change)} ${unit} ${change > 0 ? 'over' : 'under'} ${name}`;
}

// Stretches of the 7-day average, one point for each reading that has enough readings behind it.
export function averageRuns(readings, from, to) {
  const runs = [[]];
  for (const date of readings.keys()) {
    if (date < from || date > to) continue;
    const value = weekAverage(readings, date);
    if (value === null) runs.push([]);
    else runs.at(-1).push({ date, value });
  }
  return runs.filter((run) => run.length > 1);
}

export const USUAL_WEIGHT_DAYS = 28;
export const USUAL_WEIGHT_READINGS = 8;

// The usual range of the 4 weeks before `date`, or nothing.
export const usualBefore = (readings, date) =>
  usualRange(lastDays(readings, shiftDay(date, -1), USUAL_WEIGHT_DAYS), USUAL_WEIGHT_READINGS);

// One band for each week of the chart, from the 4 weeks before it.
export function usualBands(readings, from, to) {
  const bands = [];
  for (let start = startOfWeek(from); start <= to; start = shiftDay(start, 7)) {
    const range = usualBefore(readings, start);
    const end = shiftDay(start, 7);
    if (range) bands.push({ from: start < from ? from : start, to: end > to ? to : end, ...range });
  }
  return bands;
}

// Takes weights already in the shown unit.
export function weightFacts(records, date, unit) {
  const readings = readingsOf(records, 'weight', date);
  const [day, weight] = latestOf(readings);
  if (!day) return { value: null, detail: 'No readings yet', on: null };
  const average = weekAverage(readings, day);
  const before = [...readings.values()].at(-2);
  let detail = 'First reading';
  if (average !== null) detail = againstValue(weight, average, unit, 'your 7-day average');
  else if (before !== undefined) detail = againstValue(weight, before, unit, 'the reading before');
  return { value: `${weight} ${unit}`, on: day, detail: dated(day, date, detail) };
}

const total = (entries) => sumMoney(entries.map(({ value }) => amountOf(value)));

export const spentOn = (records, date) =>
  records.filter((record) => record.trackerId === 'spending' && record.date === date && !record.deleted);

export function moneyFacts(records, date, today) {
  const of = (trackerId) => records.filter((record) => record.trackerId === trackerId && !record.deleted);
  const month = monthStart(date);
  const onDay = total(spentOn(records, date));
  const dayText = `${formatAmount(onDay)} ${date === today ? 'today' : `on ${dayLabel(date, today)}`}`;
  const budget = budgetOf({ limits: of('budget'), spending: of('spending'), bills: of('bills') }, month);
  if (!budget) {
    const spent = of('spending').filter((record) => monthStart(record.date) === month);
    return { value: spent.length ? formatAmount(total(spent)) : null, detail: spent.length ? `Spent this month. ${dayText}` : 'No spending this month' };
  }
  const { limit, left } = budget;
  const toGo = daysUntil(shiftDay(addMonths(month, 1), -1), today);
  return {
    value: left < 0 ? `${formatAmount(-left)} over` : `${formatAmount(left)} left`,
    detail: `${[`Of ${formatAmount(limit.value)}`, month === monthStart(today) && `${toGo} ${toGo === 1 ? 'day' : 'days'} to go`].filter(Boolean).join(', ')}. ${dayText}`,
  };
}

const workoutName = ({ value }) => value.planName ?? 'Workout';

export function trainingFacts(records, date, today) {
  const history = historyByDate(records).filter((workout) => workout.date <= date);
  const [trainedOn] = latestOf(readingsOf(records, 'training', date));
  const last = history[0];
  let lastText = trainedOn ? `Last: ${nearLabel(trainedOn, today)}` : '';
  if (last) lastText = `Last: ${workoutName(last)}, ${nearLabel(last.date, today)}`;
  const next = date === today && nextWorkout(records, today);
  if (next) return { value: next.plan.value.name, detail: [`${nearLabel(next.date, today)}.`, lastText].filter(Boolean).join(' ') };
  const done = history.filter((workout) => workout.date === date);
  if (done.length) return { value: done.map(workoutName).join(', '), detail: '' };
  if (trainedOn === date) return { value: 'Trained', detail: '' };
  return { value: null, detail: lastText || 'No readings yet' };
}

export function dueFacts(records, tracker, today) {
  const [next] = openItems(records, tracker, today);
  const [done] = lastDone(records, tracker);
  const last = done && `Last done ${dateLabel(done.record.value.doneOn, today)}`;
  if (!next) return { value: 'Nothing due', detail: last ?? '' };
  return { value: next.record.value.name, detail: [`${nearLabel(next.date, today)}.`, last].filter(Boolean).join(' ') };
}

export function habitFacts(habits, records, date) {
  const done = doneOn(records, date);
  const offered = dayHabits(habits, done, date, skipsOn(records, date));
  const left = offered.filter(({ id }) => !done.has(id));
  const names = left.map(({ name }) => name).join(', ');
  if (!offered.length) return { value: null, detail: habits.length ? 'Nothing planned' : 'No habits yet' };
  return { value: left.length ? `${left.length} to do` : 'Nothing left', detail: names };
}

export const habitMarks = (habits, records, date) => weekMarks(date, (day) => habitState(habits, doneOn(records, day), day, skipsOn(records, day)));

// Steps of a routine done on the day, out of those shown.
export function routineProgress(steps, { date, habitsDone, dayEntries, routineRecords, journalRecords, routineId }) {
  const texts = textsDone(routineRecords, routineId, date);
  const isDone = (step) => {
    if (step.habit !== undefined) return habitsDone.has(step.habit);
    if (step.tracker !== undefined) return dayEntries.some(({ trackerId }) => trackerId === step.tracker);
    if (step.question !== undefined) return Boolean(answerOn(journalRecords, step.id, date));
    return texts.some(({ id }) => id === step.id);
  };
  return { done: steps.filter(isDone).length, total: steps.length };
}

// Due items that are for today or earlier, with those done today, and the ones still ahead within their lead.
export function splitDue(records, trackers, today) {
  const items = dueItems(records, trackers, today);
  return {
    now: items.filter(({ done, date }) => done || date <= today),
    ahead: items.filter(({ done, date }) => !done && date > today),
  };
}

export function comingEvents(records, today) {
  const until = shiftDay(today, AHEAD_DAYS);
  return records
    .filter((record) => record.trackerId === EVENT.id && !record.deleted)
    .flatMap((record) => occurrences(record, today, until).map(({ start }) => {
      const date = start < today ? today : start;
      return { record, start, date, time: record.value.time ?? '', detail: eventDetail(record, start, date) };
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
}

export const nextPlanned = (records, today) =>
  comingWorkouts(records, today, shiftDay(today, AHEAD_DAYS)).find(({ date }) => date > today) ?? null;

export function laterTodos(records, today) {
  return todos(records)
    .filter(({ value }) => value.due > today && (!value.doneOn || value.doneOn === today))
    .sort((a, b) => a.value.due.localeCompare(b.value.due));
}
