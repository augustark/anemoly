import { AMOUNT_RULES, localDate, shiftDay, numberError, parseNumber } from './trackers.js';
import { daysUntil } from './due.js';

export const EXERCISE = { id: 'exercise', label: 'Exercise', type: 'exercise', multiple: true };
export const WORKOUT = { id: 'workout', label: 'Workout', type: 'workout', multiple: true };
export const PLAN = { id: 'plan', label: 'Plan', type: 'plan', multiple: true };
export const PROGRAM = { id: 'program', label: 'Program', type: 'program', multiple: true };
export const EXERCISE_NAME_LIMIT = 60;
export const PROGRAM_NAME_LIMIT = 60;
export const PROGRAM_PLAN_LIMIT = 14;
export const PROGRAM_WEEKS_RULES = { min: 1, max: 52, integer: true };
export const PLAN_NAME_LIMIT = 60;
export const PLAN_EXERCISE_LIMIT = 20;
export const PLAN_SETS_RULES = { min: 1, max: 20, integer: true };
export const NEW_ROW_SETS = 3;
// Plans store the position in this list, so the order must never change.
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const WEIGHT_RULES = AMOUNT_RULES;
export const KINDS = {
  reps: { label: 'Reps', inputLabel: 'Reps', field: 'reps', rules: { min: 1, max: 1000, integer: true } },
  time: { label: 'Time', inputLabel: 'Seconds', field: 'seconds', rules: { min: 1, max: 86400, integer: true } },
};

const starter = (slug, name, kind = 'reps') => ({ id: `starter-${slug}`, name, kind });

// The ids are stored in workouts, so they must never change.
export const STARTERS = [
  starter('squat', 'Squat'), starter('deadlift', 'Deadlift'), starter('bench-press', 'Bench press'),
  starter('overhead-press', 'Overhead press'), starter('row', 'Row'), starter('pull-up', 'Pull-up'),
  starter('push-up', 'Push-up'), starter('lunge', 'Lunge'), starter('plank', 'Plank', 'time'),
];

const liveOf = (records, { id }) => records.filter((record) => record.trackerId === id && !record.deleted);

const ownExercises = (records) => liveOf(records, EXERCISE)
  .sort((a, b) => a.editedAt.localeCompare(b.editedAt))
  .map(({ id, value }) => ({ id, ...value, own: true }));

export const exercisesOf = (records) => [...STARTERS, ...ownExercises(records)];

const startOf = ({ value }) => Date.parse(value.startedAt);

const newestFirst = (records) => liveOf(records, WORKOUT).sort((a, b) => startOf(b) - startOf(a));

export const unfinishedWorkout = (records) => newestFirst(records).find(({ value }) => !value.finishedAt);

// "Last time" for a reopened workout must not come from one done after it.
export function lastSets(records, exerciseId, current) {
  const before = current ? startOf(current) : Infinity;
  for (const { value } of newestFirst(records).filter((workout) => startOf(workout) < before)) {
    const exercise = value.finishedAt && value.exercises.find((candidate) => candidate.exerciseId === exerciseId);
    if (exercise?.sets.length) return exercise.sets;
  }
  return [];
}

export function prefill(previous, logged, target, field) {
  if (previous.length || target === undefined) return previous[logged.length] ?? logged.at(-1);
  return { ...logged.at(-1), [field]: target };
}

export function planText({ sets, target }, kind) {
  if (target === undefined) return `Plan: ${sets} ${sets === 1 ? 'set' : 'sets'}`;
  return `Plan: ${sets} × ${target}${kind === 'time' ? ' s' : ''}`;
}

export function setText(set, kind, unit) {
  const count = kind === 'time' ? `${set.seconds} s` : `${set.reps}`;
  if (set.weight === undefined) return count;
  return `${set.weight}${unit ? ` ${unit}` : ''} × ${count}`;
}

export const setsText = (sets, kind, unit) => sets.map((set) => setText(set, kind, unit)).join(', ');

export function parseSet(kind, weightText, countText) {
  const { inputLabel, field, rules } = KINDS[kind];
  const weight = parseNumber(weightText, WEIGHT_RULES);
  if (weight.error) return { error: `Weight: ${weight.error}` };
  const count = parseNumber(countText, rules);
  if (count.error || count.value === null) return { error: `${inputLabel}: ${count.error ?? 'Enter a number.'}` };
  return { set: { ...(weight.value !== null && { weight: weight.value }), [field]: count.value } };
}

export function planAddExercise(records, { name, kind }, id, today) {
  const wanted = name.trim();
  const taken = exercisesOf(records).some((exercise) => exercise.name.toLocaleLowerCase() === wanted.toLocaleLowerCase());
  if (!wanted || wanted.length > EXERCISE_NAME_LIMIT || taken) return [];
  return [{ id, trackerId: EXERCISE.id, date: today, value: { name: wanted, kind } }];
}

const tombstone = (record) => ({ ...record, value: null, deleted: true });

export const planRemoveExercise = (records, id) =>
  liveOf(records, EXERCISE).filter((record) => record.id === id).map(tombstone);

const fromPlan = ({ name, exercises }) => ({
  planName: name,
  exercises: exercises.map(({ exerciseId, name: exerciseName, kind, sets, target }) => ({
    exerciseId, name: exerciseName, kind, sets: [], planned: { sets, ...(target !== undefined && { target }) },
  })),
});

export function planStart(records, id, now = new Date(), plan, program) {
  if (unfinishedWorkout(records)) return [];
  const value = { startedAt: now.toISOString(), ...(program && { program }), ...(plan ? fromPlan(plan) : { exercises: [] }) };
  return [{ id, trackerId: WORKOUT.id, date: localDate(now), value }];
}

const openWorkout = (records, id) =>
  liveOf(records, WORKOUT).find((record) => record.id === id && !record.value.finishedAt);

function changeOpen(records, workoutId, change) {
  const workout = openWorkout(records, workoutId);
  const exercises = workout && change(workout.value.exercises);
  return exercises ? [{ ...workout, value: { ...workout.value, exercises } }] : [];
}

const changeExercise = (records, workoutId, exerciseId, change) => changeOpen(records, workoutId, (exercises) => {
  const exercise = exercises.find((candidate) => candidate.exerciseId === exerciseId);
  const changed = exercise && change(exercise);
  return changed && exercises.map((candidate) => (candidate === exercise ? changed : candidate));
});

export const planInclude = (records, workoutId, { id, name, kind }) => changeOpen(records, workoutId, (exercises) =>
  !exercises.some(({ exerciseId }) => exerciseId === id) && [...exercises, { exerciseId: id, name, kind, sets: [] }]);

export const planExclude = (records, workoutId, exerciseId) => changeOpen(records, workoutId, (exercises) => {
  const kept = exercises.filter((exercise) => exercise.exerciseId !== exerciseId || exercise.sets.length);
  return kept.length < exercises.length && kept;
});

// The set count seen on screen stops a second tap, or a stale tab, from acting twice.
export const planLogSet = (records, workoutId, exerciseId, set, setsSeen) =>
  changeExercise(records, workoutId, exerciseId, (exercise) =>
    exercise.sets.length === setsSeen && { ...exercise, sets: [...exercise.sets, set] });

export const planRemoveSet = (records, workoutId, exerciseId, index, setsSeen) =>
  changeExercise(records, workoutId, exerciseId, (exercise) =>
    exercise.sets.length === setsSeen && { ...exercise, sets: exercise.sets.filter((_, position) => position !== index) });

export function planFinish(records, workoutId, now = new Date()) {
  const workout = openWorkout(records, workoutId);
  const exercises = workout?.value.exercises.filter(({ sets }) => sets.length);
  if (!exercises?.length) return [];
  const { date } = workout;
  return [
    { ...workout, value: { ...workout.value, finishedAt: now.toISOString(), exercises } },
    { id: `${date}/training`, trackerId: 'training', date, value: true },
  ];
}

export const planDiscard = (records, workoutId) => {
  const workout = openWorkout(records, workoutId);
  return workout ? [tombstone(workout)] : [];
};

const finishedNewestFirst = (records) => newestFirst(records).filter(({ value }) => value.finishedAt);

export const historyByDate = finishedNewestFirst;

export function historyExercises(records) {
  const names = new Map();
  for (const { value } of finishedNewestFirst(records)) {
    for (const { exerciseId, name } of value.exercises) {
      if (!names.has(exerciseId)) names.set(exerciseId, name);
    }
  }
  return [...names].map(([exerciseId, name]) => ({ exerciseId, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export const historyOf = (records, exerciseId) => finishedNewestFirst(records).flatMap(({ date, value }) =>
  value.exercises
    .filter((exercise) => exercise.exerciseId === exerciseId)
    .map(({ sets, kind }) => ({ date, sets, kind })));

const finishedWorkout = (records, id) => finishedNewestFirst(records).find((record) => record.id === id);

export function planReopen(records, id) {
  const workout = !unfinishedWorkout(records) && finishedWorkout(records, id);
  if (!workout) return [];
  const { finishedAt, ...value } = workout.value;
  return [{ ...workout, value }];
}

export function planRemoveWorkout(records, id) {
  const workout = finishedWorkout(records, id);
  return workout ? [tombstone(workout)] : [];
}

export const areWeekdays = (days) => Array.isArray(days) && new Set(days).size === days.length
  && days.every((day) => Number.isInteger(day) && day >= 0 && day < WEEKDAYS.length);

// getUTCDay starts the week on Sunday.
export const weekdayOf = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

export const isPlannedOn = ({ value }, date) => Boolean(value.days?.includes(weekdayOf(date)));


// The weekday in the first column of a week, as a position in WEEKDAYS. Set from Settings > Appearance.
let weekStart = 0;
export const setWeekStart = (day) => {
  weekStart = day;
};

export const weekOrder = () => WEEKDAYS.map((_, column) => (weekStart + column) % WEEKDAYS.length);

export const columnOf = (date) => (weekdayOf(date) - weekStart + WEEKDAYS.length) % WEEKDAYS.length;

export const startOfWeek = (date) => shiftDay(date, -columnOf(date));

export const inWeekOrder = (days) => weekOrder().filter((day) => days.includes(day));

export const weekdaysText = (days = []) => inWeekOrder(days).map((day) => WEEKDAYS[day]).join(', ');

export const plansOf = (records) => liveOf(records, PLAN).sort((a, b) => a.value.name.localeCompare(b.value.name));

export const programsOf = (records) => liveOf(records, PROGRAM).sort((a, b) => a.value.name.localeCompare(b.value.name));

const latestStartedFirst = (a, b) => startOf(b) - startOf(a);

export const runningProgram = (records) =>
  liveOf(records, PROGRAM).filter(({ value }) => value.startedAt).sort(latestStartedFirst)[0];

function turnFrom(records, { value }, from) {
  const plans = new Map(plansOf(records).map((plan) => [plan.id, plan]));
  for (let skipped = 0; skipped < value.planIds.length; skipped += 1) {
    const turn = (from + skipped) % value.planIds.length;
    const plan = plans.get(value.planIds[turn]);
    if (plan) return { plan, turn };
  }
  return null;
}

export function nextInProgram(records, program) {
  const { id } = program;
  const latest = finishedNewestFirst(records)
    .find((workout) => workout.value.program?.id === id && startOf(workout) >= startOf(program));
  return turnFrom(records, program, latest ? latest.value.program.turn + 1 : 0);
}

export function turnFor(records, planId) {
  const program = runningProgram(records);
  const next = program && nextInProgram(records, program);
  return next?.plan.id === planId ? { id: program.id, turn: next.turn } : undefined;
}

// The running program's plans come only from its turn order, and its plan goes first.
export function plansLeftOn(records, date, upNext) {
  const finished = finishedNewestFirst(records).filter((workout) => workout.date === date);
  const done = new Set(finished.map(({ value }) => value.planName));
  const program = runningProgram(records);
  const inProgram = new Set(program?.value.planIds);
  const weekly = plansOf(records)
    .filter((plan) => !inProgram.has(plan.id) && isPlannedOn(plan, date) && !done.has(plan.value.name));
  if (!program || !isPlannedOn(program, date) || finished.some(({ value }) => value.program?.id === program.id)) return weekly;
  const next = upNext ?? nextInProgram(records, program);
  return next ? [next.plan, ...weekly] : weekly;
}

// Each later training day takes the turn after the one before it, as if every planned workout gets done.
// ponytail: walks day by day from today and rereads the records each day; precompute if far months feel slow.
export function comingWorkouts(records, today, until) {
  const program = runningProgram(records);
  let next = program && nextInProgram(records, program);
  const days = [];
  for (let date = today; date <= until; date = shiftDay(date, 1)) {
    const plans = plansLeftOn(records, date, next);
    if (plans.length) days.push({ date, plans });
    if (next && plans[0] === next.plan) next = turnFrom(records, program, next.turn + 1);
  }
  return days;
}

export function nextWorkout(records, today) {
  const program = runningProgram(records);
  for (let ahead = 0; ahead <= WEEKDAYS.length; ahead += 1) {
    const date = shiftDay(today, ahead);
    const [plan] = plansLeftOn(records, date);
    if (plan) return { plan, date, ...(program?.value.planIds.includes(plan.id) && { program }) };
  }
  return null;
}

export function weekText({ value }, today) {
  const elapsed = daysUntil(today, localDate(new Date(value.startedAt)));
  const week = Math.max(0, Math.floor(elapsed / 7)) + 1;
  return week > value.weeks ? `Week ${week}, planned for ${value.weeks}` : `Week ${week} of ${value.weeks}`;
}

export const workoutMinutes = ({ value }) => Math.round((Date.parse(value.finishedAt) - Date.parse(value.startedAt)) / 60_000);

export const pastExercises = (records) => {
  const current = new Set(exercisesOf(records).map(({ id }) => id));
  return historyExercises(records)
    .filter(({ exerciseId }) => !current.has(exerciseId))
    .map(({ exerciseId, name }) => ({ id: exerciseId, name }));
};

export function historyDays(records, trainedDates) {
  const workouts = historyByDate(records);
  const logged = new Set(workouts.map(({ date }) => date));
  return [
    ...workouts.map((workout) => ({ date: workout.date, workout })),
    ...trainedDates.filter((date) => !logged.has(date)).map((date) => ({ date })),
  ].sort((a, b) => b.date.localeCompare(a.date));
}

export function parsePlanRow(exercise, setsValue, targetValue) {
  const { inputLabel, rules } = KINDS[exercise.kind];
  const sets = parseNumber(setsValue, PLAN_SETS_RULES);
  if (sets.error || sets.value === null) return { error: `${exercise.name}, sets: ${sets.error ?? 'Enter a number.'}` };
  const target = parseNumber(targetValue, rules);
  if (target.error) return { error: `${exercise.name}, ${inputLabel.toLowerCase()}: ${target.error}` };
  return { row: { ...exercise, sets: sets.value, ...(target.value !== null && { target: target.value }) } };
}

const isValidRow = ({ kind, sets, target }) => !numberError(sets, PLAN_SETS_RULES)
  && (target === undefined || !numberError(target, KINDS[kind].rules));

function nameProblem(others, id, name, limit, noun) {
  const wanted = name.trim().toLocaleLowerCase();
  if (!wanted) return 'Enter a name.';
  if (name.trim().length > limit) return `Keep the name to ${limit} characters.`;
  if (others.some((other) => other.id !== id && other.value.name.toLocaleLowerCase() === wanted)) {
    return `A ${noun} with that name already exists.`;
  }
  return undefined;
}

export function planProblem(records, id, { name, exercises, days = [] }) {
  const badName = nameProblem(plansOf(records), id, name, PLAN_NAME_LIMIT, 'plan');
  if (badName) return badName;
  if (!exercises.length) return 'Add an exercise to the plan.';
  if (exercises.length > PLAN_EXERCISE_LIMIT) return `A plan holds up to ${PLAN_EXERCISE_LIMIT} exercises.`;
  if (new Set(exercises.map(({ exerciseId }) => exerciseId)).size < exercises.length) return 'Add each exercise once.';
  if (!exercises.every(isValidRow)) return 'Check the sets and targets.';
  if (!areWeekdays(days)) return 'Check the days.';
  return undefined;
}

export function planSavePlan(records, id, { name, exercises, days = [] }, today) {
  const existing = records.find((record) => record.id === id);
  if (existing?.deleted || planProblem(records, id, { name, exercises, days })) return [];
  const value = { name: name.trim(), exercises, ...(days.length && { days: [...days].sort() }) };
  return [existing ? { ...existing, value } : { id, trackerId: PLAN.id, date: today, value }];
}

export const planRemovePlan = (records, id) =>
  liveOf(records, PLAN).filter((record) => record.id === id).map(tombstone);

export function programProblem(records, id, { name, planIds, days, weeks }) {
  const badName = nameProblem(programsOf(records), id, name, PROGRAM_NAME_LIMIT, 'program');
  if (badName) return badName;
  if (!planIds.length) return 'Add a plan to the program.';
  if (planIds.length > PROGRAM_PLAN_LIMIT) return `A program holds up to ${PROGRAM_PLAN_LIMIT} plans.`;
  if (!areWeekdays(days) || !days.length) return 'Choose a training day.';
  const badWeeks = numberError(weeks, PROGRAM_WEEKS_RULES);
  return badWeeks && `Weeks: ${badWeeks}`;
}

export function planSaveProgram(records, id, fields, today) {
  const existing = records.find((record) => record.id === id);
  if (existing?.deleted || programProblem(records, id, fields)) return [];
  const { name, planIds, days, weeks } = fields;
  const startedAt = existing?.value.startedAt;
  const value = { name: name.trim(), planIds, days: [...days].sort(), weeks, ...(startedAt && { startedAt }) };
  return [existing ? { ...existing, value } : { id, trackerId: PROGRAM.id, date: today, value }];
}

export const planRemoveProgram = (records, id) =>
  liveOf(records, PROGRAM).filter((record) => record.id === id).map(tombstone);

// Every start time goes, so that an earlier program cannot become the running one again.
export const planStopProgram = (records) => liveOf(records, PROGRAM)
  .filter(({ value }) => value.startedAt)
  .map(({ value: { startedAt, ...value }, ...record }) => ({ ...record, value }));

export function planStartProgram(records, id, now = new Date()) {
  const program = liveOf(records, PROGRAM).find((record) => record.id === id);
  if (!program) return [];
  const stopped = planStopProgram(records).filter((record) => record.id !== id);
  return [...stopped, { ...program, value: { ...program.value, startedAt: now.toISOString() } }];
}

export const planChangeSet = (records, workoutId, exerciseId, index, set, setsSeen) =>
  changeExercise(records, workoutId, exerciseId, (exercise) =>
    exercise.sets.length === setsSeen
    && { ...exercise, sets: exercise.sets.map((old, position) => (position === index ? { ...old, ...set } : old)) });

export const planWorkoutNote = (records, workoutId, text) => {
  const workout = openWorkout(records, workoutId);
  if (!workout) return [];
  const { note, ...value } = workout.value;
  return [{ ...workout, value: { ...value, ...(text.trim() && { note: text.trim() }) } }];
};

export const isExerciseDone = ({ sets, planned }) => sets.length >= (planned?.sets ?? 1);

// The one chosen, else the first with sets to go, else the last.
export const currentExercise = (exercises, chosenId) => exercises.find(({ exerciseId }) => exerciseId === chosenId)
  ?? exercises.find((exercise) => !isExerciseDone(exercise)) ?? exercises.at(-1);

export const lastSetAt = ({ value }) =>
  value.exercises.flatMap(({ sets }) => sets).map(({ at }) => at).filter(Boolean).sort().at(-1);

// A longer gap is an interruption, not a rest.
const LONGEST_REST_SECONDS = 600;
export const RECENT_RESTS = 10;

// Seconds between one logged set and the next, newest last.
export const recentRests = (records) => newestFirst(records).reverse().flatMap(({ value }) => {
  const times = value.exercises.flatMap(({ sets }) => sets).map(({ at }) => Date.parse(at)).filter(Boolean).sort((a, b) => a - b);
  return times.slice(1).map((time, index) => Math.round((time - times[index]) / 1000))
    .filter((seconds) => seconds <= LONGEST_REST_SECONDS);
}).slice(-RECENT_RESTS);

// The heaviest set, and among equal weights the one with the most reps or seconds.
export function bestSet(sets, kind) {
  const { field } = KINDS[kind];
  return [...sets].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0) || b[field] - a[field])[0];
}

// One entry for each day the exercise was done, oldest first.
export const sessionsByDay = (records, exerciseId) => [...Map.groupBy(historyOf(records, exerciseId).reverse(), ({ date }) => date)]
  .map(([date, own]) => ({ date, kind: own[0].kind, sets: own.flatMap(({ sets }) => sets) }));
