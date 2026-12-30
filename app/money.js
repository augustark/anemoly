import { amountOf, sumMoney } from './trackers.js';
import { addMonths, monthStart, isPayment, paidAmount } from './due.js';
import { dailyTotals } from './charts.js';
import { usualRange } from './daily.js';
import { usualByWeekday } from './facts.js';

export const USUAL_MONTHS = 6;
export const USUAL_MONTHS_MINIMUM = 3;
export const MONTHS_LISTED = 6;

// One record of money moving. A paid bill belongs to the day it was paid, and may have no amount.
export function movements(records, today) {
  return records.flatMap(({ trackerId, date, value, deleted }) => {
    if (deleted) return [];
    if (trackerId === 'spending') return [{ kind: trackerId, date, amount: value.amount, label: value.category }];
    if (trackerId === 'income') return [{ kind: trackerId, date, amount: amountOf(value), label: 'Income' }];
    if (trackerId === 'bills' && isPayment(value)) return [{ kind: trackerId, date: value.doneOn, amount: paidAmount(value), label: value.name }];
    return [];
  }).filter(({ date }) => date <= today).sort((a, b) => a.date.localeCompare(b.date));
}

export const total = (moves) => sumMoney(moves.map(({ amount }) => amount ?? 0));

export const inMonth = (moves, month) => moves.filter(({ date }) => monthStart(date) === month);

export const moneyOut = (moves) => moves.filter(({ kind }) => kind !== 'income');

const spendingOnly = (moves) => moves.filter(({ kind }) => kind === 'spending');

const toCent = (amount) => sumMoney([amount]);

function fullMonths(moves, today) {
  const thisMonth = monthStart(today);
  return Array.from({ length: USUAL_MONTHS }, (_, index) => inMonth(moves, addMonths(thisMonth, -index - 1)))
    .filter((month) => month.length);
}

export function sameDayComparison(moves, today) {
  const until = (to) => {
    const from = monthStart(to);
    const found = moneyOut(moves).filter(({ date }) => date >= from && date <= to);
    return { to, total: found.length ? total(found) : null };
  };
  // addMonths clamps to the shorter month, so 31 March is compared with the whole of February.
  return { thisMonth: until(today), lastMonth: until(addMonths(today, -1)) };
}

const categoriesIn = (listed, moves) => [...new Set([...listed, ...spendingOnly(moves).map(({ label }) => label)])];

const categoryTotal = (moves, category) => total(spendingOnly(moves).filter(({ label }) => label === category));

export const categoryTotals = (listed, moves) =>
  categoriesIn(listed, moves).map((category) => ({ category, total: categoryTotal(moves, category) }));

const kept = (moves) => sumMoney([total(moves.filter(({ kind }) => kind === 'income')), -total(moneyOut(moves))]);

// The usual range of the full months: whole months, and for `ByNow` and the categories only up to today's day of the month.
export function usualMoney(listed, moves, today) {
  const months = fullMonths(moves, today).filter((month) => moneyOut(month).length);
  if (months.length < USUAL_MONTHS_MINIMUM) return null;
  const range = (values) => {
    const { low, high } = usualRange(values, USUAL_MONTHS_MINIMUM);
    return { low: toCent(low), high: toCent(high) };
  };
  const byNow = months.map((month) => month.filter(({ date }) => date.slice(8) <= today.slice(8)));
  const hasIncome = months.some((month) => moneyOut(month).length < month.length);
  return {
    out: range(months.map((month) => total(moneyOut(month)))),
    outByNow: range(byNow.map((month) => total(moneyOut(month)))),
    kept: hasIncome ? range(months.map(kept)) : null,
    categories: categoriesIn(listed, months.flat())
      .map((category) => ({ category, ...range(byNow.map((month) => categoryTotal(month, category))) }))
      .filter(({ high }) => high > 0),
  };
}

export function spendingByWeekday(moves, today) {
  const days = dailyTotals(spendingOnly(moves).map(({ date, amount }) => ({ date, value: amount })));
  return usualByWeekday(new Map(days.map(({ date, value }) => [date, value])), today)
    ?.map(({ day, average }) => ({ day, average: toCent(average) })) ?? null;
}

export function recentMonths(moves, today) {
  const thisMonth = monthStart(today);
  return Array.from({ length: MONTHS_LISTED }, (_, index) => addMonths(thisMonth, -index))
    .map((month) => ({ month, moves: inMonth(moves, month) }))
    .filter((row) => row.moves.length);
}
