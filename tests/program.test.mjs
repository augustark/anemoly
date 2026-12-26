import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STARTERS, PROGRAM, planSavePlan, planRemovePlan, planStart, planFinish, planReopen, planRemoveWorkout, plansLeftOn,
  nextWorkout, turnFor, weekText, runningProgram, programProblem, planSaveProgram, planStartProgram, planStopProgram,
} from '../app/workout.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

process.env.TZ = 'Europe/London';

const AT = '2026-12-26T10:00:00.000Z';
// 2026-12-28 is a Monday.
const [SATURDAY, MONDAY, TUESDAY, WEDNESDAY, THURSDAY] = ['2026-12-26', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
const [squat] = STARTERS;
const exercises = [{ exerciseId: squat.id, name: squat.name, kind: squat.kind, sets: 3 }];
const stamped = ([record]) => ({ ...record, editedAt: AT });
const plan = (name, days) => stamped(planSavePlan([], name, { name, exercises, days }, SATURDAY));
const fields = { name: 'Base', planIds: ['A', 'B', 'A'], days: [0, 2], weeks: 8 };
const program = (id = 'base', change = {}, startedAt = '2026-12-28T06:00:00.000Z') => {
  const record = stamped(planSaveProgram([], id, { ...fields, name: id, ...change }, SATURDAY));
  return startedAt ? { ...record, value: { ...record.value, startedAt } } : record;
};
const plans = [plan('A', [4]), plan('B', []), plan('C', [])];
const workout = (date, turn, id = 'base', planName = 'A') => ({
  id: `${date}-${id}-${turn}`, trackerId: 'workout', date, editedAt: AT,
  value: {
    startedAt: `${date}T10:00:00.000Z`, finishedAt: `${date}T11:00:00.000Z`, planName,
    ...(turn !== null && { program: { id, turn } }),
    exercises: [{ exerciseId: squat.id, name: squat.name, kind: squat.kind, sets: [{ reps: 5 }] }],
  },
});
const next = (records, today) => {
  const found = nextWorkout(records, today);
  return found && [found.plan.id, found.date, found.program?.id];
};
const turnIn = (records) => ['A', 'B', 'C'].map((id) => turnFor(records, id)?.turn);

test('plans run in turn, repeats included, and wrap round', () => {
  const records = [...plans, program()];
  assert.deepEqual(next(records, MONDAY), ['A', MONDAY, 'base']);
  const done = (...turns) => [...records, ...turns.map((turn, index) => workout(`2027-01-0${index + 1}`, turn))];
  assert.deepEqual(turnIn(done(0)), [undefined, 1, undefined]);
  assert.deepEqual(turnIn(done(0, 1)), [2, undefined, undefined]);
  assert.deepEqual(turnIn(done(0, 1, 2)), [0, undefined, undefined]);
});

test('a skipped training day or a day already done only moves the date', () => {
  const records = [...plans, program()];
  assert.deepEqual(next(records, TUESDAY), ['A', WEDNESDAY, 'base']);
  const done = workout(MONDAY, 0);
  assert.deepEqual(next([...records, done], MONDAY), ['B', WEDNESDAY, 'base']);
  assert.deepEqual(next([...plans, program('base', { days: [0] }), done], MONDAY), ['B', '2027-01-04', 'base']);
});

test('other plans keep their weekdays, and the program wins today and ties', () => {
  const withOwn = [plan('A', [1]), plans[1], plan('C', [0, 1, 2]), program()];
  const names = (date, extra = []) => plansLeftOn([...withOwn, ...extra], date).map(({ id }) => id);
  assert.deepEqual([names(MONDAY), names(TUESDAY), names(WEDNESDAY)], [['A', 'C'], ['C'], ['A', 'C']]);
  assert.deepEqual(names(MONDAY, [workout(MONDAY, 0)]), ['C']);
  assert.deepEqual(next(withOwn, MONDAY), ['A', MONDAY, 'base']);
  assert.deepEqual(next(withOwn, TUESDAY), ['C', TUESDAY, undefined]);
  assert.deepEqual(next([...withOwn, workout(MONDAY, 0)], MONDAY), ['C', MONDAY, undefined]);
  assert.deepEqual(next([...plans, plan('D', [2]), program()], TUESDAY), ['A', WEDNESDAY, 'base']);
});

test('removed plans are skipped, and a shorter list wraps', () => {
  const [gone] = planRemovePlan(plans, 'B');
  const left = [plans[0], gone, program(), workout(MONDAY, 0)];
  assert.deepEqual(turnFor(left, 'A'), { id: 'base', turn: 2 });
  const none = [program('base', { planIds: ['B'] }), plans[2], gone];
  assert.deepEqual(next(none, MONDAY), null);
  assert.deepEqual(next([...none, plan('E', [3])], MONDAY), ['E', THURSDAY, undefined]);
  const shorter = [...plans, program('base', { planIds: ['A', 'B'] }), workout(MONDAY, 2)];
  assert.deepEqual(turnFor(shorter, 'B'), { id: 'base', turn: 1 });
});

test('starting a workout records the turn; removing and reopening it follow', () => {
  const records = [...plans, program()];
  assert.equal(turnFor(records, 'B'), undefined);
  const [started] = planStart([], 'w', new Date('2026-12-28T10:00:00.000Z'), plans[0].value, turnFor(records, 'A'));
  assert.deepEqual(started.value.program, { id: 'base', turn: 0 });
  assert.equal('program' in planStart([], 'x', new Date(AT), plans[2].value, turnFor(records, 'C'))[0].value, false);
  const [finished] = planFinish([{ ...started, value: { ...started.value, exercises: workout(MONDAY, 0).value.exercises } }], 'w');
  assert.deepEqual(turnFor([...records, finished], 'B'), { id: 'base', turn: 1 });
  assert.deepEqual(planReopen([finished], 'w')[0].value.program, { id: 'base', turn: 0 });
  assert.equal(turnFor([...records, ...planRemoveWorkout([finished], 'w')], 'A').turn, 0);
});

test('switching programs, switching back and stopping', () => {
  const first = program('first', {}, '2026-12-01T06:00:00.000Z');
  const second = program('second', {}, null);
  const apply = (records, changes) => records.map((record) => changes.find(({ id }) => id === record.id) ?? record);
  let records = [first, second];
  records = apply(records, planStartProgram(records, 'second', new Date('2026-12-10T06:00:00.000Z')));
  assert.equal(runningProgram(records).id, 'second');
  assert.equal(records[0].value.startedAt, undefined);
  records = apply(records, planStartProgram(records, 'first', new Date('2026-12-20T06:00:00.000Z')));
  const past = workout('2026-12-05', 1, 'first');
  assert.equal(turnFor([...plans, ...records, past], 'A').turn, 0);
  records = apply(records, planStopProgram(records));
  assert.equal(runningProgram(records), undefined);
  assert.deepEqual(plansLeftOn([...plans, ...records], '2027-01-01').map(({ id }) => id), ['A']);
});

test('week text counts seven local days from the start', () => {
  const on = (startedAt, today, weeks = 8) => weekText({ value: { startedAt, weeks } }, today);
  const start = '2027-03-22T23:30:00.000Z';
  assert.equal(on(start, '2027-03-22'), 'Week 1 of 8');
  assert.equal(on(start, '2027-03-28'), 'Week 1 of 8');
  assert.equal(on(start, '2027-03-29'), 'Week 2 of 8');
  // The clocks go forward on 2027-03-28, so this start is already 2027-04-01 there.
  assert.equal(on('2027-03-31T23:30:00.000Z', '2027-04-07'), 'Week 1 of 8');
  assert.equal(on(start, '2027-05-16'), 'Week 8 of 8');
  assert.equal(on(start, '2027-05-17'), 'Week 9, planned for 8');
  assert.equal(on('2026-12-28T12:00:00.000Z', '2027-01-04'), 'Week 2 of 8');
});

test('program rules and saving', () => {
  const check = (change, records = [], id = 'n') => programProblem(records, id, { ...fields, ...change });
  assert.equal(check({ planIds: Array(14).fill('A'), weeks: 52 }), undefined);
  for (const change of [
    { name: ' ' }, { name: 'x'.repeat(61) }, { planIds: [] }, { planIds: Array(15).fill('A') }, { days: [] },
    { days: [7] }, { weeks: null }, { weeks: 0 }, { weeks: 53 }, { weeks: 1.5 },
  ]) assert.ok(check(change), JSON.stringify(change));
  assert.ok(check({ name: ' BASE ' }, [program()]));
  assert.equal(check({ name: 'base' }, [program()], 'base'), undefined);
  const [edited] = planSaveProgram([program()], 'base', { ...fields, days: [3, 1] }, '2027-01-01');
  assert.deepEqual([edited.value.days, edited.value.startedAt, edited.date],
    [[1, 3], '2026-12-28T06:00:00.000Z', SATURDAY]);
});

test('programs and their workouts survive a backup, and bad ones are rejected', () => {
  const parse = (entries) => parseBackup(JSON.stringify(buildBackup({ entries, settings: [] })));
  const good = [program('on'), program('off', {}, null), workout(MONDAY, 13, 'on')];
  assert.deepEqual(parse(good).entries, good);
  const older = [plans[0], workout(MONDAY, null)];
  assert.deepEqual(parse(older).entries, older);
  const extra = { ...good[0], value: { ...good[0].value, note: 1 } };
  assert.deepEqual(parse([extra]).entries, [good[0]]);
  assert.equal(PROGRAM.multiple, true);
  const bad = [
    ...[
      { name: '' }, { name: 'x'.repeat(61) }, { planIds: [] }, { planIds: Array(15).fill('A') }, { planIds: [''] },
      { planIds: 'A' }, { days: [] }, { days: [1, 1] }, { days: undefined }, { weeks: 0 }, { weeks: 53 },
      { weeks: '8' }, { startedAt: 'today' },
    ].map((change) => ({ ...good[0], value: { ...good[0].value, ...change } })),
    ...[null, {}, { id: '', turn: 0 }, { id: 'on', turn: -1 }, { id: 'on', turn: 14 }, { id: 'on', turn: '1' }]
      .map((turn) => ({ ...good[2], value: { ...good[2].value, program: turn } })),
  ];
  for (const entry of bad) assert.deepEqual(parse([entry]), { error: DAMAGED }, JSON.stringify(entry.value));
});
