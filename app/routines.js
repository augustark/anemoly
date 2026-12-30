import { TRACKERS, localDate, shiftDay } from './trackers.js';
import { weekdayOf } from './workout.js';
import { HABITS, ANY_TIME } from './habits.js';
import { JOURNAL, JOURNAL_LIMIT } from './journal.js';
import { passageOn } from './passages.js';

export const ROUTINE = { id: 'routine', label: 'Routine', type: 'routine', multiple: true };
export const ROUTINE_DAY = { id: 'routine-day', label: 'Routine day', type: 'routineDay', multiple: true };
export const ROUTINE_SOURCES = [ROUTINE.id, ROUTINE_DAY.id];
export const ROUTINE_NAME_LIMIT = 40;
export const ROUTINE_CUE_LIMIT = 60;
export const STEP_LIMIT = 30;
export const STEP_TEXT_LIMIT = 100;
export const STEP_KINDS = ['habit', 'tracker', 'text', 'question', 'reading'];
export const READINGS = { stoic: 'Stoic passage' };
// Kinds whose words are typed rather than chosen, with what to say when there are none.
export const TYPED_KINDS = { text: 'Write the step first.', question: 'Write the question first.' };
export const REMOVED_ROUTINE = 'Removed routine';

const STEP_TRACKER_TYPES = ['done', 'choice', 'multi', 'number'];
export const STEP_TRACKERS = TRACKERS.filter(({ id, type }) => STEP_TRACKER_TYPES.includes(type) && id !== HABITS.id);

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const routineDayId = (date, routine) => `${date}-${ROUTINE_DAY.id}-${routine}`;

const liveOf = (records, trackerId) => records.filter((record) => record.trackerId === trackerId && !record.deleted);

const removed = (record) => ({ ...record, value: null, deleted: true });

export const routineList = (records) => liveOf(records, ROUTINE.id)
  .map(({ id, date, value }) => ({ id, date, ...value }))
  .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));

export const routinesOn = (routines, date) => routines.filter(({ days }) => days.includes(weekdayOf(date)));

const kindOf = (step) => STEP_KINDS.find((kind) => step[kind] !== undefined);

const isTyped = (kind) => Object.hasOwn(TYPED_KINDS, kind);

const sameTarget = (step, other) => !isTyped(kindOf(step)) && step[kindOf(step)] === other[kindOf(step)];

export function addStep(steps, step) {
  if (steps.length >= STEP_LIMIT) return { error: `A routine holds up to ${STEP_LIMIT} steps.` };
  const kind = kindOf(step);
  const clean = isTyped(kind) ? { ...step, [kind]: step[kind].trim() } : step;
  if (isTyped(kind) && !clean[kind]) return { error: TYPED_KINDS[kind] };
  if (isTyped(kind) && clean[kind].length > STEP_TEXT_LIMIT) return { error: `Use at most ${STEP_TEXT_LIMIT} characters.` };
  if (!clean[kind]) return { error: `Choose a ${kind}.` };
  if (steps.some((other) => sameTarget(clean, other))) return { error: `That ${kind} is already in this routine.` };
  return { steps: [...steps, clean] };
}

const switchedOn = (tracker, settings) => settings.get(tracker.id)?.on ?? Boolean(tracker.defaultOn);

// Why a step is left out of a run, if it is.
export function describeStep(step, habits, settings) {
  if (step.text !== undefined) return { name: step.text };
  if (step.question !== undefined) {
    return { name: step.question, ...(!switchedOn(JOURNAL, settings) && { hidden: 'Journal is off' }) };
  }
  if (step.reading !== undefined) return { name: READINGS[step.reading] };
  if (step.tracker !== undefined) {
    const tracker = STEP_TRACKERS.find(({ id }) => id === step.tracker);
    return { name: tracker.label, tracker, ...(!switchedOn(tracker, settings) && { hidden: 'Off' }) };
  }
  const habit = habits.find(({ id }) => id === step.habit);
  if (!habit) return { name: 'Removed habit', hidden: 'Removed habit' };
  return { name: habit.name, ...(habit.away && { hidden: 'Put away' }) };
}

export function planRoutine(records, { id, name, cue, days, steps, part }, today, newId) {
  const routines = routineList(records);
  const previous = routines.find((routine) => routine.id === id);
  if (id && !previous) return { writes: [] };
  const trimmed = name.trim();
  if (!trimmed) return { error: 'Enter a name.' };
  if (trimmed.length > ROUTINE_NAME_LIMIT) return { error: `Use at most ${ROUTINE_NAME_LIMIT} characters.` };
  const taken = routines.find((routine) => routine.id !== id && routine.name.toLowerCase() === trimmed.toLowerCase());
  if (taken) return { error: `There is already a routine called ${taken.name}.` };
  const follows = (cue ?? previous?.cue ?? '').trim();
  if (follows.length > ROUTINE_CUE_LIMIT) return { error: `Use at most ${ROUTINE_CUE_LIMIT} characters for the cue.` };
  let checked = [];
  for (const step of steps ?? previous?.steps ?? []) {
    const added = addStep(checked, step);
    if (added.error) return added;
    checked = added.steps;
  }
  const when = part ?? previous?.part;
  const value = {
    ...(when && when !== ANY_TIME && { part: when }),
    name: trimmed, ...(follows && { cue: follows }), days: [...new Set(days ?? previous?.days ?? [])].sort(), steps: checked,
  };
  return { writes: [{ id: previous?.id ?? newId, trackerId: ROUTINE.id, date: previous?.date ?? today, value }] };
}

export const planRemoveRoutine = (records, id) =>
  ({ writes: liveOf(records, ROUTINE.id).filter((record) => record.id === id).map(removed) });

export function textsDone(records, routineId, date) {
  return liveOf(records, ROUTINE_DAY.id).find(({ id }) => id === routineDayId(date, routineId))?.value.done ?? [];
}

const stepOf = (records, routineId, stepId) =>
  routineList(records).find(({ id }) => id === routineId)?.steps.find(({ id }) => id === stepId);

// The Journal entry is the only record that a question was answered, so it is also what ticks the step.
export const answerOn = (journalRecords, stepId, date) => liveOf(journalRecords, JOURNAL.id)
  .filter((entry) => entry.date === date && entry.value.step === stepId)
  .sort((a, b) => b.editedAt.localeCompare(a.editedAt))[0];

export function planStepAnswer(journalRecords, routineRecords, { routineId, stepId, date, text }, today, newId) {
  const step = stepOf(routineRecords, routineId, stepId);
  if (step?.question === undefined) return { error: 'That question is no longer in this routine.' };
  if (date > today) return { error: 'Choose a date up to today.' };
  const trimmed = text.trim();
  if (!trimmed) return { error: 'Write something first.' };
  if (trimmed.length > JOURNAL_LIMIT) return { error: `Use at most ${JOURNAL_LIMIT} characters.` };
  const previous = answerOn(journalRecords, stepId, date);
  const value = { text: trimmed, question: previous?.value.question ?? step.question, step: stepId, ...(previous?.value.event && { event: previous.value.event }) };
  return { writes: [{ id: previous?.id ?? newId, trackerId: JOURNAL.id, date, value }] };
}

export function planTapText(records, routineId, stepId, date, today) {
  const step = stepOf(records, routineId, stepId);
  if (date > today || (step?.text === undefined && step?.reading === undefined)) return { writes: [] };
  const done = textsDone(records, routineId, date);
  const next = done.some(({ id }) => id === stepId)
    ? done.filter(({ id }) => id !== stepId)
    : [...done, { id: stepId, text: step.text ?? passageOn(date).source }];
  const day = { id: routineDayId(date, routineId), trackerId: ROUTINE_DAY.id, date, value: { routine: routineId, done: next } };
  return { writes: [next.length ? day : removed(day)] };
}

export function routineDays(records, today) {
  const names = new Map(routineList(records).map(({ id, name }) => [id, name]));
  const days = Map.groupBy(liveOf(records, ROUTINE_DAY.id).filter(({ date }) => date <= today), ({ date }) => date);
  return new Map([...days].map(([date, entries]) => [date, entries
    .map(({ value }) => ({ name: names.get(value.routine) ?? REMOVED_ROUTINE, texts: value.done.map(({ text }) => text) }))
    .sort((a, b) => a.name.localeCompare(b.name))]));
}

// An item of a running page's address is the routine's id, followed by @date for a day other than today.
export function runAddress(item, today = localDate()) {
  const [id, date, ...rest] = item.split('@');
  if (date === undefined) return { id, date: today };
  const valid = !rest.length && DATE.test(date) && shiftDay(date, 0) === date && date <= today;
  return valid ? { id, date } : { id, date: today, invalid: true };
}

export const runHash = (id, date, today = localDate()) =>
  `#/tracker/habits/routine/${id}${date && date < today ? `@${date}` : ''}`;
