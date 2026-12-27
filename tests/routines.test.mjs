import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROUTINE, ROUTINE_DAY, STEP_LIMIT, STEP_TEXT_LIMIT, addStep, describeStep, planRoutine, planRemoveRoutine, planTapText, textsDone,
  routineList, routinesOn, routineDays, routineDayId, runAddress, runHash, planStepAnswer, answerOn,
} from '../app/routines.js';
import { buildBackup, parseBackup, DAMAGED, TOO_NEW } from '../app/backup.js';
import { PASSAGES, passageOn } from '../app/passages.js';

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

test('question steps are trimmed, limited, repeatable and hidden while Journal is off', () => {
  const ask = (id, question) => ({ id, question });
  assert.equal(addStep([], ask('1', '  ')).error, 'Write the question first.');
  assert.ok(addStep([], ask('1', 'x'.repeat(101))).error);
  assert.deepEqual(addStep([ask('1', 'Why?')], ask('2', ' Why? ')).steps.at(-1), ask('2', 'Why?'));
  assert.equal(describeStep(ask('1', 'Why?'), [], new Map([['journal', { on: true }]])).hidden, undefined);
  assert.equal(describeStep(ask('1', 'Why?'), [], new Map([['journal', { on: false }]])).hidden, 'Journal is off');
});

test('an answer is one Journal entry per day, which alone ticks its step', () => {
  const routines = [routine('a', 'Morning', [{ id: '1', question: 'Why?' }, text('2', 'Curtains')])];
  let journal = [{ id: 'plain', trackerId: 'journal', date: TODAY, value: 'Words', editedAt: AT }];
  const answer = (fields) => planStepAnswer(journal, routines,
    { routineId: 'a', stepId: '1', date: TODAY, text: ' Because ', ...fields }, TODAY, 'new');
  assert.equal(answerOn(journal, '1', TODAY), undefined);
  for (const bad of [{ date: '2026-12-27' }, { stepId: '2' }, { stepId: 'x' }, { text: ' ' }, { text: 'x'.repeat(501) }]) {
    assert.ok(answer(bad).error, JSON.stringify(bad));
  }
  journal = apply(journal, answer({}));
  assert.deepEqual(answerOn(journal, '1', TODAY).value, { text: 'Because', question: 'Why?', step: '1' });
  assert.equal(answerOn(journal, '1', '2026-12-25'), undefined);
  routines[0].value.steps[0].question = 'How?';
  const [edit] = answer({ text: 'So' }).writes;
  assert.equal(edit.id, 'new');
  assert.deepEqual(edit.value, { text: 'So', question: 'Why?', step: '1' });
  journal = apply(journal, { writes: [{ ...edit, value: null, deleted: true }] });
  assert.equal(answerOn(journal, '1', TODAY), undefined);
});

test('a question step and its answer survive a backup, and damaged answers are refused', () => {
  const restored = (entries, format) =>
    parseBackup(JSON.stringify({ ...buildBackup({ entries, settings: [] }), ...(format && { format }) }));
  const value = { text: 'Because\nso', question: 'Why?', step: '1' };
  const answer = (change) => ({ id: 'j', trackerId: 'journal', date: TODAY, value: { ...value, ...change }, editedAt: AT });
  const entries = [routine('a', 'M', [{ id: '1', question: 'Why?' }, { id: '2', question: 'Why?' }]), answer()];
  assert.deepEqual(restored(entries).entries, entries);
  assert.deepEqual(restored([answer({ extra: 1 })]).entries, [answer()]);
  const bad = [{ text: ' x' }, { text: '' }, { text: 'x'.repeat(501) }, { question: undefined }, { question: 'x'.repeat(101) },
    { step: 'a b' }, { step: undefined }];
  for (const change of bad) assert.deepEqual(restored([answer(change)]), { error: DAMAGED }, JSON.stringify(change));
  assert.deepEqual(restored([routine('a', 'M', [{ id: '1', question: ' x' }])]), { error: DAMAGED });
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

test('a reading step is added once, and its tick names the passage of that date', () => {
  const step = { id: '1', reading: 'stoic' };
  assert.equal(addStep([], step).error, undefined);
  assert.equal(addStep([step], { ...step, id: '2' }).error, 'That reading is already in this routine.');
  assert.equal(addStep([], { id: '1', reading: '' }).error, 'Choose a reading.');
  assert.equal(describeStep(step, [], new Map()).name, 'Stoic passage');
  let records = [routine('a', 'Morning', [step])];
  const tap = (date) => {
    records = apply(records, planTapText(records, 'a', '1', date, TODAY));
  };
  tap('2026-12-27');
  assert.equal(records.length, 1);
  tap('2026-12-20');
  assert.deepEqual(textsDone(records, 'a', '2026-12-20'), [{ id: '1', text: passageOn('2026-12-20').source }]);
  tap('2026-12-20');
  assert.deepEqual(textsDone(records, 'a', '2026-12-20'), []);
});

test('each day has one passage, and every source fits a saved tick', () => {
  assert.equal(passageOn(TODAY), passageOn(TODAY));
  assert.notEqual(passageOn(TODAY), passageOn('2026-12-27'));
  assert.ok(passageOn('1969-12-31').source);
  for (const { source } of PASSAGES) assert.ok(source.length <= STEP_TEXT_LIMIT, source);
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
  const steps = [text('1', 'Curtains'), { id: '2', habit: 'unknown' }, { id: '3', tracker: 'food' }, { id: '4', reading: 'stoic' }];
  const entries = [routine('a', 'Morning', steps, [0, 6]), routine('b', 'Empty'), day([text('gone', 'Old words'), text('4', passageOn(TODAY).source)])];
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
  assert.deepEqual(restored([routine('a', 'A', [{ id: '1', reading: 'later-reading' }])]), { error: TOO_NEW });
  const readTwice = [{ id: '1', reading: 'stoic' }, { id: '2', reading: 'stoic' }];
  assert.deepEqual(restored([routine('a', 'A', readTwice)]), { error: DAMAGED });
});

test('a cue is trimmed, kept, cleared and limited', () => {
  let records = [routine('a', 'Morning')];
  const change = (fields) => {
    records = apply(records, save(records, { id: 'a', name: 'Morning', ...fields }));
    return routineList(records)[0];
  };
  assert.equal(change({ cue: ' After washing dishes ' }).cue, 'After washing dishes');
  assert.equal(change({}).cue, 'After washing dishes');
  assert.equal(Object.hasOwn(change({ cue: ' ' }), 'cue'), false);
  assert.ok(save(records, { id: 'a', name: 'Morning', cue: 'x'.repeat(61) }).error);
});

test('the Minimum is kept, does not allow a habit twice, and leaves past days unchanged', () => {
  const step = { id: '1', habit: 'h', minimum: true };
  assert.ok(addStep([step], { id: '2', habit: 'h' }).error);
  assert.ok(addStep([{ id: '2', habit: 'h' }], step).error);
  let records = [routine('a', 'Morning', [text('2', 'Curtains')])];
  records = apply(records, planTapText(records, 'a', '2', TODAY, TODAY));
  const past = routineDays(records, TODAY);
  records = apply(records, save(records, { id: 'a', name: 'Morning', cue: 'After tea', steps: [{ ...text('2', 'Curtains'), minimum: true }] }));
  records = apply(records, save(records, { id: 'a', name: 'Morning' }));
  assert.equal(routineList(records)[0].steps[0].minimum, true);
  assert.deepEqual(routineDays(records, TODAY), past);
});

test('cue and Minimum survive a backup, and damaged ones are refused', () => {
  const restored = (entry) => parseBackup(JSON.stringify(buildBackup({ entries: [entry], settings: [] })));
  const withCue = (cue, steps) => {
    const entry = routine('a', 'M', steps);
    return { ...entry, value: { ...entry.value, cue } };
  };
  const entry = withCue('After tea', [{ ...text('1', 'x'), minimum: true }, { id: '2', habit: 'h', minimum: true }]);
  assert.deepEqual(restored(entry).entries, [entry]);
  const bad = [withCue(' After tea'), withCue(''), withCue('x'.repeat(61)), routine('a', 'M', [{ ...text('1', 'x'), minimum: false }])];
  for (const damaged of bad) assert.deepEqual(restored(damaged), { error: DAMAGED }, JSON.stringify(damaged));
});
