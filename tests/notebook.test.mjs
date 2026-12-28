import test from 'node:test';
import assert from 'node:assert/strict';
import {
  byNotebook, joinedText, linkable, linksOf, matchNotebook, noteHash, noteIdIn, notebookNames, planLink, planOrganize,
  planRenameNotebook, thoughtsIn,
} from '../app/notebook.js';
import { looseThoughts, planAddNote, planWrite, planRemoveNote, planSetKind } from '../app/notes.js';
import { allNotes } from '../app/allnotes.js';
import { buildBackup, parseBackup } from '../app/backup.js';

const TODAY = '2026-12-27';
const planEditNote = (records, id, changes) => planWrite(records, id, changes, TODAY);
const AT = `${TODAY}T10:00:00.000Z`;
const item = (id, value) => ({ id, trackerId: 'note', date: TODAY, value: { kind: 'note', text: id, createdAt: AT, ...value }, editedAt: AT });
const ids = (entries) => entries.map(({ id }) => id);
const apply = (records, { writes }) => {
  const changed = new Map(writes.map((write) => [write.id, { ...write, editedAt: AT }]));
  return [...records.map((record) => changed.get(record.id) ?? record), ...[...changed.values()].filter(({ id }) => !records.some((record) => record.id === id))];
};

test('notes are grouped by notebook, and a typed name finds the one there is', () => {
  const records = [item('a', { notebook: 'Work' }), item('b'), item('c', { notebook: 'Home' }), item('t', { kind: 'todo' })];
  assert.deepEqual(byNotebook(records).map(({ name, notes }) => [name, ids(notes)]), [['Home', ['c']], ['Work', ['a']], ['', ['b']]]);
  assert.equal(matchNotebook(['Work'], ' work '), 'Work');
  assert.equal(matchNotebook(['Work'], ' Garden '), 'Garden');
  assert.equal(planAddNote({ text: 'x', kind: 'note', notebook: ' Home ' }, TODAY, 'n', AT).writes[0].value.notebook, 'Home');
  assert.ok(planAddNote({ text: 'x', kind: 'note', notebook: 'x'.repeat(41) }, TODAY, 'n').error);
  assert.equal('notebook' in planEditNote(records, 'a', { text: 'a', notebook: '' }).writes[0].value, false);
  assert.equal('notebook' in planSetKind(records, 'a', 'todo').writes[0].value, false);
});

test('renaming a notebook changes only its notes, and cannot take another name', () => {
  const records = [item('a', { notebook: 'Work' }), item('b', { notebook: 'Work', links: ['a'] }), item('c', { notebook: 'Home' })];
  const renamed = planRenameNotebook(records, 'Work', ' Job ');
  assert.deepEqual(ids(renamed.writes), ['a', 'b']);
  assert.deepEqual(renamed.writes[1].value.links, ['a']);
  assert.deepEqual(notebookNames(apply(records, renamed)), ['Home', 'Job']);
  assert.equal(planRenameNotebook(records, 'Work', 'home').error, 'There is already a notebook called Home.');
  assert.deepEqual(notebookNames(apply(records, planRenameNotebook(records, 'Work', 'WORK'))), ['Home', 'WORK']);
  assert.ok(planRenameNotebook(records, 'Work', ' ').error);
});

test('a link shows on both notes, survives an edit, and hides when its note is removed', () => {
  let records = [item('a'), item('b'), item('t', { kind: 'todo' })];
  assert.deepEqual(ids(linkable(records, 'a')), ['b']);
  records = apply(records, planLink(records, 'a', 'b', true));
  assert.deepEqual(planLink(records, 'a', 'b', true).writes, []);
  for (const target of ['a', 't', 'gone']) assert.ok(planLink(records, 'a', target, true).error);
  records = apply(records, planEditNote(records, 'a', { text: 'changed', notebook: '' }));
  assert.deepEqual([ids(linksOf(records, 'a').to), ids(linksOf(records, 'b').from), ids(linkable(records, 'a'))], [['b'], ['a'], []]);
  assert.equal('links' in planLink(records, 'a', 'b', false).writes[0].value, false);
  records = apply(records, planRemoveNote(records, 'b'));
  assert.deepEqual(linksOf(records, 'a').to, []);
});

test('thoughts become one note in the chosen order, and come back when it is removed', () => {
  let records = [item('a', { kind: 'inbox' }), item('b', { kind: 'inbox' }), item('c', { kind: 'inbox' })];
  const joined = joinedText([records[2], records[0]]);
  assert.equal(joined, 'c\n\na');
  records = apply(records, planOrganize(records, ['c', 'a'], { text: joined, notebook: 'Ideas' }, TODAY, 'made', AT));
  assert.deepEqual(records.find(({ id }) => id === 'made').value, { kind: 'note', text: 'c\n\na', createdAt: AT, notebook: 'Ideas' });
  assert.deepEqual([ids(looseThoughts(records)), ids(thoughtsIn(records, 'made'))], [['b'], ['a', 'c']]);
  assert.deepEqual(ids(allNotes(records, { habits: [], today: TODAY, isShown: () => true })), ['b', 'made']);
  assert.ok(planOrganize(records, ['a'], { text: 'x' }, TODAY, 'again', AT).error);
  assert.ok(planOrganize(records, [], { text: 'x' }, TODAY, 'again', AT).error);
  assert.ok(planOrganize(records, ['b'], { text: ' ' }, TODAY, 'again', AT).error);
  records = apply(records, planRemoveNote(records, 'made'));
  assert.deepEqual(ids(looseThoughts(records)), ['a', 'b', 'c']);
});

test('a note address holds its id, and a broken one is refused', () => {
  assert.equal(noteIdIn(noteHash('a/b c')), 'a/b c');
  for (const hash of ['#/notes', '#/notes/note/', '#/notes/note/%']) assert.equal(noteIdIn(hash), undefined);
});

test('a backup brings back notebooks, links and used thoughts, and refuses them on the wrong kind', () => {
  const restored = (value) => parseBackup(JSON.stringify(buildBackup({ entries: [item('a', value)], settings: [] })));
  for (const value of [{ notebook: 'Work', links: ['b', 'c'] }, { kind: 'inbox', partOf: 'b' }, { text: 'x'.repeat(10_000) }]) {
    assert.deepEqual(restored(value).entries, [item('a', value)]);
  }
  for (const value of [{ kind: 'todo', notebook: 'Work' }, { notebook: ' Work' }, { links: [] }, { links: ['b', 'b'] }, { partOf: 'b' }, { kind: 'inbox', partOf: 1 }]) {
    assert.ok(restored(value).error);
  }
});
