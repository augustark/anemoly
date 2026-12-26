import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BALANCE_TRACKERS, amountRecord, balanceId, balancesOf, totalIn, totalComparison, withTotals, planBalance, planRemoval,
} from '../app/balances.js';
import { chartFor } from '../app/charts.js';
import { latestReading } from '../app/conditions.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

const [DEBT] = BALANCE_TRACKERS;
const TODAY = '2026-12-26';
const AT = '2026-12-26T10:00:00.000Z';

const monthly = (month, value) => ({ id: `${month}/debt`, trackerId: 'debt', date: month, value, editedAt: AT });
const named = (key, name, date = TODAY, type = 'debt') =>
  ({ id: balanceId(key), trackerId: 'balance', date, value: { type, name }, editedAt: AT });
const amount = (key, month, value) => ({ ...amountRecord(key, month, value), editedAt: AT });
const names = (records) => balancesOf(records, DEBT).map(({ name }) => name);
const total = (records, month = '2026-12-01') => totalIn(balancesOf(records, DEBT), month);
const comparison = (records) => totalComparison(balancesOf(records, DEBT), '2026-12-01');

test('a single balance reads exactly as it did before', () => {
  const records = [monthly('2026-10-01', 900.1), monthly('2026-12-01', 0)];
  assert.deepEqual(withTotals(records), records);
  assert.deepEqual(withTotals([...records, named('debt', 'Card')]), records);
});

test('totals carry each balance over, to the cent, and feed the chart and latest reading', () => {
  const records = [
    monthly('2026-10-01', 0.1), named('car', 'Car loan'), amount('car', '2026-11-01', 0.2), amount('car', '2026-12-01', 0),
  ];
  assert.deepEqual(withTotals(records).map(({ date, value }) => [date, value]),
    [['2026-10-01', 0.1], ['2026-11-01', 0.3], ['2026-12-01', 0.1]]);
  assert.equal(chartFor(DEBT, withTotals(records), [], TODAY).points.length, 3);
  assert.equal(latestReading(DEBT, withTotals(records), TODAY).previous.text, '0.30');
});

test('a removed balance and its amounts are ignored, as are orphaned amounts', () => {
  const car = named('car', 'Car loan');
  const amounts = [amount('car', '2026-12-01', 50), amount('gone', '2026-12-01', 7)];
  const removed = planRemoval(car, amounts);
  assert.deepEqual(removed.map(({ id, deleted }) => [id, deleted]), [[car.id, true], ['2026-12-01-amount-car', true]]);
  assert.equal(total([monthly('2026-12-01', 1), car, ...amounts]), 51);
  assert.equal(total([monthly('2026-12-01', 1), ...removed, amounts[1]]), 1);
});

test('an unused first balance is listed only while it is the only one', () => {
  assert.deepEqual(names([]), ['Debt']);
  assert.deepEqual(names([named('car', 'Car loan')]), ['Car loan']);
  assert.deepEqual(names([named('b', 'B'), named('a', 'A'), named('z', 'Z', '2026-12-01'), monthly('2026-12-01', 1)]),
    ['Debt', 'Z', 'A', 'B']);
});

test('the total comparison needs both months and the same balances', () => {
  const car = [named('car', 'Car loan'), amount('car', '2026-12-01', 40)];
  const own = [monthly('2026-11-01', 100), monthly('2026-12-01', 90)];
  assert.equal(comparison(own), '10 lower than last month');
  assert.equal(comparison([...own, ...car]), '');
  assert.equal(comparison([...own, ...car, amount('car', '2026-11-01', 30)]), 'Same as last month');
  assert.equal(comparison([...car, amount('car', '2026-10-01', 30)]), '');
});

test('names are trimmed and unique within a type', () => {
  const plan = (records, change) => planBalance(records, DEBT, change, TODAY, 'new');
  const car = [named('car', 'Car loan'), named('s', 'Holiday', TODAY, 'savings')];
  assert.equal(plan(car, { name: ' car LOAN ' }).error, 'There is already a balance called Car loan.');
  assert.equal(plan([monthly('2026-12-01', 1)], { name: 'debt' }).error, 'There is already a balance called Debt.');
  assert.equal(plan(car, { name: ' ' }).error, 'Enter a name.');
  assert.equal(plan(car, { name: 'x'.repeat(41) }).error, 'Use at most 40 characters.');
  assert.equal(plan(car, { name: 'Holiday' }).error, undefined);
  assert.equal(plan([], { name: 'Debt' }).error, undefined);
  assert.deepEqual(plan(car, { key: 'car', name: 'Car loan' }).writes, []);
  assert.deepEqual(plan(car, { name: ' Card ', amount: 0 }).writes.map(({ id, value }) => [id, value]),
    [['balance-new', { type: 'debt', name: 'Card' }], ['2026-12-01-amount-new', { balance: 'new', amount: 0 }]]);
});

const restored = (...entries) => parseBackup(JSON.stringify(buildBackup({ entries, settings: [] })));

test('balances survive a backup, and a backup without them still reads', () => {
  const entries = [monthly('2026-12-01', 5), named('debt', 'Card'), named('car', 'Car/loan'), amount('car', '2026-12-01', 0)];
  assert.deepEqual(restored(...entries).entries, entries);
  assert.deepEqual(restored(entries[0]).entries, [entries[0]]);
});

test('damaged balance records are refused', () => {
  const good = amount('car', '2026-12-01', 1);
  const bad = [
    named('car', ' '), named('car', 'x'.repeat(41)), named('car', 'A', TODAY, 'income'), named('', 'A'),
    named('a/b', 'A'), named('savings', 'A'), { ...named('car', 'A'), id: 'car' }, { ...named('car', 'A'), value: null },
    amount('car', '2026-12-02', 1), amount('car', '2026-12-01', -1), amount('car', '2026-12-01', 1.005),
    amount('debt', '2026-12-01', 1), { ...good, id: '2026-11-01-amount-car' }, { ...good, value: { amount: 1 } },
  ];
  for (const entry of bad) assert.deepEqual(restored(entry), { error: DAMAGED }, JSON.stringify(entry));
});
