import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STARTERS, lastSets, prefill, planText, parsePlanRow, planProblem, planSavePlan, planRemovePlan, planStart,
  planFinish, planReopen, planRemoveWorkout, historyByDate, historyExercises, historyOf,
} from '../app/workout.js';
import { restSeconds, restEnd, remainingSeconds, extendedEnd, countdown } from '../app/rest.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

const AT = '2026-12-26T10:00:00.000Z';
const [squat, deadlift] = STARTERS;
const row = (exercise, sets = 3, target) =>
  ({ exerciseId: exercise.id, name: exercise.name, kind: exercise.kind, sets, ...(target && { target }) });
const many = (count) => Array.from({ length: count }, (_, index) => row({ id: `e${index}`, name: 'x', kind: 'reps' }));
const pushDay = { name: 'Push day', exercises: [row(squat, 3, 8), row(deadlift)] };
const plan = (value = pushDay, id = 'p') => ({ id, trackerId: 'plan', date: '2026-12-26', value, editedAt: AT });
const workout = (id, startedAt, exercises, extra = {}) => ({
  id, trackerId: 'workout', date: startedAt.slice(0, 10), editedAt: AT,
  value: { startedAt, finishedAt: startedAt, exercises }, ...extra,
});
const performed = (reps, exercise = squat, name = exercise.name) =>
  ({ exerciseId: exercise.id, name, kind: exercise.kind, sets: [{ reps }] });

test('plan rules, duplicate names and the exercise limit', () => {
  const check = (value, records = [], id = 'n') => planProblem(records, id, { ...pushDay, ...value });
  assert.equal(check({}), undefined);
  assert.equal(check({ exercises: many(20) }), undefined);
  assert.ok(check({ exercises: many(21) }));
  assert.ok(check({ exercises: [] }));
  assert.ok(check({ exercises: [row(squat), row(squat)] }));
  assert.ok(check({ name: ' ' }));
  assert.ok(check({ name: 'x'.repeat(61) }));
  assert.ok(check({ name: ' push DAY ' }, [plan()]));
  assert.equal(check({}, [plan()], 'p'), undefined);
  assert.equal(check({}, [{ ...plan(), deleted: true, value: null }]), undefined);

  const exercise = { exerciseId: 'a', name: 'Squat', kind: 'reps' };
  assert.deepEqual(parsePlanRow(exercise, '3', '').row, { ...exercise, sets: 3 });
  assert.deepEqual(parsePlanRow(exercise, '20', '1000').row, { ...exercise, sets: 20, target: 1000 });
  for (const [sets, target] of [['', ''], ['0', ''], ['21', ''], ['1.5', ''], ['3', '0'], ['3', '1001'], ['3', '2.5']]) {
    assert.ok(parsePlanRow(exercise, sets, target).error, `${sets}/${target}`);
  }
});

test('saving and removing a plan', () => {
  const [created] = planSavePlan([], 'p', { ...pushDay, name: ' Push day ' }, '2026-12-26');
  assert.equal(created.value.name, 'Push day');
  const [edited] = planSavePlan([created], 'p', { ...pushDay, name: 'Legs' }, '2027-01-01');
  assert.deepEqual([edited.date, edited.value.name], ['2026-12-26', 'Legs']);
  const [removed] = planRemovePlan([edited], 'p');
  assert.equal(removed.deleted, true);
  assert.deepEqual(planSavePlan([removed], 'p', pushDay, '2027-01-01'), []);
});

test('a started workout copies the plan and is unaffected by later edits', () => {
  const source = plan(structuredClone(pushDay));
  const [started] = planStart([], 'w', new Date(AT), source.value);
  assert.equal(started.value.planName, 'Push day');
  assert.deepEqual(started.value.exercises.map(({ planned }) => planned), [{ sets: 3, target: 8 }, { sets: 3 }]);
  assert.deepEqual(started.value.exercises[0].sets, []);
  assert.deepEqual(planStart([started], 'w2', new Date(AT), source.value), []);
  const before = structuredClone(started);
  source.value.exercises[0].sets = 5;
  planSavePlan([source], 'p', { name: 'Other', exercises: [row(deadlift)] }, '2027-01-01');
  assert.deepEqual(started, before);
});

test('prefill takes last time, then the target', () => {
  const previous = [{ weight: 60, reps: 6 }];
  assert.deepEqual(prefill(previous, [], 8, 'reps'), previous[0]);
  assert.deepEqual(prefill([], [], 8, 'reps'), { reps: 8 });
  assert.deepEqual(prefill([], [{ weight: 50, reps: 7 }], 8, 'reps'), { weight: 50, reps: 8 });
  assert.equal(prefill([], [], undefined, 'reps'), undefined);
});

test('plan text', () => {
  assert.equal(planText({ sets: 3, target: 8 }, 'reps'), 'Plan: 3 × 8');
  assert.equal(planText({ sets: 3, target: 45 }, 'time'), 'Plan: 3 × 45 s');
  assert.equal(planText({ sets: 3 }, 'reps'), 'Plan: 3 sets');
  assert.equal(planText({ sets: 1 }, 'time'), 'Plan: 1 set');
});

test('rest time comes from timestamps, also after a long pause', () => {
  const end = restEnd(90, 1000);
  assert.equal(remainingSeconds(end, 1000), 90);
  assert.equal(remainingSeconds(end, 1001), 90);
  assert.equal(remainingSeconds(end, 8000), 83);
  assert.equal(remainingSeconds(end, end), 0);
  assert.equal(remainingSeconds(end, end + 3_600_000), 0);
  assert.equal(remainingSeconds(extendedEnd(end, 1000), 1000), 120);
  assert.equal(remainingSeconds(extendedEnd(end, end + 5000), end + 5000), 30);
  assert.equal(countdown(83), '1:23');
  assert.equal(countdown(5), '0:05');
  assert.deepEqual([restSeconds(null), restSeconds('0'), restSeconds('120'), restSeconds('7')], [90, 0, 120, 90]);
});

test('reopen, and last time for an older workout', () => {
  const records = [
    workout('first', '2026-12-01T10:00:00.000Z', [performed(1)]),
    workout('middle', '2026-12-10T10:00:00.000Z', [performed(2)]),
    workout('last', '2026-12-20T10:00:00.000Z', [performed(3)]),
  ];
  const [reopened] = planReopen(records, 'middle');
  assert.equal(reopened.value.finishedAt, undefined);
  const now = [records[0], reopened, records[2]];
  assert.deepEqual(lastSets(now, squat.id, reopened), [{ reps: 1 }]);
  assert.deepEqual(lastSets(records, squat.id, records[0]), []);
  assert.deepEqual(planReopen(now, 'last'), []);
  const [finished, training] = planFinish(now, 'middle', new Date(AT));
  assert.equal(finished.value.finishedAt, AT);
  assert.equal(training.id, '2026-12-10/training');
  assert.equal(planRemoveWorkout(records, 'first')[0].deleted, true);
  assert.deepEqual(planRemoveWorkout(now, 'middle'), []);
});

test('history by date and by exercise, removed exercises and old workouts included', () => {
  const gone = { id: 'own', name: 'Dips', kind: 'reps' };
  const records = [
    workout('old', '2026-12-01T10:00:00.000Z', [performed(5, gone, 'Dip'), performed(1)]),
    workout('new', '2026-12-20T10:00:00.000Z', [performed(6, gone)]),
    workout('removed', '2026-12-22T10:00:00.000Z', [performed(9)], { deleted: true }),
  ];
  assert.deepEqual(historyByDate(records).map(({ id }) => id), ['new', 'old']);
  assert.deepEqual(historyExercises(records), [{ exerciseId: 'own', name: 'Dips' }, { exerciseId: squat.id, name: 'Squat' }]);
  assert.deepEqual(historyOf(records, 'own').map(({ date, sets }) => [date, sets[0].reps]),
    [['2026-12-20', 6], ['2026-12-01', 5]]);
});

test('plans and planned workouts survive a backup, old workouts too, and bad ones are rejected', () => {
  const parse = (entries) => parseBackup(JSON.stringify(buildBackup({ entries, settings: [] })));
  const [started] = planStart([], 'w', new Date(AT), pushDay);
  const planned = { ...started, editedAt: AT };
  const old = workout('old', AT, [performed(5)]);
  assert.deepEqual(parse([plan(), planned, old]).entries, [plan(), planned, old]);
  const extra = plan({ ...pushDay, note: 1, exercises: [{ ...row(squat), note: 1 }] });
  assert.deepEqual(parse([extra]).entries[0].value, { name: 'Push day', exercises: [row(squat)] });

  const withPlanned = (value) => ({ ...old, value: { ...old.value, exercises: [{ ...performed(5), planned: value }] } });
  const bad = [
    ...[
      { name: '' }, { name: 'x'.repeat(61) }, { exercises: [] }, { exercises: many(21) }, { exercises: {} },
      { exercises: [row(squat), row(squat)] }, { exercises: [row(squat, 0)] }, { exercises: [row(squat, 21)] },
      { exercises: [{ ...row(squat), target: 1001 }] }, { exercises: [{ ...row(squat), target: 1.5 }] },
      { exercises: [{ ...row(squat), kind: 'x' }] },
    ].map((change) => plan({ ...pushDay, ...change })),
    { ...old, value: { ...old.value, planName: '' } },
    withPlanned(null), withPlanned({}), withPlanned({ sets: 21 }), withPlanned({ sets: 3, target: 0 }),
  ];
  for (const entry of bad) assert.deepEqual(parse([entry]), { error: DAMAGED }, JSON.stringify(entry.value));
});
