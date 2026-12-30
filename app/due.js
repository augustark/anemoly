import { localDate, shiftDay, sumMoney, formatAmount } from './trackers.js';

export const REPEATS = {
  week: { days: 7 },
  '2 weeks': { days: 14 },
  month: { months: 1 },
  '3 months': { months: 3 },
  '6 months': { months: 6 },
  year: { months: 12 },
};
export const DUE_NAME_LIMIT = 80;
export const DUE_NOTE_LIMIT = 500;

const dayOfMonth = (date) => Number(date.slice(8));

export function addMonths(date, months, day = dayOfMonth(date)) {
  const [year, month] = date.split('-').map(Number);
  const daysInTarget = new Date(year, month + months, 0).getDate();
  return localDate(new Date(year, month - 1 + months, Math.min(day, daysInTarget), 12));
}

export function nextOccurrence({ date, value }, { fromDueDate }, today) {
  const { days, months } = REPEATS[value.repeat];
  const from = fromDueDate ? date : today;
  if (days) return { date: shiftDay(from, days) };
  const repeatDay = fromDueDate ? value.repeatDay ?? dayOfMonth(date) : dayOfMonth(today);
  return { date: addMonths(from, months, repeatDay), repeatDay };
}

// A 29 February date falls on the 28th in ordinary years, which addMonths does by clamping.
export function nextAnniversary(original, today) {
  let years = Math.max(0, Number(today.slice(0, 4)) - Number(original.slice(0, 4)));
  if (addMonths(original, years * 12) < today) years += 1;
  return addMonths(original, years * 12);
}

export const occurrenceDate = ({ date }, { yearly }, today) => (yearly ? nextAnniversary(date, today) : date);

export const daysUntil = (date, today) => Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);

export const isClose = (days, lead) => days <= lead;

export const isOpen = (record) => Boolean(record && !record.deleted && !record.value.doneOn);

export const TIMED_REMINDERS = {
  '0m': 'At the start', '10m': '10 minutes before', '30m': '30 minutes before', '1h': '1 hour before', '24h': '1 day before',
};
// Things with no time of day are reminded at 9:00 AM.
export const ALL_DAY_REMINDERS = { '0d': 'That day, 9:00 AM', '1d': 'Day before, 9:00 AM', '1w': 'Week before, 9:00 AM' };
export const reminderChoices = (time) => (time ? TIMED_REMINDERS : ALL_DAY_REMINDERS);
export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function dueValue(fields, date, previous) {
  const { name, repeat, amount, people, note } = fields;
  // A form without these fields, as on a tracker page, keeps what the record has.
  const { time, reminder, cost } = { ...previous?.value, ...fields };
  const value = { name };
  if (time) value.time = time;
  if (reminder && Object.hasOwn(reminderChoices(time), reminder)) value.reminder = reminder;
  if (cost != null) value.cost = cost;
  if (repeat) value.repeat = repeat;
  if (REPEATS[repeat]?.months) value.repeatDay = (previous?.date === date && previous.value.repeatDay) || dayOfMonth(date);
  if (amount != null) value.amount = amount;
  if (people?.length) value.people = people;
  if (note) value.note = note;
  return value;
}

export const paidAmount = ({ paid, amount }) => paid ?? amount;

export const isPayment = ({ doneOn, skipped }) => Boolean(doneOn) && !skipped;

// The fixed id is the only link between a done record and what it added to Spending.
export const costId = (id) => `cost-${id}`;

// An entry still there keeps the category it has.
function planCost(id, tracker, date, cost, spend, entry) {
  const live = entry && !entry.deleted;
  if (spend && cost != null) {
    const category = live ? entry.value.category : tracker.costCategory;
    return [{ id: costId(id), trackerId: 'spending', date, value: { amount: cost, category } }];
  }
  return live ? [{ ...entry, value: null, deleted: true }] : [];
}

export function planCorrection(record, tracker, { note, cost, spend }, entry) {
  if (!record || record.deleted || !record.value.doneOn) return [];
  const { note: oldNote, cost: oldCost, ...value } = record.value;
  return [
    { ...record, value: { ...value, ...(note && { note }), ...(cost != null && { cost }) } },
    ...planCost(record.id, tracker, value.doneOn, cost, spend, entry),
  ];
}

// A note left undefined, as by one tap, keeps the open one.
export function planDone(record, tracker, today, nextId, { paid, account, skipped, note, cost, spend } = {}, entry) {
  if (!isOpen(record) || tracker.yearly) return [];
  const { name, amount } = record.value;
  const repeat = tracker.noRepeat ? undefined : record.value.repeat;
  if (skipped && !repeat) return [];
  const { note: openNote, ...open } = record.value;
  const keptNote = note ?? openNote;
  const done = {
    ...open,
    ...(keptNote && { note: keptNote }),
    ...(cost != null && { cost }),
    doneOn: today,
    ...(skipped && { skipped }),
    ...(paid != null && paid !== amount && { paid }),
    // A paid bill comes out of the everyday account unless another one is chosen.
    ...(tracker.id === 'bills' && !skipped && { account: account ?? 'everyday' }),
  };
  const spent = spend ? planCost(record.id, tracker, today, cost, spend, entry) : [];
  if (!repeat) return [{ ...record, value: done }, ...spent];
  const { date, repeatDay } = nextOccurrence(record, tracker, today);
  const { time, reminder } = record.value;
  const value = {
    name, repeat, ...(repeatDay && { repeatDay }), ...(amount != null && { amount }),
    ...(time && { time }), ...(reminder && { reminder }),
  };
  return [
    { ...record, value: { ...done, nextId } },
    { id: nextId, trackerId: record.trackerId, date, value },
    ...spent,
  ];
}

export const canUndo = (record, next, today) =>
  Boolean(record && !record.deleted && record.value.doneOn === today && !next?.value?.doneOn);

export function planUndo(record, next, today, entry) {
  if (!canUndo(record, next, today)) return [];
  const { doneOn, nextId, paid, account, skipped, cost, ...value } = record.value;
  // Without a Spending record the cost may be the one planned while the item was open.
  const writes = [{ ...record, value: { ...value, ...(cost != null && !entry && { cost }) } }];
  if (next && !next.deleted && next.trackerId === record.trackerId) writes.push({ ...next, value: null, deleted: true });
  if (entry && !entry.deleted) writes.push({ ...entry, value: null, deleted: true });
  return writes;
}

const formatDate = (date, options) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', options).format(new Date(year, month - 1, day, 12));
};

export const fullDate = (date) => formatDate(date, { day: 'numeric', month: 'short', year: 'numeric' });
export const monthName = (date) => formatDate(date, { month: 'long', year: 'numeric' });
export const dayAndMonth = (date) => formatDate(date, { day: 'numeric', month: 'short' });
export const shortMonthAndYear = (date) => formatDate(date, { month: 'short', year: 'numeric' });
const shortDate = (date, today) => (date.slice(0, 4) === today.slice(0, 4) ? dayAndMonth(date) : fullDate(date));

const whenAhead = (days) => ['today', 'tomorrow'][days] ?? `in ${days} days`;

const PHRASES = {
  bill: (subject, days) => {
    if (days >= 0) return `${subject} is due ${whenAhead(days)}`;
    return `${subject} was due ${days === -1 ? 'yesterday' : `${-days} days ago`}`;
  },
  task: (subject, days) => (days >= 0 ? `${subject} is due ${whenAhead(days)}` : `${subject} is due`),
  catchUp: (subject, days) => (days >= 0 ? `Catch up with ${subject} ${whenAhead(days)}` : `Catch up with ${subject}`),
  expiry: (subject, days, date, today) =>
    (days >= 0 ? `${subject} expires ${whenAhead(days)}` : `${subject} expired on ${shortDate(date, today)}`),
  anniversary: (subject, days) => `${subject} is ${whenAhead(days)}`,
};

export function dueStatement(tracker, { name, amount }, date, today) {
  const subject = amount == null ? name : `${name}, ${formatAmount(amount)},`;
  return PHRASES[tracker.phrase](subject, daysUntil(date, today), date, today);
}

export function doneStatement(tracker, value) {
  if (value.skipped) return `${value.name}, skipped`;
  const amount = paidAmount(value);
  return [value.name, amount != null && formatAmount(amount), (tracker.doneLabel ?? 'Done').toLowerCase()].filter(Boolean).join(', ');
}

export function pastOccurrences(records, record) {
  const previousOf = new Map(records
    .filter(({ deleted, value }) => !deleted && value.nextId)
    .map((previous) => [previous.value.nextId, previous]));
  const seen = new Set([record.id]);
  const past = [];
  for (let found = previousOf.get(record.id); found && !seen.has(found.id); found = previousOf.get(found.id)) {
    seen.add(found.id);
    past.push(found);
  }
  return past;
}

export function pastStatement(value) {
  const amount = paidAmount(value);
  const outcome = value.skipped ? 'skipped' : amount == null ? 'no amount' : formatAmount(amount);
  return `${fullDate(value.doneOn)}, ${outcome}`;
}

// One per item, a repeat chain counting as one: its latest done time, and the ones before it.
export function lastDone(records, tracker) {
  const own = records.filter((record) => record.trackerId === tracker.id && !record.deleted);
  const byId = new Map(own.map((record) => [record.id, record]));
  return own
    .filter(({ value }) => value.doneOn && !byId.get(value.nextId)?.value.doneOn)
    .map((record) => ({ record, earlier: pastOccurrences(own, record) }))
    .sort((a, b) => b.record.value.doneOn.localeCompare(a.record.value.doneOn)
      || a.record.value.name.localeCompare(b.record.value.name));
}

export function openItems(records, tracker, today) {
  return records
    .filter((record) => record.trackerId === tracker.id && isOpen(record))
    .map((record) => ({ record, tracker, date: occurrenceDate(record, tracker, today) }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.record.value.name.localeCompare(b.record.value.name));
}

export function dueItems(records, trackers, today) {
  const byId = new Map(records.map((record) => [record.id, record]));
  return trackers
    .flatMap((tracker) => {
      const close = openItems(records, tracker, today)
        .filter(({ date }) => isClose(daysUntil(date, today), tracker.lead))
        .map((item) => ({ ...item, done: false, text: dueStatement(tracker, item.record.value, item.date, today) }));
      const doneToday = records
        .filter((record) => record.trackerId === tracker.id && !record.deleted && record.value.doneOn === today)
        .map((record) => ({
          record, tracker, date: record.date, done: true,
          undoable: canUndo(record, byId.get(record.value.nextId), today),
          text: doneStatement(tracker, record.value),
        }));
      return [...close, ...doneToday];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

export const monthStart = (date) => `${date.slice(0, 7)}-01`;

export function comparisonStatement(records, month) {
  const valueIn = (date) => records.find((record) => record.date === date && !record.deleted)?.value;
  const current = valueIn(month);
  const previous = valueIn(addMonths(month, -1));
  if (current == null || previous == null) return '';
  const change = sumMoney([current, -previous]);
  if (!change) return 'Same as last month';
  return `${formatAmount(Math.abs(change))} ${change < 0 ? 'lower' : 'higher'} than last month`;
}

export function budgetOf({ limits, spending, bills }, month) {
  const limit = limits
    .filter((record) => !record.deleted && record.date <= month)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!limit) return null;
  const inMonth = (date) => date?.startsWith(month.slice(0, 7));
  const spent = [
    ...spending.filter((record) => !record.deleted && inMonth(record.date)).map((record) => record.value.amount),
    ...bills
      .filter(({ deleted, value }) => !deleted && isPayment(value) && inMonth(value.doneOn))
      .map(({ value }) => paidAmount(value) ?? 0),
  ];
  return { limit, left: sumMoney([limit.value, ...spent.map((amount) => -amount)]) };
}

export function budgetStatement(records, month) {
  const budget = budgetOf(records, month);
  if (!budget) return { carried: null, text: '' };
  const { limit, left } = budget;
  const carried = limit.date === month ? null : limit.value;
  const result = left < 0 ? `${formatAmount(-left)} over the limit` : `${formatAmount(left)} left`;
  if (carried === null) return { carried, text: result };
  const source = left < 0
    ? ` of ${formatAmount(carried)}, set in ${monthName(limit.date)}`
    : ` of ${formatAmount(carried)}, the limit from ${monthName(limit.date)}`;
  return { carried, text: result + source };
}
