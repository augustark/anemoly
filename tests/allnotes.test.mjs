import test from 'node:test';
import assert from 'node:assert/strict';
import { allNotes, notesFrom, sourcesIn } from '../app/allnotes.js';

const TODAY = '2026-12-29';
const record = (id, trackerId, date, value) => ({ id, trackerId, date, value, editedAt: `${date}T10:00:00.000Z` });
const shown = (records, options) => allNotes(records,
  { habits: [{ id: 'read', name: 'Read' }], today: TODAY, isShown: () => true, ...options });

const records = [
  record('n', 'note', '2026-12-29', { kind: 'inbox', text: 'Idea', createdAt: '2026-12-29T10:00:00.000Z' }),
  record('2026-12-28/mood', 'mood', '2026-12-28', 'Good'),
  record('2026-12-28/mood-details', 'mood-details', '2026-12-28', { reasons: ['Work'], note: 'Calm day' }),
  record('2026-12-27/meditation', 'meditation', '2026-12-27', true),
  record('2026-12-27-day-details-meditation', 'day-details', '2026-12-27', { of: 'meditation', note: 'By the window' }),
  record('2026-12-26-habit-done-read', 'habit-done', '2026-12-26', { habit: 'read' }),
  record('2026-12-26-day-details-read', 'day-details', '2026-12-26', { of: 'read', note: 'Chapter 2' }),
  record('p', 'project', '2026-12-01', { name: 'Shelf', tracker: 'hobbies' }),
  record('s', 'session', '2026-12-25', { tracker: 'hobbies', project: 'p', note: 'Sanded it' }),
  record('c', 'checkups', '2026-12-10', { name: 'Dentist', doneOn: '2026-12-24', note: 'All fine' }),
  record('d', 'decision', '2026-11-01', {
    decision: 'Cook at home', regret: 'x', revisit: '2027-01-01', answers: [{ on: '2026-12-23', choice: 'keep', note: 'Worth it' }, { on: '2026-12-24', choice: 'keep' }],
  }),
];

test('notes from every place are listed newest first, named after where they live', () => {
  assert.deepEqual(shown(records).map(({ source, date, value }) => [source, date, value.question, value.text]), [
    ['note', '2026-12-29', undefined, 'Idea'],
    ['mood', '2026-12-28', 'Mood: Good, Work', 'Calm day'],
    ['meditation', '2026-12-27', 'Meditation', 'By the window'],
    ['custom-habit', '2026-12-26', 'Read', 'Chapter 2'],
    ['hobbies', '2026-12-25', 'Hobbies and creative work, Shelf', 'Sanded it'],
    ['checkups', '2026-12-24', 'Checkups: Dentist', 'All fine'],
    ['decision', '2026-12-23', 'Cook at home, kept', 'Worth it'],
  ]);
});

test('a note whose reading is gone, a removed one and a tracker that is off are left out', () => {
  const orphans = records.filter(({ trackerId }) => ['mood-details', 'day-details'].includes(trackerId));
  assert.deepEqual(shown(orphans), []);
  assert.deepEqual(shown([{ ...records[0], value: null, deleted: true }]), []);
  assert.deepEqual(shown(records, { isShown: () => false }).map(({ source }) => source), ['note', 'decision']);
});

test('the filter takes one source, search also finds titles, and only used sources are offered', () => {
  const entries = shown(records);
  assert.deepEqual(notesFrom(entries, 'mood', '').map(({ source }) => source), ['mood']);
  assert.deepEqual(notesFrom(entries, '', 'dentist').map(({ source }) => source), ['checkups']);
  assert.deepEqual(notesFrom(entries, 'mood', 'dentist'), []);
  assert.deepEqual(sourcesIn(entries.slice(0, 2)).map(([source]) => source), ['note', 'mood']);
});
