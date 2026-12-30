import test from 'node:test';
import assert from 'node:assert/strict';
import { dueValue, planDone, planUndo, planCorrection, lastDone, costId } from '../app/due.js';
import { TRACKERS } from '../app/trackers.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

const tracker = (id) => TRACKERS.find((candidate) => candidate.id === id);
const AT = '2026-12-26T10:00:00.000Z';
const TODAY = '2026-12-26';
const CHECKUPS = tracker('checkups');
const record = (trackerId, date, value, id = 'r') => ({ id, trackerId, date, value, editedAt: AT });
const open = (extra) => record('checkups', TODAY, { name: 'Dentist', repeat: '6 months', repeatDay: 26, note: 'bring card', ...extra });
const spent = (amount, category = 'Health') =>
  ({ id: costId('r'), trackerId: 'spending', date: TODAY, value: { amount, category } });
const complete = (outcome) => planDone(open(), CHECKUPS, TODAY, 'n', outcome);

test('done with details keeps note and cost, adds to Spending, and the next one carries neither', () => {
  const [done, next, entry] = complete({ note: 'all fine', cost: 40, spend: true });
  assert.equal(done.value.note, 'all fine');
  assert.equal(done.value.cost, 40);
  assert.deepEqual(entry, spent(40));
  assert.equal('note' in next.value || 'cost' in next.value, false);
  assert.equal(complete({ note: '', cost: 40, spend: false }).length, 2);
  assert.equal('note' in complete({ note: '', cost: null, spend: false })[0].value, false);
  assert.equal(tracker('home-maintenance').costCategory, 'Home');
});

test('one tap done keeps the open note and spends nothing', () => {
  const writes = complete();
  assert.equal(writes.length, 2);
  assert.equal(writes[0].value.note, 'bring card');
  assert.equal('cost' in writes[0].value, false);
});

test('undo deletes the spending entry, drops the cost and keeps the note', () => {
  const [done, next, entry] = complete({ note: 'all fine', cost: 40, spend: true });
  const [reopened, , removed] = planUndo(done, next, TODAY, entry);
  assert.deepEqual(reopened.value, { ...open().value, note: 'all fine' });
  assert.equal(removed.deleted, true);
  assert.equal(planUndo(done, next, TODAY, { ...entry, value: null, deleted: true }).length, 2);
});

test('correcting, clearing, ticking and unticking', () => {
  const done = record('checkups', TODAY, { name: 'Dentist', doneOn: '2026-12-01', cost: 40 });
  const correct = (fields, entry) => planCorrection(done, CHECKUPS, fields, entry);
  const [fixed, moved] = correct({ note: 'x', cost: 45, spend: true }, spent(40, 'Fun'));
  assert.deepEqual(fixed.value, { name: 'Dentist', doneOn: '2026-12-01', note: 'x', cost: 45 });
  assert.deepEqual(moved.value, { amount: 45, category: 'Fun' });
  assert.equal(correct({ cost: null, spend: false }, spent(40))[1].deleted, true);
  assert.equal(correct({ cost: 40, spend: false }, spent(40))[1].deleted, true);
  const removedByHand = { ...spent(40, 'Fun'), value: null, deleted: true };
  assert.equal(correct({ cost: 40, spend: false }, removedByHand).length, 1);
  assert.deepEqual(correct({ cost: 40, spend: true }, removedByHand)[1], { ...spent(40), date: '2026-12-01' });
  assert.deepEqual(planCorrection(open(), CHECKUPS, { cost: 1, spend: true }), []);
});

test('the open note is edited through the form value', () => {
  assert.equal(dueValue({ name: 'a', repeat: '', note: 'n' }, TODAY).note, 'n');
  assert.equal('note' in dueValue({ name: 'a', repeat: '', note: '' }, TODAY), false);
});

test('last done groups a repeat chain as one item, newest first', () => {
  const done = (id, doneOn, nextId, name = 'Dentist') =>
    record('checkups', doneOn, { name, doneOn, ...(nextId && { nextId }) }, id);
  const records = [
    done('a', '2026-01-05', 'b'), done('b', '2026-07-05', 'c'), record('checkups', TODAY, { name: 'Dentist' }, 'c'),
    done('one', '2026-09-01', undefined, 'Eyes'), done('gone', '2026-03-01', 'removed', 'Skin'),
  ];
  const items = lastDone(records, CHECKUPS);
  assert.deepEqual(items.map(({ record: { id } }) => id), ['one', 'b', 'gone']);
  assert.deepEqual(items[1].earlier.map(({ id }) => id), ['a']);
});

const parse = (entries) => parseBackup(JSON.stringify(buildBackup({ entries, settings: [] })));

test('note, cost and the spending entry survive a backup, and old backups are unchanged', () => {
  const entries = [
    open(),
    record('home-maintenance', TODAY, { name: 'Roof', doneOn: TODAY, note: 'x'.repeat(500), cost: 9.5 }, 'h'),
    { ...spent(9.5), editedAt: AT },
    record('cleaning', TODAY, { name: 'Floors' }, 'f'),
  ];
  assert.deepEqual(parse(entries).entries, entries);
});

test('note and cost are refused where they do not belong', () => {
  const bad = [
    ['checkups', { doneOn: TODAY, cost: 0 }], ['checkups', { doneOn: TODAY, cost: '5' }],
    ['checkups', { note: '' }], ['checkups', { note: ' a' }], ['checkups', { note: 'x'.repeat(501) }],
    ['cleaning', { note: 'a' }], ['cleaning', { doneOn: TODAY, cost: 5 }], ['expirations', { note: 'a' }],
    ['bills', { doneOn: TODAY, cost: 5 }], ['bills', { cost: 5 }], ['cleaning', { cost: 5 }],
    ['checkups', { time: '25:00' }], ['checkups', { reminder: '1d', time: '09:00' }], ['cleaning', { reminder: '10m' }],
  ];
  for (const [id, extra] of bad) {
    assert.deepEqual(parse([record(id, TODAY, { name: 'x', ...extra })]), { error: DAMAGED }, `${id} ${JSON.stringify(extra)}`);
  }
});

test('each of the four trackers has one page', async () => {
  const stub = () => new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => '' : stub()), apply: stub, construct: stub, set: () => true });
  for (const name of ['document', 'ResizeObserver', 'matchMedia', 'addEventListener', 'localStorage']) globalThis[name] ??= stub();
  const { trackerPageFor } = await import('../app/trackerpage.js');
  for (const id of ['checkups', 'cleaning', 'home-maintenance', 'expirations']) {
    assert.equal(trackerPageFor(`#/tracker/${id}`)?.nav, id);
    assert.equal(trackerPageFor(`#/tracker/${id}/history`), undefined);
  }
});
