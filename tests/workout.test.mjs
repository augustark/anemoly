import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STARTERS, unfinishedWorkout, lastSets, prefill, setsText, parseSet, planAddExercise, planStart, planInclude,
  planExclude, planLogSet, planRemoveSet, planFinish, planDiscard,
  recentRests, bestSet,
} from '../app/workout.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

process.env.TZ = 'Europe/London';

const AT = '2026-12-26T10:00:00.000Z';
const squat = STARTERS.find(({ name }) => name === 'Squat');
const performed = (sets, exercise = squat) =>
  ({ exerciseId: exercise.id, name: exercise.name, kind: exercise.kind, sets });
const workout = (id, startedAt, exercises, { finished = true, ...extra } = {}) => ({
  id, trackerId: 'workout', date: startedAt.slice(0, 10), editedAt: AT,
  value: { startedAt, ...(finished && { finishedAt: startedAt }), exercises }, ...extra,
});
const open = (sets = []) => workout('now', AT, [performed(sets)], { finished: false });
const five = { weight: 60, reps: 5 };

test('last time is the most recent finished workout', () => {
  const records = [
    workout('old', '2026-12-01T10:00:00.000Z', [performed([{ reps: 1 }])]),
    workout('recent', '2026-12-20T10:00:00.000Z', [performed([five])]),
    workout('deleted', '2026-12-24T10:00:00.000Z', [performed([{ reps: 2 }])], { deleted: true }),
    open([{ reps: 3 }]),
  ];
  assert.deepEqual(lastSets(records, squat.id), [five]);
  assert.deepEqual(lastSets(records, 'starter-row'), []);
});

test('prefill: same set number, past the end, none', () => {
  const previous = [{ reps: 8 }, { reps: 6 }];
  assert.deepEqual(prefill(previous, []), { reps: 8 });
  assert.deepEqual(prefill(previous, [{ reps: 9 }]), { reps: 6 });
  assert.deepEqual(prefill(previous, [{ reps: 9 }, { reps: 7 }]), { reps: 7 });
  assert.deepEqual(prefill([], [{ reps: 4 }]), { reps: 4 });
  assert.equal(prefill([], []), undefined);
});

test('logging twice from the same state writes one set, and a set can be removed', () => {
  const [logged] = planLogSet([open()], 'now', squat.id, five, 0);
  assert.deepEqual(logged.value.exercises[0].sets, [five]);
  assert.deepEqual(planLogSet([logged], 'now', squat.id, five, 0), []);
  const two = open([five, { reps: 3 }]);
  const [removed] = planRemoveSet([two], 'now', squat.id, 0, 2);
  assert.deepEqual(removed.value.exercises[0].sets, [{ reps: 3 }]);
  assert.deepEqual(planRemoveSet([removed], 'now', squat.id, 0, 2), []);
});

test('adding and removing exercises in a workout', () => {
  assert.deepEqual(planInclude([open()], 'now', squat), []);
  assert.equal(planInclude([open()], 'now', STARTERS[1])[0].value.exercises[1].name, 'Deadlift');
  assert.deepEqual(planExclude([open()], 'now', squat.id)[0].value.exercises, []);
  assert.deepEqual(planExclude([open([five])], 'now', squat.id), []);
});

test('only one unfinished workout', () => {
  const [started] = planStart([], 'a', new Date(2026, 11, 26, 23, 59));
  assert.equal(started.date, '2026-12-26');
  assert.deepEqual(planStart([started], 'b'), []);
  assert.equal(unfinishedWorkout([started]).id, 'a');
  const [discarded] = planDiscard([started], 'a');
  assert.equal(discarded.deleted, true);
  assert.equal(planStart([discarded], 'b').length, 1);
});

test('finishing drops empty exercises and marks Training on the start day', () => {
  const current = workout('now', AT, [performed([five]), performed([], STARTERS[1])], { finished: false, date: '2026-12-25' });
  const [finished, training] = planFinish([current], 'now', new Date('2026-12-26T12:00:00.000Z'));
  assert.equal(finished.value.finishedAt, '2026-12-26T12:00:00.000Z');
  assert.deepEqual(finished.value.exercises.map(({ name }) => name), ['Squat']);
  assert.deepEqual(training, { id: '2026-12-25/training', trackerId: 'training', date: '2026-12-25', value: true });
  assert.deepEqual(planFinish([finished], 'now'), []);
  assert.deepEqual(planFinish([open()], 'now'), []);
});

test('duplicate names are refused, ignoring case', () => {
  const add = (records, name) => planAddExercise(records, { name, kind: 'reps' }, 'x', '2026-12-26');
  assert.deepEqual(add([], ' squat '), []);
  const [dips] = add([], ' Dips ');
  assert.deepEqual(dips.value, { name: 'Dips', kind: 'reps' });
  assert.deepEqual(add([{ ...dips, editedAt: AT }], 'DIPS'), []);
  assert.equal(add([{ ...dips, deleted: true, value: null }], 'Dips').length, 1);
  assert.deepEqual(add([], 'x'.repeat(61)), []);
});

test('set text', () => {
  assert.equal(setsText([{ weight: 60, reps: 8 }, { weight: 22.5, reps: 6 }], 'reps'), '60 × 8, 22.5 × 6');
  assert.equal(setsText([{ reps: 8 }, { reps: 6 }], 'reps'), '8, 6');
  assert.equal(setsText([{ seconds: 45 }, { weight: 20, seconds: 45 }], 'time'), '45 s, 20 × 45 s');
});

test('set limits', () => {
  assert.deepEqual(parseSet('reps', '', '1000'), { set: { reps: 1000 } });
  assert.deepEqual(parseSet('time', '22,5', '86400'), { set: { weight: 22.5, seconds: 86400 } });
  for (const [kind, weight, count] of [
    ['reps', '', ''], ['reps', '', '0'], ['reps', '', '1001'], ['reps', '', '1.5'], ['time', '', '86401'],
    ['reps', '0', '5'], ['reps', '1.005', '5'], ['reps', '-1', '5'],
  ]) assert.ok(parseSet(kind, weight, count).error, `${kind} ${weight} ${count}`);
});

test('workouts and exercises survive a backup, and bad ones are rejected', () => {
  const parse = (entries) => parseBackup(JSON.stringify(buildBackup({ entries, settings: [] })));
  const exercise = { id: 'x', trackerId: 'exercise', date: '2026-12-26', value: { name: 'Hold', kind: 'time' }, editedAt: AT };
  const entries = [exercise, workout('done', AT, [performed([five, { reps: 3 }])]), open([five])];
  assert.deepEqual(parse(entries).entries, entries);
  const extra = workout('done', AT, [{ ...performed([{ ...five, note: 1 }]), note: 1 }]);
  assert.deepEqual(parse([extra]).entries[0].value.exercises, [performed([five])]);

  const value = (change) => ({ ...entries[1], value: { ...entries[1].value, ...change } });
  const bad = [
    { ...exercise, value: { name: '', kind: 'reps' } },
    { ...exercise, value: { name: 'x'.repeat(61), kind: 'reps' } },
    { ...exercise, value: { name: 'x', kind: 'distance' } },
    value({ startedAt: 'today' }),
    value({ finishedAt: '2026-12-26' }),
    value({ exercises: {} }),
    value({ exercises: [performed([]), performed([])] }),
    ...[{ seconds: 5 }, { reps: 5, seconds: 5 }, { reps: 0 }, { reps: 1001 }, { reps: 2.5 }, { reps: '5' },
      { reps: 5, weight: 0 }, { reps: 5, weight: 1.005 }, null].map((set) => value({ exercises: [performed([set])] })),
  ];
  for (const entry of bad) assert.deepEqual(parse([entry]), { error: DAMAGED }, JSON.stringify(entry.value));
});

test('rests are the gaps between logged sets, and an interruption is not one', () => {
  const at = (seconds) => new Date(Date.UTC(2026, 11, 1, 10, 0, seconds)).toISOString();
  const sets = [0, 90, 210, 5000, 5100].map((seconds) => ({ reps: 5, at: at(seconds) }));
  const records = [{ id: 'w', trackerId: 'workout', date: '2026-12-01', value: { startedAt: at(0), exercises: [{ exerciseId: 'a', sets }] } }];
  assert.deepEqual(recentRests(records), [90, 120, 100]);
  assert.equal(bestSet([{ weight: 60, reps: 8 }, { weight: 70, reps: 5 }, { weight: 70, reps: 6 }], 'reps').reps, 6);
});
