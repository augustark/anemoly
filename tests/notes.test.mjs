import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NOTE_TEXT_LIMIT, notesOfKind, searchEverything, planAddNote, planEditNote, planSetKind, planRemoveNote,
  openTodos, doneTodos, dailyTodos, planTapDone, planTapMark, shortened,
} from '../app/notes.js';
import { loggedDatesOf } from '../app/compare.js';

process.env.TZ = 'Europe/London';

const TODAY = '2026-12-29';
const AT = `${TODAY}T10:00:00.000Z`;
const item = (id, value, date = TODAY) =>
  ({ id, trackerId: 'note', date, value: { kind: 'inbox', text: id, createdAt: AT, ...value }, editedAt: AT });
const ids = (entries) => entries.map(({ id }) => id);

test('a capture is trimmed, keeps its line breaks and has limits', () => {
  assert.deepEqual(planAddNote({ text: ' one\ntwo ' }, TODAY, 'n', AT).writes,
    [{ id: 'n', trackerId: 'note', date: TODAY, value: { kind: 'inbox', text: 'one\ntwo', createdAt: AT } }]);
  for (const text of [' \n ', 'x'.repeat(NOTE_TEXT_LIMIT + 1)]) {
    assert.ok(planAddNote({ text }, TODAY, 'n').error);
    assert.ok(planEditNote([item('a')], 'a', { text }).error);
  }
  assert.equal(planEditNote([item('a')], 'a', { text: ' b ' }).writes[0].value.text, 'b');
});

test('sorting keeps id, date and createdAt, and a removed entry stays removed', () => {
  const records = [item('a', {}, '2026-12-01')];
  const [sorted] = planSetKind(records, 'a', 'note').writes;
  assert.deepEqual(sorted, { id: 'a', trackerId: 'note', date: '2026-12-01', value: { kind: 'note', text: 'a', createdAt: AT } });
  assert.deepEqual(planSetKind([sorted], 'a', 'note').writes, []);
  const [gone] = planRemoveNote(records, 'a').writes;
  assert.equal(gone.deleted, true);
  assert.deepEqual(planSetKind([gone], 'a', 'note').writes, []);
});

test('one search covers notes and the Journal, unless Journal is off', () => {
  const records = [
    item('inbox', { text: 'Bread' }),
    item('todo', { kind: 'todo', text: 'buy bread' }, '2026-12-28'),
    item('note', { kind: 'note', text: 'Bréad recipe' }, '2026-12-27'),
    { id: 'j', trackerId: 'journal', date: '2026-12-26', value: { text: 'Warm', question: 'Bread?', step: 's' }, editedAt: AT },
  ];
  assert.deepEqual(ids(searchEverything(records, 'BREAD', true)), ['inbox', 'todo', 'note', 'j']);
  assert.deepEqual(ids(searchEverything(records, 'bread', false)), ['inbox', 'todo', 'note']);
  assert.deepEqual(ids(notesOfKind(records, 'inbox')), ['inbox']);
});

const todo = (id, value, date) => item(id, { kind: 'todo', ...value }, date);
const apply = (records, { writes }) => records.map((record) => {
  const write = writes.find(({ id }) => id === record.id);
  return write ? { ...write, editedAt: AT } : record;
});

test('a to-do takes an optional date, and turning it into a note drops its fields', () => {
  assert.equal(planAddNote({ text: 'x', kind: 'todo', due: '2027-01-02' }, TODAY, 'n', AT).writes[0].value.due, '2027-01-02');
  assert.ok(planAddNote({ text: 'x', kind: 'todo', due: '12027-01-02' }, TODAY, 'n').error);
  const records = [todo('a', { due: '2027-01-02', doneOn: TODAY, markedFor: TODAY })];
  assert.equal('due' in planEditNote(records, 'a', { text: 'a', due: '' }).writes[0].value, false);
  assert.deepEqual(planSetKind(records, 'a', 'note').writes[0].value, { kind: 'note', text: 'a', createdAt: AT });
});

test('three marks a day, a mark ends with the day, and done can be undone', () => {
  let records = ['a', 'b', 'c', 'd'].map((id) => todo(id, {}));
  for (const id of ['a', 'b', 'c']) records = apply(records, planTapMark(records, id, true, TODAY));
  assert.equal(planTapMark(records, 'd', true, TODAY).error, 'Up to three to-dos can be marked for today.');
  assert.deepEqual(planTapMark(records, 'a', true, TODAY).writes, []);
  assert.equal(planTapMark(records, 'd', true, '2026-12-30').writes[0].value.markedFor, '2026-12-30');
  assert.deepEqual(dailyTodos(records, '2026-12-30').rows, []);

  records = apply(records, planTapDone(records, 'a', true, TODAY));
  assert.deepEqual(planTapDone(records, 'a', true, TODAY).writes, []);
  assert.deepEqual(ids(doneTodos(records)), ['a']);
  assert.deepEqual(ids(openTodos(records)), ['b', 'c', 'd']);
  assert.ok(ids(dailyTodos(records, TODAY).rows).includes('a'));
  records = apply(records, planTapMark(records, 'd', true, TODAY));
  assert.equal('markedFor' in planTapDone(records, 'a', false, TODAY).writes[0].value, false);
});

test('the daily list puts marked first then by date, and folds more than three earlier ones', () => {
  const records = [
    todo('today', { due: TODAY }),
    todo('old', { due: '2026-12-01' }),
    todo('marked', { markedFor: TODAY }),
    todo('later', { due: '2026-12-30' }),
    todo('undated', {}),
    todo('done-before', { due: TODAY, doneOn: '2026-12-28' }),
  ];
  assert.deepEqual(ids(openTodos(records)), ['old', 'today', 'later', 'marked', 'undated']);
  assert.deepEqual(ids(dailyTodos(records, TODAY).rows), ['marked', 'old', 'today']);
  const many = [...records, ...['e', 'f', 'g'].map((id) => todo(id, { due: '2026-12-02' }))];
  assert.deepEqual([ids(dailyTodos(many, TODAY).rows), dailyTodos(many, TODAY).earlier], [['marked', 'today'], 4]);
});

test('long text is shortened, and notes do not make a day logged', () => {
  assert.equal(shortened('a\nb'), 'a b');
  assert.equal(shortened('x'.repeat(100)).length, 80);
  assert.equal(loggedDatesOf([todo('a', { due: TODAY, doneOn: TODAY })]).size, 0);
});
