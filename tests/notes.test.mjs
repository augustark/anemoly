import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NOTE_TEXT_LIMIT, notesOfKind, planAddNote, planWrite, planSetKind, planRemoveNote,
  openTodos, doneTodos, dailyTodos, planTapDone, planTapMark, shortened, wishes, pickOne, notesAbout, aboutText,
} from '../app/notes.js';
import { buildBackup, parseBackup } from '../app/backup.js';
import { allNotes, notesFrom } from '../app/allnotes.js';
import { loggedDatesOf } from '../app/compare.js';

process.env.TZ = 'Europe/London';

const TODAY = '2026-12-29';
const planEditNote = (records, id, changes) => planWrite(records, id, changes, TODAY);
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
  const search = (query, on) => ids(notesFrom(allNotes(records, { habits: [], today: TODAY, isShown: () => on }), '', query));
  assert.deepEqual(search('BREAD', true), ['inbox', 'todo', 'note', 'j']);
  assert.deepEqual(search('bread', false), ['inbox', 'todo', 'note']);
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

test('to-dos sort by priority then date, and an edit can clear a priority', () => {
  const records = [
    todo('low', { priority: 'low', due: '2026-12-01' }), todo('normal', { due: '2026-12-02' }), todo('high', { priority: 'high' }),
  ];
  assert.deepEqual(ids(openTodos(records)), ['high', 'normal', 'low']);
  assert.deepEqual(ids(dailyTodos([...records, todo('marked', { markedFor: TODAY })], TODAY).rows), ['marked', 'normal', 'low']);
  assert.equal('priority' in planEditNote(records, 'high', { text: 'x', due: '', priority: '' }).writes[0].value, false);
  assert.deepEqual(planEditNote([todo('a', { markedFor: TODAY })], 'a', { text: 'a', due: '', priority: 'high' }).writes[0].value,
    { kind: 'todo', text: 'a', createdAt: AT, markedFor: TODAY, priority: 'high' });
});

test('a wish keeps a price and whether it is needed, and refuses a bad price', () => {
  const add = (fields) => planAddNote({ text: 'Lamp', kind: 'wish', ...fields }, TODAY, 'w', AT);
  assert.deepEqual(add({ need: true, price: '1200.50' }).writes[0].value, { kind: 'wish', text: 'Lamp', createdAt: AT, need: true, price: 1200.5 });
  assert.deepEqual(add({ need: false, price: '' }).writes[0].value, { kind: 'wish', text: 'Lamp', createdAt: AT });
  for (const price of ['x', '0', '-1', '1.234']) assert.match(add({ price }).error, /^Price: /);
  const [plain] = planSetKind([{ ...add({ price: '5' }).writes[0], editedAt: AT }], 'w', 'note').writes;
  assert.deepEqual(plain.value, { kind: 'note', text: 'Lamp', createdAt: AT });
});

test('a pick is never the same twice in a row, unless it is the only one', () => {
  const list = wishes([item('a', { kind: 'wish' }), item('b', { kind: 'wish' }), item('c', {})]);
  assert.deepEqual(ids(list), ['a', 'b']);
  for (const random of [() => 0, () => 0.999]) assert.equal(pickOne(list, 'a', random).id, 'b');
  assert.equal(pickOne(list.slice(0, 1), 'a').id, 'a');
});

test('a backup brings back priorities and wishes, and refuses them on the wrong kind', () => {
  const restored = (value) => parseBackup(JSON.stringify(buildBackup({ entries: [item('a', value)], settings: [] })));
  for (const value of [{ kind: 'todo', priority: 'high' }, { kind: 'wish', need: true, price: 9.5 }, { kind: 'wish' }]) {
    assert.deepEqual(restored(value).entries, [item('a', value)]);
  }
  for (const value of [{ priority: 'high' }, { kind: 'todo', priority: 'toString' }, { kind: 'todo', price: 5 }, { kind: 'wish', price: 0 }, { kind: 'wish', need: false }]) {
    assert.ok(restored(value).error);
  }
});

test('what a note is about survives an edit and a change of kind, and shows on each of those pages', () => {
  const [added] = planAddNote({ text: 'Later nights, low mood', kind: 'note', about: ['sleep', 'mood'] }, TODAY, 'n', AT).writes;
  assert.deepEqual(added.value, { kind: 'note', text: 'Later nights, low mood', createdAt: AT, about: ['sleep', 'mood'] });
  const record = { ...added, editedAt: AT };
  assert.deepEqual(planEditNote([record], 'n', { text: 'x' }).writes[0].value.about, ['sleep', 'mood']);
  assert.deepEqual(planSetKind([record], 'n', 'todo').writes[0].value.about, ['sleep', 'mood']);
  assert.equal('about' in planAddNote({ text: 'x' }, TODAY, 'n', AT).writes[0].value, false);

  const habitNote = item('h', { kind: 'note', about: ['habit:read'] });
  const records = [record, habitNote, item('plain', {})];
  assert.deepEqual(ids(notesAbout(records, ['mood', 'stress'])), ['n']);
  assert.deepEqual(ids(notesAbout(records, ['custom-habit'])), ['h']);
  assert.deepEqual(ids(notesAbout(records, ['habit:read'])), ['h']);
  assert.deepEqual(ids(notesAbout(records, ['habit:other'])), []);
  assert.equal(aboutText(['sleep', 'habit:read', 'habit:gone'], [{ id: 'read', name: 'Read' }]), 'Sleep, Read, Removed habit');
  const all = allNotes(records, { habits: [], today: TODAY, isShown: () => true });
  assert.deepEqual(ids(notesFrom(all, 'mood', '')), ['n']);
  assert.deepEqual(ids(notesFrom(all, 'note', '')).length, 3);
});

test('a backup brings back what a note is about, and refuses a wrong list', () => {
  const restored = (about) => parseBackup(JSON.stringify(buildBackup({ entries: [item('a', { about })], settings: [] })));
  assert.deepEqual(restored(['sleep', 'habit:read']).entries[0].value.about, ['sleep', 'habit:read']);
  for (const about of [[], ['sleep', 'sleep'], 'sleep', [1], ['unknown']]) assert.ok(restored(about).error);
});

test('a note of only a title is saved', () => {
  const { error, writes: [saved] } = planWrite([], 'n', { title: 'Groceries', blocks: [] }, '2026-12-30', { kind: 'note' });
  assert.equal(error, undefined);
  assert.deepEqual([saved.value.title, saved.value.text], ['Groceries', 'Groceries']);
});
