import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROUTINE, ROUTINE_DAY, STEP_LIMIT, addStep, describeStep, planRoutine, planRemoveRoutine, planTapText, textsDone,
  routineList, routinesOn, routineDays, routineDayId, runAddress, runHash,
} from '../app/routines.js';
import { buildBackup, parseBackup, DAMAGED, TOO_NEW } from '../app/backup.js';

process.env.TZ = 'Europe/London';

// A Saturday.
const TODAY = '2026-12-26';
const AT = '2026-12-26T12:00:00.000Z';

const text = (id, words) => ({ id, text: words });
const routine = (id, name, steps = [], days = []) =>
  ({ id, trackerId: ROUTINE.id, date: TODAY, value: { name, days, steps }, editedAt: AT });
const apply = (records, { writes }) =>
  [...records.filter(({ id }) => !writes.some((write) => write.id === id)), ...writes.map((write) => ({ editedAt: AT, ...write }))];
const save = (records, fields) => planRoutine(records, fields, TODAY, 'new');

test('names are trimmed, limited and unique ignoring case; days sorted and unique', () => {
  const records = [routine('a', 'Morning')];
  assert.ok(save(records, { name: ' ' }).error);
  assert.ok(save(records, { name: 'x'.repeat(41) }).error);
  assert.ok(save(records, { name: ' morning ' }).error);
  assert.equal(save(records, { id: 'a', name: 'MORNING' }).error, undefined);
  assert.deepEqual(save(records, { name: ' Work ', days: [4, 0, 4] }).writes[0].value, { name: 'Work', days: [0, 4], steps: [] });
  assert.deepEqual(save(records, { id: 'gone', name: 'x' }).writes, []);
});

test('steps are checked, and saved in the order given', () => {
  const steps = [text('1', 'Curtains'), { id: '2', habit: 'h' }, { id: '3', tracker: 'mood' }];
  assert.ok(addStep(steps, { id: '4', habit: 'h' }).error);
  assert.ok(addStep(steps, { id: '4', tracker: 'mood' }).error);
  assert.ok(addStep(steps, { id: '4', habit: '' }).error);
  assert.ok(addStep(steps, text('4', '  ')).error);
  assert.ok(addStep(steps, text('4', 'x'.repeat(101))).error);
  assert.equal(addStep(steps, text('4', ' Curtains ')).steps.at(-1).text, 'Curtains');
  assert.ok(addStep(Array.from({ length: STEP_LIMIT }, (_, index) => text(String(index), 'x')), text('z', 'x')).error);
  const moved = save([routine('a', 'M', steps)], { id: 'a', name: 'M', steps: [steps[2], steps[0]] });
  assert.deepEqual(moved.writes[0].value.steps, [steps[2], steps[0]]);
});

test('steps are left out of a run when off, put away or removed', () => {
  const habits = [{ id: 'h', name: 'Read' }, { id: 'p', name: 'Walk', away: true }];
  const hidden = (step) => describeStep(step, habits, new Map([['water', { on: true }]])).hidden;
  assert.equal(hidden({ habit: 'h' }), undefined);
  assert.equal(hidden({ habit: 'p' }), 'Put away');
  assert.equal(hidden({ habit: 'x' }), 'Removed habit');
  assert.equal(hidden({ tracker: 'water' }), undefined);
  assert.equal(hidden({ tracker: 'food' }), 'Off');
  assert.equal(hidden({ text: 'Curtains' }), undefined);
});

test('text taps keep every step, their words, and delete an emptied day', () => {
  let records = [routine('a', 'Morning', [text('1', 'Curtains'), text('2', 'Water plants')])];
  const tap = (step, date = TODAY) => {
    records = apply(records, planTapText(records, 'a', step, date, TODAY));
  };
  tap('1');
  tap('2');
  tap('1', '2026-12-27');
  assert.deepEqual(textsDone(records, 'a', TODAY).map(({ text: words }) => words), ['Curtains', 'Water plants']);
  assert.equal(records.filter(({ trackerId }) => trackerId === ROUTINE_DAY.id).length, 1);
  records = apply(records, save(records, { id: 'a', name: 'Early', steps: [text('2', 'Other words')] }));
  assert.deepEqual(routineDays(records, TODAY).get(TODAY), [{ name: 'Early', texts: ['Curtains', 'Water plants'] }]);
  records = apply(records, planRemoveRoutine(records, 'a'));
  assert.deepEqual(routineList(records), []);
  assert.equal(routineDays(records, TODAY).get(TODAY)[0].name, 'Removed routine');
  records = [routine('a', 'Morning', [text('1', 'Curtains')])];
  tap('1');
  tap('1');
  assert.equal(records.find(({ id }) => id === routineDayId(TODAY, 'a')).deleted, true);
});

test('a routine is scheduled on its weekdays', () => {
  const routines = routineList([routine('a', 'Weekend', [], [5, 6]), routine('b', 'Work', [], [0]), routine('c', 'Any')]);
  assert.deepEqual(routinesOn(routines, TODAY).map(({ id }) => id), ['a']);
});

test('running addresses refuse future and invalid days', () => {
  assert.deepEqual(runAddress('a', TODAY), { id: 'a', date: TODAY });
  assert.deepEqual(runAddress('a@2026-12-20', TODAY), { id: 'a', date: '2026-12-20' });
  for (const item of ['a@2026-12-27', 'a@2026-02-30', 'a@soon', 'a@', 'a@2026-12-20@x']) {
    assert.equal(runAddress(item, TODAY).invalid, true, item);
  }
  assert.equal(runHash('a', TODAY, TODAY), '#/tracker/habits/routine/a');
  assert.equal(runHash('a', '2026-12-20', TODAY), '#/tracker/habits/routine/a@2026-12-20');
});

test('routines survive a backup, damaged ones are refused, and older backups restore', () => {
  const restored = (entries) => parseBackup(JSON.stringify(buildBackup({ entries, settings: [] })));
  const day = (done, extra = {}) => ({
    id: routineDayId(TODAY, 'a'), trackerId: ROUTINE_DAY.id, date: TODAY, value: { routine: 'a', done }, editedAt: AT, ...extra,
  });
  const steps = [text('1', 'Curtains'), { id: '2', habit: 'unknown' }, { id: '3', tracker: 'food' }];
  const entries = [routine('a', 'Morning', steps, [0, 6]), routine('b', 'Empty'), day([text('gone', 'Old words')])];
  assert.deepEqual(restored(entries).entries, entries);
  const older = [{ id: `${TODAY}/mood`, trackerId: 'mood', date: TODAY, value: 'Good', editedAt: AT }];
  assert.deepEqual(restored(older).entries, older);
  const bad = [
    routine('a', ' A'), routine('a', 'x'.repeat(41)), routine('a b', 'A'), routine('a', 'A', [], [1, 0]),
    routine('a', 'A', [], [7]), routine('a', 'A', [{ id: '1' }]), routine('a', 'A', [{ id: '1', text: 'x', habit: 'h' }]),
    routine('a', 'A', [text('1', ' x')]), routine('a', 'A', [text('1', 'x'.repeat(101))]),
    routine('a', 'A', [text('1', 'x'), text('1', 'y')]), routine('a', 'A', [{ id: '1', habit: 'h' }, { id: '2', habit: 'h' }]),
    routine('a', 'A', [{ id: '1', tracker: 'spending' }]), routine('a', 'A', [{ id: '1', tracker: 'custom-habit' }]),
    routine('a', 'A', Array.from({ length: 31 }, (_, index) => text(String(index), 'x'))),
    day([]), day([text('1', 'x'), text('1', 'x')]), day([text('1', 'x')], { id: 'x' }),
  ];
  for (const entry of bad) assert.deepEqual(restored([entry]), { error: DAMAGED }, JSON.stringify(entry));
  assert.deepEqual(restored([routine('a', 'A', [{ id: '1', tracker: 'later-tracker' }])]), { error: TOO_NEW });
});
