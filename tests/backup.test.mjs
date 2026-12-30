import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildBackup, backupFileName, parseBackup, shouldRestore, restoreSummary, lastBackupText, isBackupDue, NOT_A_BACKUP, DAMAGED, TOO_NEW,
} from '../app/backup.js';
import { parseNumber, TRACKERS } from '../app/trackers.js';

const AT = '2026-12-26T10:00:00.000Z';
const LATER = '2026-12-26T11:00:00.000Z';

const reading = (trackerId, value, extra = {}) =>
  ({ id: `2026-12-26/${trackerId}`, trackerId, date: '2026-12-26', value, editedAt: AT, ...extra });
const file = (entries = [], settings = [], extra = {}) =>
  JSON.stringify({ ...buildBackup({ entries, settings }), ...extra });
const rejects = (text, message) => assert.deepEqual(parseBackup(text), { error: message }, text);

test('round trip keeps every record, tombstones and timestamps included', () => {
  const entries = [
    reading('mood', 'Good'),
    reading('people', ['Family', 'Friends']),
    reading('training', true),
    reading('sleep', 7.5),
    reading('weight', null, { deleted: true }),
    reading('day-tag', 'Travel'),
    reading('spending', { amount: 12.5, category: 'Food' }, { id: 'a' }),
    reading('income', 100, { id: 'b' }),
    reading('journal', 'Quiet day', { id: 'c' }),
  ];
  const settings = [{ id: 'custom-habit', on: true, name: 'Stretch', editedAt: AT }, { id: 'mood', on: false, editedAt: AT }];
  assert.deepEqual(parseBackup(file(entries, settings)), { entries, settings });
});

test('anything the number fields accept survives a restore', () => {
  const weight = TRACKERS.find(({ id }) => id === 'weight');
  for (const text of ['0.0000001', '1000000000000000000000', '72.35']) {
    const { value } = parseNumber(text, weight);
    assert.equal(parseBackup(file([reading('weight', value)])).error, undefined, text);
  }
});

test('readings with an option that has since been renamed still restore', () => {
  const entries = [
    reading('mood', 'Ecstatic'),
    reading('people', ['Neighbours']),
    reading('spending', { amount: 5, category: 'Groceries' }, { id: 'a' }),
  ];
  assert.deepEqual(parseBackup(file(entries)).entries, entries);
});

test('unknown fields are dropped', () => {
  const [entry] = parseBackup(file([reading('mood', 'Good', { extra: 1 })])).entries;
  assert.deepEqual(entry, reading('mood', 'Good'));
});

test('new backups are format 7, and formats 1, 3, 4, 5 and 6 still restore', () => {
  const entries = [reading('mood', 'Good')];
  const settings = [{ id: 'mood', on: false, editedAt: AT }];
  assert.equal(buildBackup({ entries, settings }).format, 7);
  for (const format of [1, 3, 4, 5, 6]) assert.deepEqual(parseBackup(file(entries, settings, { format })), { entries, settings });
});

// Made-up records of every type the last format 6 release (7ec2f8c) could save, accepted unchanged by its own reader.
test('a whole format 6 backup restores unchanged', () => {
  const text = readFileSync(new URL('format6.json', import.meta.url), 'utf8');
  const { format, entries, settings } = JSON.parse(text);
  assert.equal(format, 6);
  assert.equal(new Set(entries.map(({ trackerId }) => trackerId)).size, 52);
  assert.deepEqual(parseBackup(text), { entries, settings });
});

test('files that are not ours, or newer', () => {
  rejects('not json', NOT_A_BACKUP);
  rejects('null', NOT_A_BACKUP);
  rejects('[]', NOT_A_BACKUP);
  rejects(file([], [], { app: 'other' }), NOT_A_BACKUP);
  rejects(file([], [], { format: 8 }), TOO_NEW);
  for (const format of [2, 0, '1', '3', undefined]) rejects(file([], [], { format }), DAMAGED);
  rejects(file([reading('no-such-tracker', 1)]), TOO_NEW);
  rejects(file([], [{ id: 'no-such-tracker', on: true, editedAt: AT }]), TOO_NEW);
});

const appearance = (value) => reading('appearance', value, { id: 'appearance' });

test('the appearance settings survive a round trip', () => {
  const entries = [appearance({ weekStart: 'sunday', barNames: 'holding' })];
  assert.deepEqual(parseBackup(file(entries)), { entries, settings: [] });
});

test('invalid appearance settings are refused', () => {
  const invalid = [{ weekStart: 'friday' }, { barNames: 'never' }, {}, 'sunday'];
  for (const value of invalid) rejects(file([appearance(value)]), DAMAGED);
  rejects(file([reading('appearance', { weekStart: 'sunday' })]), DAMAGED);
});

test('damaged files', () => {
  const damaged = [
    reading('mood', 'Good', { id: '2026-02-30/mood', date: '2026-02-30' }),
    reading('mood', 'Good', { id: '2026-12-25/mood' }),
    reading('mood', 'Good', { editedAt: 'yesterday' }),
    reading('mood', 3),
    reading('people', []),
    reading('people', ['Family', 'Family']),
    reading('training', 'yes'),
    reading('sleep', '7'),
    reading('sleep', 25),
    reading('water', 1.5),
    reading('weight', 0),
    reading('mood', null),
    reading('mood', 'Good', { deleted: true }),
    reading('mood', null, { deleted: 'yes' }),
    reading('spending', 5, { id: 'a' }),
    reading('spending', { amount: 1.005, category: 'Food' }, { id: 'a' }),
    reading('income', -1, { id: 'a' }),
    reading('journal', '  ', { id: 'a' }),
    reading('journal', 'x'.repeat(501), { id: 'a' }),
    reading('journal', 'x', { id: '2026-12-26/mood' }),
    reading('mood', 'Good', { id: '' }),
  ];
  for (const entry of damaged) rejects(file([entry]), DAMAGED);
  rejects(file([reading('mood', 'Good'), reading('mood', 'Low')]), DAMAGED);
  rejects(file([null]), DAMAGED);
  rejects(file([], [], { entries: {} }), DAMAGED);
  rejects(file([], [{ id: 'mood', on: 1, editedAt: AT }]), DAMAGED);
  rejects(file([], [{ id: 'custom-habit', name: 'x'.repeat(41), editedAt: AT }]), DAMAGED);
  rejects(file([], [{ id: 'mood', editedAt: AT }, { id: 'mood', editedAt: AT }]), DAMAGED);
});

test('merge writes only absent or strictly later records', () => {
  const incoming = { editedAt: AT };
  assert.equal(shouldRestore(undefined, incoming), true);
  assert.equal(shouldRestore({ editedAt: '2026-12-26T09:00:00.000Z' }, incoming), true);
  assert.equal(shouldRestore({ editedAt: AT }, incoming), false);
  assert.equal(shouldRestore({ editedAt: '2026-12-26T12:00:00+02:00' }, incoming), false);
  assert.equal(shouldRestore({ editedAt: LATER }, incoming), false);
});

test('restore summary', () => {
  const outcome = (store, incoming, local) => ({ store, incoming, local, written: shouldRestore(local, incoming) });
  const live = { editedAt: AT };
  const tombstone = { editedAt: LATER, deleted: true };
  assert.equal(restoreSummary([]), 'Nothing new to restore.');
  assert.equal(restoreSummary([outcome('entries', live, live)]), 'Nothing new to restore.');
  assert.equal(restoreSummary([outcome('entries', live), outcome('entries', tombstone)]), 'Restored 1 reading.');
  assert.equal(
    restoreSummary([outcome('entries', live), outcome('entries', live), outcome('settings', live), outcome('entries', live, { editedAt: LATER })]),
    'Restored 2 readings and 1 setting. 1 newer one on this device was kept.');
  assert.equal(restoreSummary([outcome('entries', tombstone, live)]), 'Removed 1 reading deleted more recently in the backup.');
});

test('file name uses the local day', () => {
  assert.equal(backupFileName(new Date(2026, 11, 26, 23, 59)), 'anemoly-backup-2026-12-26.json');
});

test('a backup is due after seven local days, across the new year', () => {
  const lateEvening = new Date(2026, 11, 27, 23, 59).toISOString();
  assert.equal(isBackupDue(lateEvening, '2027-01-02'), false);
  assert.equal(isBackupDue(lateEvening, '2027-01-03'), true);
  assert.equal(isBackupDue(null, '2027-01-03'), true);
  assert.equal(lastBackupText(lateEvening), 'Last backup file: 27 Dec 2026');
  assert.equal(lastBackupText(null), 'No backup file saved yet');
});

const occasion = (value, extra = {}) =>
  ({ id: 'e1', trackerId: 'event', date: '2026-12-26', value, editedAt: AT, ...extra });

test('events survive a backup, deleted ones included', () => {
  const entries = [
    occasion({ name: 'Trip', endDate: '2026-12-30', time: '00:00', repeat: 'month', until: '2026-12-26' }),
    occasion({ name: 'Call' }, { id: 'e2' }),
    occasion(null, { id: 'e3', deleted: true }),
  ];
  assert.deepEqual(parseBackup(file(entries)).entries, entries);
});

test('damaged events are refused', () => {
  const bad = [
    {}, { name: ' ' }, { name: ' A' }, { name: 'x'.repeat(81) }, { name: 'A', endDate: '2026-12-26' },
    { name: 'A', endDate: '2026-12-25' }, { name: 'A', endDate: '2027-02-30' }, { name: 'A', time: '24:00' },
    { name: 'A', time: '9:00' }, { name: 'A', time: 900 }, { name: 'A', repeat: 'day' }, { name: 'A', repeat: ['week'] },
    { name: 'A', until: '2027-01-01' }, { name: 'A', repeat: 'week', until: '2026-12-25' },
    { name: 'A', repeat: 'week', until: 'soon' }, { name: 'A', repeat: 'week', endDate: '2027-01-02' }, null,
  ];
  for (const value of bad) rejects(file([occasion(value)]), DAMAGED);
  rejects(file([occasion({ name: 'A' }, { id: 'a/b' })]), DAMAGED);
});

const noted = (value, extra = {}) =>
  ({ id: 'n1', trackerId: 'note', date: '2026-12-26', value: { kind: 'todo', text: 'A\nB', createdAt: AT, ...value }, editedAt: AT, ...extra });

test('every kind of note survives a backup with every field', () => {
  const entries = [
    noted({ kind: 'inbox' }),
    noted({ kind: 'note' }, { id: 'n2' }),
    noted({ due: '2027-01-02', doneOn: '2026-12-27', markedFor: '2026-12-27' }, { id: 'n3' }),
    noted({}, { id: 'n4', value: null, deleted: true }),
  ];
  assert.deepEqual(parseBackup(file(entries)).entries, entries);
  assert.deepEqual(parseBackup(file([noted({ extra: 1 })])).entries, [noted({})]);
});

test('a newer kind of note is refused as too new, and damaged ones as damaged', () => {
  rejects(file([noted({ kind: 'sketch' })]), TOO_NEW);
  const bad = [
    { kind: 3 }, { text: ' ' }, { text: ' A' }, { text: 'x'.repeat(10_001) }, { createdAt: 'now' }, { createdAt: undefined },
    { due: 'soon' }, { doneOn: '2026-02-30' }, { markedFor: 1 }, { kind: 'note', due: '2027-01-02' },
    { kind: 'inbox', markedFor: '2026-12-26' },
  ];
  for (const value of bad) rejects(file([noted(value)]), DAMAGED);
  rejects(file([noted({}, { id: 'a/b' })]), DAMAGED);
});

const alarm = (value, extra = {}) => reading('sleep-alarm', value, { id: 'sleep-alarm', ...extra });

test('the sleep alarm survives a round trip', () => {
  const entries = [alarm({ time: '06:40', on: true })];
  assert.deepEqual(parseBackup(file(entries)).entries, entries);
});

test('invalid sleep alarms are refused', () => {
  const invalid = [{ time: '24:00', on: true }, { time: '6:40', on: true }, { time: '06:40' }, { time: '06:40', on: 'yes' }, '06:40'];
  for (const value of invalid) rejects(file([alarm(value)]), DAMAGED);
  rejects(file([reading('sleep-alarm', { time: '06:40', on: true })]), DAMAGED);
});

test('a corrected weight keeps its first value, time and note, and a bad one is refused', () => {
  const entry = {
    id: '2026-12-01/weight', trackerId: 'weight', date: '2026-12-01', value: { amount: 70, unit: 'kg' },
    was: { amount: 72, unit: 'kg' }, time: '07:05', note: 'After a run', editedAt: '2026-12-01T07:05:00.000Z',
  };
  const read = (saved) => parseBackup(JSON.stringify(buildBackup({ entries: [saved], settings: [] })));
  assert.deepEqual(read(entry).entries, [entry]);
  for (const bad of [{ was: 'x' }, { time: '7 am' }, { note: '' }]) assert.ok(read({ ...entry, ...bad }).error);
});
