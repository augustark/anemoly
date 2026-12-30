import test from 'node:test';
import assert from 'node:assert/strict';
import { accountsOf, balanceAt, entriesOf, holdingsOf, worthOn, correctionRecord, accountRecord } from '../app/ledger.js';
import { withTotals } from '../app/balances.js';
import { buildBackup, parseBackup } from '../app/backup.js';

const AT = '2026-12-27T09:30:00.000Z';
const TODAY = '2026-12-27';
const record = (id, trackerId, date, value) => ({ id, trackerId, date, value, editedAt: AT });
const oldDebt = record('2026-11-01/debt', 'debt', '2026-11-01', 160);
const salary = record('pay', 'income', '2026-12-01', { amount: 2400, account: 'everyday', kind: 'Salary' });
const rent = record('rent', 'bills', '2026-12-01', { name: 'Rent', amount: 700, paid: 750, doneOn: '2026-12-01', account: 'everyday' });
const lunch = record('lunch', 'spending', '2026-12-02', { amount: 12.8, category: 'Food', account: 'everyday' });
const repayment = record('move', 'transfer', '2026-12-10', { amount: 40, from: 'everyday', to: 'debt', name: 'Phone payment' });
const fund = record('world', 'holding', '2026-12-01', { name: 'World fund', units: 10, paid: 900, price: 100, pricedOn: TODAY });
const bought = record('buy', 'transfer', '2026-12-20', { amount: 100, from: 'everyday', to: '@investments', name: 'Bought', holding: 'world', units: 1 });
const sold = record('sell', 'transfer', '2026-12-21', { amount: 500, from: '@investments', to: 'everyday', name: 'Sold', holding: 'world', units: -5.5 });
const records = [oldDebt, salary, rent, lunch, repayment];

const balances = (all) => accountsOf(all).map((account) => [account.key, balanceAt(all, account, TODAY)]);

test('old balances stay as they were and only entries that name an account move them', () => {
  const unassigned = record('old', 'spending', '2026-12-03', { amount: 9, category: 'Food' });
  assert.deepEqual(balances([oldDebt, unassigned]), [['everyday', 0], ['debt', -160]]);
  assert.deepEqual(balances(records), [['everyday', 1597.2], ['debt', -120]]);
});

test('entries are newest first, with paid bills as spending', () => {
  assert.deepEqual(entriesOf(records, [], TODAY).map(({ type, name, amount }) => [type, name, amount]),
    [['Transfer', 'Phone payment', 40], ['Spending', 'Food', 12.8], ['Income', 'Salary', 2400], ['Spending', 'Rent', 750]]);
});

test('selling keeps the gain per unit, and worth adds investments', () => {
  const [holding] = holdingsOf([fund, bought, sold]);
  assert.deepEqual([holding.units, holding.paid, holding.value, holding.gain], [5.5, 500, 550, 50]);
  assert.deepEqual(worthOn([...records, fund], TODAY), { have: 2597.2, owe: 120, net: 2477.2 });
});

test('a typed balance corrects the account, and the totals elsewhere agree', () => {
  const [everyday, debt] = accountsOf(records);
  for (const [account, wanted] of [[everyday, 1000], [debt, -90]]) {
    const all = [...records, { ...correctionRecord(records, account, wanted, '2026-12-01'), editedAt: AT }];
    assert.equal(balanceAt(all, accountsOf(all).find(({ key }) => key === account.key), TODAY), wanted);
  }
  assert.deepEqual(withTotals(records).filter(({ trackerId }) => trackerId === 'debt').map(({ value }) => value), [160, 120]);
});

test('the new records and fields survive a backup', () => {
  const account = accountRecord({ key: 'everyday', type: 'everyday', name: 'Bank', goal: 500, date: TODAY });
  const overdrawn = correctionRecord(records, accountsOf(records)[0], -5000, '2026-12-01');
  const entries = [...records, fund, bought, sold, { ...account, editedAt: AT }, { ...overdrawn, editedAt: AT }];
  const read = parseBackup(JSON.stringify(buildBackup({ entries, settings: [] })));
  assert.equal(read.error, undefined);
  assert.deepEqual(read.entries.map(({ value }) => value), entries.map(({ value }) => value));
});
