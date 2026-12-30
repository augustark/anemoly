import test from 'node:test';
import assert from 'node:assert/strict';
import {
  movements, total, moneyOut, usualMoney, sameDayComparison, categoryTotals, spendingByWeekday,
} from '../app/money.js';
import { shiftDay } from '../app/trackers.js';

const TODAY = '2026-12-26';

const spend = (date, amount, category = 'Food') => ({ trackerId: 'spending', date, value: { amount, category } });
const bill = (date, doneOn, amount) => ({ trackerId: 'bills', date, value: { name: 'Rent', doneOn, amount } });
const moves = (records, today = TODAY) => movements(records, today);

test('money out counts a paid bill on the day paid, and a missing amount as nothing', () => {
  const found = moves([
    spend('2026-12-01', 10),
    bill('2026-11-30', '2026-12-02', 500),
    bill('2026-12-03', '2026-12-03'),
    bill('2026-12-20', undefined, 70),
    { trackerId: 'income', date: '2026-12-04', value: 900 },
  ]);
  assert.deepEqual(moneyOut(found).map(({ date }) => date), ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.equal(total(moneyOut(found)), 510);
});

test('future and deleted records are ignored', () => {
  assert.deepEqual(moves([
    spend('2026-12-27', 5),
    bill('2026-12-01', '2026-12-27', 5),
    { ...spend('2026-12-01', 5), deleted: true },
  ]), []);
});

test('the same day last month is clamped to a shorter month', () => {
  const { thisMonth, lastMonth } = sameDayComparison(
    moves([spend('2027-02-28', 20), spend('2027-03-01', 5), spend('2027-03-31', 1)], '2027-03-31'), '2027-03-31');
  assert.deepEqual(thisMonth, { to: '2027-03-31', total: 6 });
  assert.deepEqual(lastMonth, { to: '2027-02-28', total: 20 });
  assert.equal(sameDayComparison(moves([spend('2026-11-27', 4)]), TODAY).lastMonth.total, null);
});

test('usual money needs three full months, and leaves out this one', () => {
  const two = [spend('2026-10-05', 10.01), spend('2026-11-05', 10.02), spend('2026-12-05', 999)];
  assert.equal(usualMoney([], moves(two), TODAY), null);
  assert.equal(usualMoney([], moves([...two, spend('2026-05-05', 1)]), TODAY), null);
  const { out, kept } = usualMoney([], moves([...two, bill('2026-09-01', '2026-09-01', 1)]), TODAY);
  assert.deepEqual(out, { low: 5.51, high: 10.02 });
  assert.equal(kept, null);
});

test('usual by today leaves out what came later in each month, and a category not bought counts as nothing', () => {
  const income = (date) => ({ trackerId: 'income', date, value: 100 });
  const records = ['2026-09', '2026-10', '2026-11'].flatMap((month, index) =>
    [spend(`${month}-26`, 10 * (index + 1)), spend(`${month}-27`, 500), income(`${month}-01`)]);
  const { outByNow, out, kept, categories } = usualMoney(['Food', 'Home'], moves([...records, spend('2026-09-02', 5, 'Fun')]), TODAY);
  assert.deepEqual(outByNow, { low: 17.5, high: 25 });
  assert.deepEqual(out, { low: 517.5, high: 525 });
  assert.deepEqual(kept, { low: -425, high: -417.5 });
  assert.deepEqual(categories, [{ category: 'Food', low: 15, high: 25 }, { category: 'Fun', low: 0, high: 2.5 }]);
});

test('a category found only in the records is listed after the usual ones', () => {
  assert.deepEqual(categoryTotals(['Food'], moves([spend('2026-12-01', 0.1, 'Pets'), spend('2026-12-02', 0.2, 'Pets')])),
    [{ category: 'Food', total: 0 }, { category: 'Pets', total: 0.3 }]);
});

test('weekday averages are whole cents over days with spending', () => {
  const records = [35, 28, 21].map((back, index) => spend(shiftDay(TODAY, -back), [1, 1, 2][index]));
  assert.deepEqual(spendingByWeekday(moves(records), TODAY), [{ day: 5, average: 1.33 }]);
});

test('a paid bill counts what was paid, and a skipped one is not a payment', () => {
  const paid = bill('2026-12-01', '2026-12-01', 50);
  const skipped = bill('2026-12-02', '2026-12-02', 50);
  const found = moves([{ ...paid, value: { ...paid.value, paid: 52.3 } }, { ...skipped, value: { ...skipped.value, skipped: true } }]);
  assert.deepEqual(found.map(({ date, amount }) => [date, amount]), [['2026-12-01', 52.3]]);
});
