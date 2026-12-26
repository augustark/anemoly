import { AMOUNT_RULES, localDate, parseNumber } from './trackers.js';

export const EXERCISE = { id: 'exercise', label: 'Exercise', type: 'exercise', multiple: true };
export const WORKOUT = { id: 'workout', label: 'Workout', type: 'workout', multiple: true };
export const EXERCISE_NAME_LIMIT = 60;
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

export function lastSets(records, exerciseId) {
  for (const { value } of newestFirst(records)) {
    const exercise = value.finishedAt && value.exercises.find((candidate) => candidate.exerciseId === exerciseId);
    if (exercise?.sets.length) return exercise.sets;
  }
  return [];
}

export const prefill = (previous, logged) => previous[logged.length] ?? logged.at(-1);

export function setText(set, kind) {
  const count = kind === 'time' ? `${set.seconds} s` : `${set.reps}`;
  return set.weight === undefined ? count : `${set.weight} × ${count}`;
}

export const setsText = (sets, kind) => sets.map((set) => setText(set, kind)).join(', ');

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

export function planStart(records, id, now = new Date()) {
  if (unfinishedWorkout(records)) return [];
  return [{ id, trackerId: WORKOUT.id, date: localDate(now), value: { startedAt: now.toISOString(), exercises: [] } }];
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
