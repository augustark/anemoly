import test from 'node:test';
import assert from 'node:assert/strict';
import { journalEntries, searchEntries, entriesByMonth, planJournalEntry, planRemoveEntry } from '../app/journal.js';
import { buildBackup, parseBackup } from '../app/backup.js';

process.env.TZ = 'Europe/London';

const TODAY = '2026-12-26';
const entry = (id, date, value, editedAt = `${date}T10:00:00.000Z`) => ({ id, trackerId: 'journal', date, value, editedAt });
const records = [
  entry('a', '2026-11-30', 'Café by the river'),
  entry('b', '2026-12-26', 'Morning walk', '2026-12-26T08:00:00.000Z'),
  entry('c', '2026-12-26', 'Late call', '2026-12-26T20:00:00.000Z'),
  entry('d', '2026-12-01', 'Rain'),
  { ...entry('e', '2026-12-02', null), deleted: true },
];
const ids = (entries) => entries.map(({ id }) => id);

test('search ignores case and accents, and can find nothing', () => {
  const entries = journalEntries(records);
  assert.deepEqual(ids(searchEntries(entries, ' CAFE ')), ['a']);
  assert.deepEqual(ids(searchEntries(entries, 'café')), ['a']);
  assert.deepEqual(ids(searchEntries(entries, '  ')), ids(entries));
  assert.deepEqual(searchEntries(entries, '<b>'), []);
});

test('newest first under months, and an edit does not move an entry within its day', () => {
  const places = new Map();
  const months = entriesByMonth(journalEntries(records, places));
  assert.deepEqual(months.map(([month, entries]) => [month, ids(entries)]), [['2026-12-01', ['c', 'b', 'd']], ['2026-11-01', ['a']]]);
  const edited = records.map((record) => (record.id === 'b' ? { ...record, editedAt: '2026-12-26T23:00:00.000Z' } : record));
  assert.deepEqual(ids(journalEntries(edited, places)), ['c', 'b', 'd', 'a']);
});

test('an edit keeps the id and can move the day; bad entries are refused', () => {
  const plan = (fields) => planJournalEntry(records, { date: TODAY, text: 'x', ...fields }, TODAY, 'new');
  assert.deepEqual(plan({ id: 'a', date: '2026-12-20', text: ' Changed ' }).writes,
    [{ id: 'a', trackerId: 'journal', date: '2026-12-20', value: 'Changed' }]);
  assert.equal(plan({}).writes[0].id, 'new');
  assert.deepEqual(plan({ id: 'e' }).writes, []);
  for (const bad of [{ text: ' ' }, { text: 'x'.repeat(501) }, { date: '2026-12-27' }, { date: '' }, { date: '2026-02-30' }]) {
    assert.ok(plan(bad).error, JSON.stringify(bad));
  }
  assert.equal(planRemoveEntry(records, 'a').writes[0].deleted, true);
  const saved = plan({ id: 'a' }).writes.map((write) => ({ ...write, editedAt: records[0].editedAt }));
  assert.deepEqual(parseBackup(JSON.stringify(buildBackup({ entries: saved, settings: [] }))).entries, saved);
});

test('an answer is found by question and by text, and an edit keeps its question and step', () => {
  const value = { text: 'Warm bread', question: 'What am I grateful for?', step: 's' };
  const answered = [entry('q', TODAY, value)];
  for (const query of ['grateful', 'BREAD']) assert.deepEqual(ids(searchEntries(answered, query)), ['q'], query);
  const edited = planJournalEntry(answered, { id: 'q', date: '2026-12-20', text: ' Rye ' }, TODAY, 'new');
  assert.deepEqual(edited.writes, [{ id: 'q', trackerId: 'journal', date: '2026-12-20', value: { ...value, text: 'Rye' } }]);
});

test('the journal has one page', async () => {
  const stub = () => new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => '' : stub()), apply: stub, construct: stub, set: () => true });
  for (const name of ['document', 'ResizeObserver', 'matchMedia', 'addEventListener', 'localStorage']) globalThis[name] ??= stub();
  const { trackerPageFor } = await import('../app/trackerpage.js');
  assert.equal(trackerPageFor('#/tracker/journal')?.nav, 'journal');
  assert.equal(trackerPageFor('#/tracker/journal/history'), undefined);
});
