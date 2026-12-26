import { TRACKERS, shiftDay } from './trackers.js';
import { addMonths, nextAnniversary, isOpen } from './due.js';
import { EVENT, occurrences } from './events.js';
import { readingsOf } from './facts.js';
import { readingId } from './store.js';

export const PERSON = { id: 'person', label: 'Person', type: 'person', multiple: true };
export const PEOPLE_DETAILS = { id: 'people-details', label: 'Time with people names', type: 'peopleDetails' };
export const PEOPLE_TRACKERS = ['people', 'catch-ups', 'important-dates'].map((id) => TRACKERS.find((tracker) => tracker.id === id));
export const PERSON_NAME_LIMIT = 40;

export const personList = (records) => records
  .filter(({ trackerId, deleted }) => trackerId === PERSON.id && !deleted)
  .map(({ id, value }) => ({ id, name: value.name }))
  .sort((a, b) => a.name.localeCompare(b.name));

// Ids of removed or unknown people are left out here but stay in the record that holds them.
export const namesOf = (ids, people) => people.filter(({ id }) => ids?.includes(id)).map(({ name }) => name);

export function withText(ids, people) {
  const names = namesOf(ids, people);
  return names.length ? `with ${names.join(', ')}` : '';
}

export const toggled = (ids, id) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]);

// Without an id this adds a person; with one it renames them.
export function planPerson(records, { id, name }, today, newId) {
  const people = personList(records);
  if (id && !people.some((person) => person.id === id)) return { writes: [] };
  const trimmed = name.trim();
  if (!trimmed) return { error: 'Enter a name.' };
  if (trimmed.length > PERSON_NAME_LIMIT) return { error: `Use at most ${PERSON_NAME_LIMIT} characters.` };
  const taken = people.find((other) => other.id !== id && other.name.toLowerCase() === trimmed.toLowerCase());
  if (taken) return { error: `There is already a person called ${taken.name}.` };
  const date = records.find((record) => record.id === id)?.date ?? today;
  return { writes: [{ id: id ?? newId, trackerId: PERSON.id, date, value: { name: trimmed } }] };
}

export const planRemovePerson = (records, id) => records
  .filter((record) => record.id === id && !record.deleted)
  .map((record) => ({ ...record, value: null, deleted: true }));

export function planNames(date, records, change) {
  const id = readingId(PEOPLE_DETAILS, date);
  const existing = records.find((record) => record.id === id && !record.deleted);
  const people = change(existing?.value.people ?? []);
  if (people.length) return [{ id, trackerId: PEOPLE_DETAILS.id, date, value: { people } }];
  return existing ? [{ ...existing, value: null, deleted: true }] : [];
}

export const planClearingGroups = (tracker, date, namesRecords) => [
  { id: readingId(tracker, date), trackerId: tracker.id, date, value: null, deleted: true },
  ...planNames(date, namesRecords, () => []),
];

// Built from the readings, so names left without one (a restore can do that) are ignored.
export function peopleDays(records, today) {
  const names = readingsOf(records, PEOPLE_DETAILS.id, today);
  return new Map([...readingsOf(records, 'people', today)].map(([date, groups]) =>
    [date, { groups, ids: names.get(date)?.people ?? [] }]));
}

const naming = (records, trackerId, personId) => records.filter((record) =>
  record.trackerId === trackerId && !record.deleted && record.value.people?.includes(personId));

export const lastSeen = (records, personId, today) => [
  ...[...peopleDays(records, today)].filter(([, { ids }]) => ids.includes(personId)).map(([date]) => date),
  ...naming(records, 'catch-ups', personId).map(({ value }) => value.doneOn).filter((date) => date && date <= today),
].sort().at(-1) ?? null;

const byDateThenName = (a, b) => a.date.localeCompare(b.date) || a.record.value.name.localeCompare(b.record.value.name);

// Long enough to hold the next date of a yearly repeat.
const MONTHS_AHEAD = 13;

export function comingFor(records, personId, today) {
  const catchUps = naming(records, 'catch-ups', personId).filter(isOpen)
    .map((record) => ({ record, date: record.date })).sort(byDateThenName);
  const dates = naming(records, 'important-dates', personId)
    .map((record) => ({ record, date: nextAnniversary(record.date, today) })).sort(byDateThenName);
  const events = naming(records, EVENT.id, personId).flatMap((record) => {
    const until = addMonths(record.date > today ? record.date : today, MONTHS_AHEAD);
    const [next] = occurrences(record, today, until);
    return next ? [{ record, date: next.start, end: next.end }] : [];
  }).sort(byDateThenName);
  return { catchUps, dates, events };
}

export function pastFor(records, personId, today) {
  const events = naming(records, EVENT.id, personId).flatMap((record) =>
    occurrences(record, record.date, shiftDay(today, -1))
      .filter(({ end }) => end < today)
      .map(({ start, end }) => ({ record, date: start, end })));
  const catchUps = naming(records, 'catch-ups', personId)
    .filter(({ value }) => value.doneOn)
    .map((record) => ({ record, date: record.value.doneOn }));
  return [...events, ...catchUps].sort((a, b) => byDateThenName(b, a));
}

export function nextDate(records, personId, today) {
  const { catchUps, dates, events } = comingFor(records, personId, today);
  const named = ({ record, date }) => ({ label: record.value.name, date });
  return [
    ...catchUps.slice(0, 1).map(({ date }) => ({ label: 'Catch-up', date })),
    ...dates.slice(0, 1).map(named),
    ...events.slice(0, 1).map(named),
  ].sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
}
