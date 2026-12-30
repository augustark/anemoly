// Money as one ledger: accounts, entries and investments worked out from the saved records.
import { amountOf, sumMoney } from './trackers.js';
import {
  BALANCE, BALANCE_TRACKERS, EVERYDAY, HOLDING, INVESTED, TRANSFER,
  balancesOf, balanceOn, effectsOf, signOf, amountRecord, balanceId,
} from './balances.js';
import { isPayment, paidAmount } from './due.js';
import { categoryName } from './categories.js';

export const ACCOUNT_GROUPS = { everyday: 'Everyday', savings: 'Savings', debt: 'Debt', investments: 'Investments' };

const live = (records, trackerId) => records.filter((record) => record.trackerId === trackerId && !record.deleted);
const toCent = (amount) => sumMoney([amount]);

// The everyday account is always there; the others once they hold something.
export const accountsOf = (records) => [EVERYDAY, ...BALANCE_TRACKERS].flatMap((tracker) =>
  balancesOf(records, tracker)
    .filter((balance) => tracker === EVERYDAY || balance.record || balance.amounts.length)
    .map((balance) => ({ ...balance, type: tracker.id, goal: balance.record?.value.goal })));

export const balanceAt = (records, account, date) => balanceOn(account, account.type, records.flatMap(effectsOf), date);

const entryOf = (categories) => (record) => {
  const { id, trackerId, date, value } = record;
  const common = { id, record, date, before: value?.before, account: value?.account };
  if (trackerId === 'spending') {
    return [{ ...common, type: 'Spending', amount: value.amount, category: value.category, name: value.name ?? categoryName(categories, value.category) }];
  }
  if (trackerId === 'income') {
    return [{ ...common, type: 'Income', amount: amountOf(value), category: value.kind ?? 'Income', name: value.name ?? value.kind ?? 'Income' }];
  }
  if (trackerId === 'bills' && isPayment(value)) {
    return [{ ...common, type: 'Spending', date: value.doneOn, amount: paidAmount(value) ?? 0, name: value.name, bill: id }];
  }
  if (trackerId === TRANSFER.id) {
    return [{ ...common, type: 'Transfer', amount: value.amount, account: value.from, to: value.to, name: value.name, trade: value.holding }];
  }
  return [];
};

// Newest first; within a day, the one saved last comes first.
export const entriesOf = (records, categories, today) => records
  .filter((record) => !record.deleted)
  .flatMap(entryOf(categories))
  .filter(({ date }) => date <= today)
  .sort((a, b) => b.date.localeCompare(a.date) || (b.record.editedAt ?? '').localeCompare(a.record.editedAt ?? ''));

export const effectOn = (key, { record }) =>
  sumMoney(effectsOf(record).filter(({ account }) => account === key).map(({ amount }) => amount));

// Selling takes out what the sold units cost on average, so the gain on the rest stays the same.
export function holdingsOf(records) {
  const trades = live(records, TRANSFER.id).filter(({ value }) => value.holding)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.editedAt ?? '').localeCompare(b.editedAt ?? ''));
  return live(records, HOLDING.id).map((record) => {
    const { name, price, pricedOn } = record.value;
    let { units, paid } = record.value;
    for (const { value } of trades) {
      if (value.holding !== record.id) continue;
      if (value.units > 0) paid += value.amount;
      else paid += units ? (paid / units) * value.units : 0;
      units += value.units;
    }
    const value = toCent(units * price);
    return { id: record.id, record, name, price, pricedOn, units: Number(units.toFixed(4)), paid: toCent(paid), value, gain: toCent(value - paid) };
  });
}

export function worthOn(records, date) {
  const effects = records.flatMap(effectsOf);
  const balances = accountsOf(records).map((account) => balanceOn(account, account.type, effects, date));
  // ponytail: investments are counted at today's price on every date, because past prices aren't kept.
  const invested = holdingsOf(records).map(({ value }) => value);
  const have = sumMoney([...balances.filter((balance) => balance > 0), ...invested]);
  const owe = sumMoney(balances.filter((balance) => balance < 0).map((balance) => -balance));
  return { have, owe, net: toCent(have - owe) };
}

// Typing a balance corrects the account without adding a History line.
export function correctionRecord(records, account, wanted, month) {
  const moved = sumMoney(records.flatMap(effectsOf).filter((effect) => effect.account === account.key).map(({ amount }) => amount));
  const typed = toCent(signOf(account.type) * (wanted - moved)) || 0;
  if (account.first && account.type !== EVERYDAY.id) {
    return { id: `${month}/${account.type}`, trackerId: account.type, date: month, value: typed };
  }
  return amountRecord(account.key, month, typed);
}

export const accountRecord = ({ key, type, name, goal, date }) => ({
  id: balanceId(key), trackerId: BALANCE.id, date, value: { type, name, ...(goal && { goal }) },
});

export { INVESTED };
