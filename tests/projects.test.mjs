import test from 'node:test';
import assert from 'node:assert/strict';
import { projectItems } from '../app/projects.js';
import { PROJECT, planProject, projectList, visibleRecords } from '../app/interests.js';
import { planAddNote, planWrite, planSetKind } from '../app/notes.js';
import { entriesAbout, entryText, eventsNear, planJournalEntry } from '../app/journal.js';
import { buildBackup, parseBackup } from '../app/backup.js';

const TODAY = '2026-12-27';
const planEditNote = (records, id, changes) => planWrite(records, id, changes, TODAY);
const AT = `${TODAY}T10:00:00.000Z`;
const record = (id, trackerId, date, value) => ({ id, trackerId, date, value, editedAt: AT });
const item = (id, value) => record(id, 'note', TODAY, { kind: 'todo', text: id, createdAt: AT, ...value });
const event = (id, date, value) => record(id, 'event', date, { name: id, ...value });
const entry = (id, date, value) => record(id, 'journal', date, value);
const ids = (entries) => entries.map(({ id }) => id);
const restored = (...entries) => parseBackup(JSON.stringify(buildBackup({ entries, settings: [] })));

test('a project for anything has no tracker, and stays out of Hobbies and Learning', () => {
  const [added] = planProject([], { name: ' Move house ', tracker: '' }, TODAY, 'p').writes;
  assert.deepEqual(added.value, { name: 'Move house' });
  assert.ok(planProject([], { name: 'x', tracker: 'mood' }, TODAY, 'p').error);
  assert.deepEqual(ids(projectList([added])), ['p']);
  assert.deepEqual(visibleRecords([added], ['hobbies', 'learning']), []);
  assert.deepEqual(restored({ ...added, editedAt: AT }).entries, [{ ...added, editedAt: AT }]);
  assert.ok(restored(record('p', PROJECT.id, TODAY, { name: 'x', tracker: 'mood' })).error);
});

test('to-dos and notes belong to a project, through edits and changes of kind', () => {
  const added = planAddNote({ text: 'Pack', kind: 'todo', project: 'p' }, TODAY, 'a', AT).writes[0];
  assert.equal(added.value.project, 'p');
  assert.equal(planSetKind([added], 'a', 'note').writes[0].value.project, 'p');
  assert.equal(planEditNote([added], 'a', { text: 'Pack', project: 'q' }).writes[0].value.project, 'q');
  assert.equal('project' in planEditNote([added], 'a', { text: 'Pack', project: '' }).writes[0].value, false);
  const items = projectItems([
    item('open', { project: 'p' }), item('done', { project: 'p', doneOn: TODAY }), item('note', { project: 'p', kind: 'note' }),
    item('other', { project: 'q' }), item('none'), { ...item('gone'), value: null, deleted: true },
  ], 'p');
  assert.deepEqual([ids(items.open), ids(items.done), ids(items.notes)], [['open'], ['done'], ['note']]);
  assert.deepEqual(restored(item('a', { project: 'p' })).entries, [item('a', { project: 'p' })]);
  assert.ok(restored(item('a', { kind: 'wish', project: 'p' })).error);
});

test('an entry can be about an event from its day or the week before', () => {
  const events = [
    event('today', TODAY), event('week', '2026-12-21'), event('older', '2026-12-20'), event('coming', '2026-12-28'),
    event('trip', '2026-12-10', { endDate: '2026-12-22' }), event('class', '2026-12-04', { repeat: 'week' }),
  ];
  assert.deepEqual(eventsNear(events, TODAY).map(({ id, start }) => [id, start]),
    [['today', TODAY], ['class', '2026-12-25'], ['week', '2026-12-21'], ['trip', '2026-12-10']]);
  assert.deepEqual(eventsNear(events, ''), []);
});

test('an entry about a repeating event shows only on the date it was written after', () => {
  const weekly = event('class', '2026-12-04', { repeat: 'week' });
  const once = event('dinner', '2026-12-04');
  const about = (id) => [entry('a', '2026-12-18', { text: 'x', event: id }), entry('b', '2026-12-26', { text: 'y', event: id }), entry('c', TODAY, 'z')];
  assert.deepEqual(ids(entriesAbout(about('class'), weekly, '2026-12-18')), ['a']);
  assert.deepEqual(ids(entriesAbout(about('class'), weekly, '2026-12-25')), ['b']);
  assert.deepEqual(ids(entriesAbout(about('dinner'), once, '2026-12-04')), ['a', 'b']);
});

test('an event link is kept beside a routine answer, cleared by choice, and restored', () => {
  const answer = entry('a', TODAY, { text: 'x', question: 'How?', step: 's1' });
  const edited = planJournalEntry([answer], { id: 'a', date: TODAY, text: 'y', event: 'e' }, TODAY).writes[0].value;
  assert.deepEqual(edited, { text: 'y', question: 'How?', step: 's1', event: 'e' });
  const plain = planJournalEntry([], { date: TODAY, text: ' z ', event: 'e' }, TODAY, 'n').writes[0].value;
  assert.deepEqual(plain, { text: 'z', event: 'e' });
  assert.equal(entryText(plain), 'z');
  assert.equal(planJournalEntry([entry('n', TODAY, plain)], { id: 'n', date: TODAY, text: 'z', event: '' }, TODAY).writes[0].value, 'z');
  for (const value of [plain, edited, 'z']) assert.deepEqual(restored(entry('a', TODAY, value)).entries, [entry('a', TODAY, value)]);
  for (const value of [{ text: 'z' }, { text: 'z', event: 1 }, { text: 'z', question: 'How?', event: 'e' }]) {
    assert.ok(restored(entry('a', TODAY, value)).error);
  }
});
