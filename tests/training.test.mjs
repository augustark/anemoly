import test from 'node:test';
import assert from 'node:assert/strict';
import { shiftDay } from '../app/trackers.js';
import { STARTERS, planSavePlan, nextWorkout, historyDays, pastExercises } from '../app/workout.js';
import {
  readingsOf, daysPerWeek, weeklyWorkoutCounts, usualWorkoutMinutes, setsByExercise,
} from '../app/facts.js';

process.env.TZ = 'Europe/London';

// A Saturday; the Monday of its week is 2026-12-21.
const TODAY = '2026-12-26';
const [squat, deadlift] = STARTERS;
const exercises = [{ exerciseId: squat.id, name: squat.name, kind: squat.kind, sets: 3 }];
const plan = (name, days) => ({ ...planSavePlan([], name, { name, exercises, days }, TODAY)[0], editedAt: TODAY });
const workout = (date, { minutes = 60, planName, sets = [{ reps: 5 }], exercise = squat, id = date } = {}) => ({
  id, trackerId: 'workout', date,
  value: {
    startedAt: `${date}T08:00:00.000Z`,
    finishedAt: new Date(Date.parse(`${date}T08:00:00.000Z`) + minutes * 60_000).toISOString(),
    exercises: [{ exerciseId: exercise.id, name: exercise.name, kind: exercise.kind, sets }],
    ...(planName && { planName }),
  },
});
const daysAgo = (...counts) => counts.map((count) => shiftDay(TODAY, -count));

test('next workout: today unless done, then the nearest day, first by name', () => {
  const next = (records) => {
    const found = nextWorkout(records, TODAY);
    return found && [found.plan.value.name, found.date];
  };
  assert.deepEqual(next([plan('Push', [5])]), ['Push', TODAY]);
  assert.deepEqual(next([plan('Push', [5]), plan('Legs', [0])]), ['Push', TODAY]);
  const done = workout(TODAY, { planName: 'Push' });
  assert.deepEqual(next([plan('Push', [5]), plan('Legs', [0]), done]), ['Legs', '2026-12-28']);
  assert.deepEqual(next([plan('Push', [5]), done]), ['Push', '2027-01-02']);
  assert.deepEqual(next([plan('Zed', [0]), plan('Arms', [0])]), ['Arms', '2026-12-28']);
  assert.equal(next([plan('Any', [])]), null);
});

test('workouts per week count Monday weeks, this week first', () => {
  const records = [
    workout('2026-12-21'), workout(TODAY), workout('2026-12-20'), workout('2026-11-30'), workout('2026-11-29'),
  ];
  assert.deepEqual(weeklyWorkoutCounts(records, TODAY), [
    { start: '2026-12-21', count: 2 }, { start: '2026-12-14', count: 1 },
    { start: '2026-12-07', count: 0 }, { start: '2026-11-30', count: 1 },
  ]);
});

test('training days per week wait for four weeks of readings', () => {
  const readings = (dates) => readingsOf(dates.map((date) => ({ trackerId: 'training', date, value: true })), 'training', TODAY);
  assert.equal(daysPerWeek(readings(daysAgo(27, 1)), TODAY), null);
  assert.equal(daysPerWeek(readings(daysAgo(28, 21, 14, 7, 1)), TODAY), 1.25);
});

test('usual length needs three recent workouts and leaves out forgotten timers', () => {
  const two = [workout('2026-12-01', { minutes: 40 }), workout('2026-12-02', { minutes: 50 })];
  const old = workout(shiftDay(TODAY, -57), { minutes: 10 });
  const forgotten = workout('2026-12-03', { minutes: 6 * 60 + 1 });
  assert.equal(usualWorkoutMinutes([...two, old, forgotten], TODAY), null);
  assert.equal(usualWorkoutMinutes([...two, old, forgotten, workout('2026-12-04', { minutes: 360 })], TODAY), 50);
});

test('sets by exercise for this month and last, only exercises with any', () => {
  const two = [{ reps: 5 }, { reps: 5 }];
  const records = [
    workout('2026-12-01', { sets: two }),
    workout('2026-11-30', { exercise: deadlift }),
    workout('2026-10-31', { exercise: STARTERS[2] }),
  ];
  assert.deepEqual(setsByExercise(records, TODAY), [
    { name: 'Deadlift', thisMonth: 0, lastMonth: 1 },
    { name: 'Squat', thisMonth: 2, lastMonth: 0 },
  ]);
});

test('history adds trained days without a workout, and removed exercises stay listed', () => {
  const gone = { id: 'own', name: 'Dips', kind: 'reps' };
  const records = [workout('2026-12-20', { exercise: gone })];
  assert.deepEqual(historyDays(records, ['2026-12-01', '2026-12-20', '2026-12-22']).map(({ date, workout: found }) =>
    [date, Boolean(found)]), [['2026-12-22', false], ['2026-12-20', true], ['2026-12-01', false]]);
  assert.deepEqual(pastExercises(records), [{ id: 'own', name: 'Dips' }]);
});
