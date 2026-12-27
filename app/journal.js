import { TRACKERS, shiftDay } from './trackers.js';
import { monthStart } from './due.js';

export const JOURNAL = TRACKERS.find(({ id }) => id === 'journal');
export const JOURNAL_LIMIT = 500;
export const EARLIEST_ENTRY = '2000-01-01';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ACCENTS = /\p{M}/gu;

export const foldText = (text) => text.normalize('NFD').replace(ACCENTS, '').toLowerCase();

// A plain entry is a string; an answer to a routine's question is { text, question, step }.
export const entryText = (value) => value.text ?? value;

const liveEntries = (records) => records.filter(({ trackerId, deleted }) => trackerId === JOURNAL.id && !deleted);

// An edit moves editedAt, so places keeps each entry where it was first seen until the page is left.
export function journalEntries(records, places = new Map()) {
  const entries = liveEntries(records);
  for (const { id, editedAt } of entries) if (!places.has(id)) places.set(id, editedAt);
  return entries.sort((a, b) => b.date.localeCompare(a.date)
    || places.get(b.id).localeCompare(places.get(a.id)) || a.id.localeCompare(b.id));
}

export function searchEntries(entries, query) {
  const wanted = foldText(query.trim());
  const matches = (value) => [entryText(value), value.question ?? ''].some((text) => foldText(text).includes(wanted));
  return wanted ? entries.filter(({ value }) => matches(value)) : entries;
}

export const entriesByMonth = (entries) => [...Map.groupBy(entries, ({ date }) => monthStart(date))];

// With an id the entry is changed, and with newId one is added.
export function planJournalEntry(records, { id, date, text }, today, newId) {
  const previous = liveEntries(records).find((entry) => entry.id === id);
  if (id && !previous) return { writes: [] };
  const value = text.trim();
  if (!value) return { error: 'Write something first.' };
  if (value.length > JOURNAL_LIMIT) return { error: `Use at most ${JOURNAL_LIMIT} characters.` };
  const real = DATE.test(date) && shiftDay(date, 0) === date;
  if (!real || date < EARLIEST_ENTRY || date > today) return { error: 'Choose a date up to today.' };
  const kept = previous?.value.step ? { ...previous.value, text: value } : value;
  return { writes: [{ id: id ?? newId, trackerId: JOURNAL.id, date, value: kept }] };
}

export const planRemoveEntry = (records, id) => ({
  writes: liveEntries(records).filter((entry) => entry.id === id).map((entry) => ({ ...entry, value: null, deleted: true })),
});
