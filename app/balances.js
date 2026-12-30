import { TRACKERS, sumMoney } from './trackers.js';
import { addMonths, comparisonStatement } from './due.js';

export const BALANCE = { id: 'balance', label: 'Balance', type: 'balance', multiple: true };
export const BALANCE_AMOUNT = { id: 'balance-amount', label: 'Balance amount', type: 'balanceAmount', multiple: true };
export const BALANCE_NAME_LIMIT = 40;
export const BALANCE_TYPES = ['debt', 'savings', 'investments'];
export const BALANCE_TRACKERS = BALANCE_TYPES.map((type) => TRACKERS.find(({ id }) => id === type));
// Money accounts for spending from. It has no tracker, so all its amounts are balance amounts.
export const EVERYDAY = { id: 'everyday', label: 'Everyday account' };
export const ACCOUNT_TYPES = [EVERYDAY.id, ...BALANCE_TYPES];
export const TRANSFER = { id: 'transfer', label: 'Transfer', type: 'transfer', multiple: true };
export const HOLDING = { id: 'holding', label: 'Investment', type: 'holding', multiple: true };
// The other end of a transfer that buys or sells an investment. Not a balance key.
export const INVESTED = '@investments';
export const LEDGER_IDS = ['spending', 'income', 'bills', TRANSFER.id];

const PREFIX = 'balance-';
export const balanceId = (key) => `${PREFIX}${key}`;
export const balanceKey = (id) => (id.startsWith(PREFIX) ? id.slice(PREFIX.length) : '');
export const amountId = (month, key) => `${month}-amount-${key}`;

export const amountRecord = (key, month, amount) => ({
  id: amountId(month, key), trackerId: BALANCE_AMOUNT.id, date: month,
  value: amount === null ? null : { balance: key, amount },
});

const live = (records, trackerId) => records.filter((record) => record.trackerId === trackerId && !record.deleted);

// The first balance of a type has the type as its key, and its amounts are the monthly readings saved before names existed.
export function balancesOf(records, tracker) {
  const saved = live(records, BALANCE.id).filter(({ value }) => value.type === tracker.id);
  const amounts = live(records, BALANCE_AMOUNT.id);
  const added = saved
    .filter(({ id }) => id !== balanceId(tracker.id))
    .sort((a, b) => a.date.localeCompare(b.date) || a.value.name.localeCompare(b.value.name))
    .map((record) => {
      const key = balanceKey(record.id);
      const own = amounts.filter(({ value }) => value.balance === key)
        .map(({ date, value, editedAt }) => ({ date, value: value.amount, editedAt }));
      return { key, name: record.value.name, record, first: false, amounts: own };
    });
  const record = saved.find(({ id }) => id === balanceId(tracker.id));
  const ownAmounts = tracker.id === EVERYDAY.id
    ? amounts.filter(({ value }) => value.balance === EVERYDAY.id).map(({ date, value, editedAt }) => ({ date, value: value.amount, editedAt }))
    : live(records, tracker.id);
  const first = { key: tracker.id, name: record?.value.name ?? tracker.label, record, first: true, amounts: ownAmounts };
  return isUnused(first) && added.length ? added : [first, ...added];
}

const isUnused = ({ first, record, amounts }) => first && !record && !amounts.length;

export const latestAmount = ({ amounts }, month) => amounts
  .filter(({ date }) => date <= month)
  .sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;

const countedIn = (balances, month) => balances.flatMap((balance) => {
  const amount = latestAmount(balance, month);
  return amount ? [{ ...amount, key: balance.key }] : [];
});

export function totalIn(balances, month) {
  const counted = countedIn(balances, month);
  return counted.length ? sumMoney(counted.map(({ value }) => value)) : null;
}

export function totalComparison(balances, month) {
  const months = [month, addMonths(month, -1)];
  const [current, previous] = months.map((date) => countedIn(balances, date));
  const updated = months.every((date) => balances.some(({ amounts }) => amounts.some((amount) => amount.date === date)));
  // A balance counted in only one of the months would look like a rise.
  if (!updated || current.map(({ key }) => key).join() !== previous.map(({ key }) => key).join()) return '';
  return comparisonStatement(months.map((date) => ({ date, value: totalIn(balances, date) })), month);
}

// What each record moves: [account key, signed amount] pairs on one date. Records without an account move nothing.
export function effectsOf({ trackerId, date, value, deleted }) {
  if (deleted || !value) return [];
  const move = (account, amount, on = date) => (account && amount ? [{ account, amount, date: on }] : []);
  if (trackerId === 'spending') return move(value.account, -value.amount);
  if (trackerId === 'income') return move(value.account, value.amount);
  if (trackerId === 'bills') return value.doneOn && !value.skipped ? move(value.account, -(value.paid ?? value.amount ?? 0), value.doneOn) : [];
  if (trackerId === TRANSFER.id) return [...move(value.from, -value.amount), ...move(value.to, value.amount)];
  return [];
}

// A debt's amounts are saved as what is owed, and every balance is worked out with what is owed below zero.
export const signOf = (type) => (type === 'debt' ? -1 : 1);

const toCent = (amount) => sumMoney([amount]);
const monthOf = (date) => `${date.slice(0, 7)}-01`;

export function balanceOn(balance, type, effects, date = '9999-12-31') {
  const typed = latestAmount(balance, monthOf(date))?.value ?? 0;
  const moved = effects.filter((effect) => effect.account === balance.key && effect.date <= date).map(({ amount }) => amount);
  return toCent(sumMoney([signOf(type) * typed, ...moved]));
}

export function withTotals(records) {
  const replaced = [...BALANCE_TYPES, BALANCE.id, BALANCE_AMOUNT.id];
  const effects = records.flatMap(effectsOf);
  const totals = BALANCE_TRACKERS.flatMap((tracker) => {
    const balances = balancesOf(records, tracker);
    const keys = new Set(balances.map(({ key }) => key));
    const moved = effects.filter(({ account }) => keys.has(account));
    const months = new Set([...balances.flatMap(({ amounts }) => amounts.map(({ date }) => date)), ...moved.map(({ date }) => monthOf(date))]);
    return [...months].sort().map((month) => {
      const end = `${month.slice(0, 8)}31`;
      const signed = sumMoney(balances.map((balance) => balanceOn(balance, tracker.id, moved, end)));
      return {
        id: `${month}/${tracker.id}`,
        trackerId: tracker.id,
        date: month,
        value: signOf(tracker.id) * signed || 0,
        editedAt: countedIn(balances, month).map(({ editedAt }) => editedAt).sort().at(-1),
      };
    });
  });
  return [...records.filter(({ trackerId }) => !replaced.includes(trackerId)), ...totals];
}

// Without a key this adds a balance; with one it renames that balance.
export function planBalance(records, tracker, { key, name, amount = null }, today, newKey) {
  const balances = balancesOf(records, tracker);
  const current = balances.find((balance) => balance.key === key);
  if (key !== undefined && !current) return { writes: [] };
  const trimmed = name.trim();
  if (current && [name, trimmed].includes(current.name)) return { writes: [] };
  if (!trimmed) return { error: 'Enter a name.' };
  if (trimmed.length > BALANCE_NAME_LIMIT) return { error: `Use at most ${BALANCE_NAME_LIMIT} characters.` };
  // An unused first balance leaves the list as soon as another is added, so its name is free.
  const taken = balances.find((other) => other.key !== key && !(key === undefined && isUnused(other))
    && other.name.toLowerCase() === trimmed.toLowerCase());
  if (taken) return { error: `There is already a balance called ${taken.name}.` };
  const saved = key ?? newKey;
  const balance = {
    id: balanceId(saved), trackerId: BALANCE.id, date: current?.record?.date ?? today,
    value: { type: tracker.id, name: trimmed },
  };
  const month = `${today.slice(0, 7)}-01`;
  return { writes: [balance, ...(amount === null ? [] : [amountRecord(saved, month, amount)])] };
}

export const planRemoval = (balance, amounts) =>
  [balance, ...live(amounts, BALANCE_AMOUNT.id).filter(({ value }) => value.balance === balanceKey(balance.id))]
    .map((record) => ({ ...record, value: null, deleted: true }));
