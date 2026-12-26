import test from 'node:test';
import assert from 'node:assert/strict';
import { planDayDetails, planDayReading, minuteSums, dayDetailsId, isDetailOf } from '../app/daydetails.js';
import { planTapHabit, planRemoveHabit, habitDoneId } from '../app/habits.js';
import { TRACKERS } from '../app/trackers.js';
import { readingsOf } from '../app/facts.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

process.env.TZ = 'Europe/London';

const TODAY = '2026-12-26';
const AT = '2026-12-26T12:00:00.000Z';
const MEDITATION = TRACKERS.find(({ id }) => id === 'meditation');
const record = (trackerId, date, value, id = `${date}/${trackerId}`) => ({ id, trackerId, date, value, editedAt: AT });
const details = (of, value, date = TODAY) => record('day-details', date, { of, ...value }, dayDetailsId(date, of));
const habit = (id) => record('habit', TODAY, { name: id }, id);
const day = (id, date = TODAY) => record('habit-done', date, { habit: id }, habitDoneId(date, id));
const apply = (records, writes) =>
  [...records.filter(({ id }) => !writes.some((write) => write.id === id)), ...writes.map((write) => ({ editedAt: AT, ...write }))];

test('details need their reading, hold at least one field and are deleted when emptied', () => {
  const save = (records, of, patch) => planDayDetails(records, TODAY, of, patch).writes;
  assert.deepEqual(save([], 'meditation', { note: 'x' }), []);
  assert.deepEqual(save([day('h', '2026-12-25')], 'h', { note: 'x' }), []);
  let records = apply([record('meditation', TODAY, true)], []);
  records = apply(records, save(records, 'meditation', { minutes: 20 }));
  records = apply(records, save(records, 'meditation', { note: ' calm ' }));
  assert.deepEqual(records.at(-1).value, { of: 'meditation', minutes: 20, note: 'calm' });
  records = apply(records, save(records, 'meditation', { minutes: null }));
  assert.deepEqual(records.at(-1).value, { of: 'meditation', note: 'calm' });
  assert.equal(save(records, 'meditation', { note: ' ' })[0].deleted, true);
  assert.deepEqual(save([day('h')], 'h', { note: 'x' })[0].value, { of: 'h', note: 'x' });
  assert.equal(save([record('custom-habit', TODAY, true)], 'custom-habit', { note: 'x' }).length, 1);
});

test('clearing a reading takes its details with it, and a new tap starts empty', () => {
  const records = [record('meditation', TODAY, true), details('meditation', { note: 'x' })];
  const cleared = planDayReading(MEDITATION, TODAY, null, records);
  assert.deepEqual(cleared.map(({ deleted }) => deleted), [true, true]);
  assert.deepEqual(planDayReading(MEDITATION, TODAY, true, apply(records, cleared)).map(({ value }) => value), [true]);
  assert.equal(planDayReading(MEDITATION, TODAY, true, records)[1].deleted, true);
});

test('habit taps and removal take the details of that habit only', () => {
  const records = [
    habit('h'), habit('o'), day('h'), day('h', '2026-12-20'), day('o'),
    details('h', { note: 'today' }), details('h', { note: 'before' }, '2026-12-20'), details('o', { note: 'other' }),
  ];
  const gone = ({ writes }) => writes.filter(({ trackerId }) => trackerId === 'day-details').map(({ value, id }) => [id, value]);
  assert.deepEqual(gone(planTapHabit(records, new Map(), 'h', TODAY, TODAY)), [[dayDetailsId(TODAY, 'h'), null]]);
  assert.equal(gone(planRemoveHabit(records, new Map(), 'h', TODAY)).length, 2);
  const first = [record('custom-habit', TODAY, true), details('custom-habit', { note: 'x' })];
  const settings = new Map([['custom-habit', { on: true }]]);
  assert.equal(gone(planTapHabit(first, settings, 'custom-habit', TODAY, TODAY)).length, 1);
  assert.equal(gone(planRemoveHabit(first, settings, 'custom-habit', TODAY)).length, 1);
});

test('the daily controls take only their own details', () => {
  const habits = TRACKERS.find(({ id }) => id === 'custom-habit');
  assert.equal(isDetailOf(details('meditation', {}), MEDITATION), true);
  assert.equal(isDetailOf(details('h', {}), MEDITATION), false);
  assert.equal(isDetailOf(details('h', {}), habits), true);
  assert.equal(isDetailOf(details('custom-habit', {}), habits), true);
  assert.equal(isDetailOf(details('helping', {}), habits), false);
});

test('minutes are summed by month, only with their reading', () => {
  const dates = ['2026-12-01', '2026-12-02', '2026-11-30'];
  const records = [
    ...dates.map((date) => record('meditation', date, true)),
    ...dates.map((date, index) => details('meditation', { minutes: 10 + index }, date)),
    details('meditation', { minutes: 99 }, '2026-12-03'),
  ];
  const readings = readingsOf(records, 'meditation', TODAY);
  assert.deepEqual(minuteSums(records, 'meditation', readings, TODAY), { thisMonth: 21, lastMonth: 12 });
  assert.equal(minuteSums([details('meditation', { note: 'x' })], 'meditation', readings, TODAY), null);
});

test('details survive a backup, damaged ones are refused, and older backups restore', () => {
  const restored = (...entries) => parseBackup(JSON.stringify(buildBackup({ entries, settings: [] })));
  const good = [
    details('meditation', { minutes: 1440, note: 'x' }), details('spiritual', { minutes: 1 }),
    details('medication', { note: 'x' }), details('custom-habit', { note: 'x' }), details('a1-b2', { note: 'x'.repeat(500) }),
    { ...details('helping', {}), value: null, deleted: true },
  ];
  assert.deepEqual(restored(...good).entries, good);
  const older = [record('meditation', TODAY, true)];
  assert.deepEqual(restored(...older).entries, older);
  const bad = [
    details('meditation', {}), details('meditation', { minutes: 0 }), details('meditation', { minutes: 1441 }),
    details('meditation', { minutes: 1.5 }), details('meditation', { note: ' x' }), details('meditation', { note: '' }),
    details('meditation', { note: 'x'.repeat(501) }), details('medication', { minutes: 5 }), details('h', { minutes: 5 }),
    details('training', { note: 'x' }), details('fasting', { note: 'x' }), details('a b', { note: 'x' }),
    { ...details('meditation', { note: 'x' }), id: dayDetailsId('2026-12-25', 'meditation') },
    { ...details('meditation', { note: 'x' }), id: dayDetailsId(TODAY, 'spiritual') },
  ];
  for (const entry of bad) assert.deepEqual(restored(entry), { error: DAMAGED }, JSON.stringify(entry));
});
