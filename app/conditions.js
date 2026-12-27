import { TRACKERS, dayLabel, formatAmount } from './trackers.js';
import { monthName } from './due.js';
import { chosenOptions, dailyTotals } from './charts.js';
import { withWeightUnit } from './units.js';
import { entryText } from './journal.js';

export const READABLE = TRACKERS.filter(({ type }) => type !== 'due');

export function readingsByDate(tracker, entries) {
  if (tracker.type === 'amount') return dailyTotals(entries).map(({ date, value }) => ({ date, text: formatAmount(value) }));
  if (tracker.type === 'note') return entries.map(({ date, value }) => ({ date, text: entryText(value) }));
  if (tracker.type === 'monthly') return entries.map(({ date, value }) => ({ date, text: formatAmount(value) }));
  if (tracker.type === 'number') return entries.map(({ date, value }) => ({ date, text: [value, tracker.unit].filter((part) => part !== undefined).join(' ') }));
  return entries.map(({ date, value }) => ({ date, text: chosenOptions(tracker, value).join(', ') }));
}

const byDateThenEdit = (a, b) => a.date.localeCompare(b.date) || a.editedAt.localeCompare(b.editedAt);

export function latestReading(tracker, records, today) {
  const entries = records
    .filter(({ trackerId, date, deleted }) => trackerId === tracker.id && !deleted && date <= today)
    .sort(byDateThenEdit);
  const nameDate = (date) => (tracker.type === 'monthly' ? monthName(date) : dayLabel(date, today));
  const [latest, previous] = readingsByDate(withWeightUnit(tracker, records), entries).slice(-2).reverse()
    .map(({ date, text }) => ({ text, when: nameDate(date) }));
  return latest ? { latest, previous } : null;
}
