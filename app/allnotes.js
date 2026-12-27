import { TRACKERS, DAY_DETAILS } from './trackers.js';
import { FEELINGS, feelingDays } from './feelings.js';
import { NOTED, hasReading } from './daydetails.js';
import { HABITS, HABIT_SOURCES } from './habits.js';
import { PROJECT, SESSION, projectList, projectName } from './interests.js';
import { CHOICES, DECISION, answersOf } from './decisions.js';
import { JOURNAL, searchEntries } from './journal.js';
import { NOTE, aboutTrackers, liveNotes, newestFirst, withoutUsedThoughts } from './notes.js';

const DUE_WITH_NOTES = TRACKERS.filter(({ hasNote }) => hasNote);
const labelOf = (trackerId) => TRACKERS.find(({ id }) => id === trackerId).label;

// Habit records are read on their own, because a removed first habit counts too.
export const NOTE_SOURCES = [
  NOTE.id, JOURNAL.id, DECISION.id, SESSION.id, PROJECT.id, ...NOTED, ...DUE_WITH_NOTES.map(({ id }) => id),
  ...FEELINGS.flatMap(({ id, detailsId }) => [id, detailsId]),
].filter((id) => !HABIT_SOURCES.includes(id));

export const SOURCE_LABELS = new Map([
  [NOTE.id, 'Notes, to-dos and wishes'],
  [JOURNAL.id, JOURNAL.label],
  ...TRACKERS.filter(({ id }) => id !== JOURNAL.id).map(({ id, label }) => [id, label]),
  [DECISION.id, 'Decisions'],
]);

const titled = (...parts) => parts.filter(Boolean).join(', ');

// The words written beside something else. The title sits where Journal keeps its question, so a search finds it too.
const beside = (source, { id, date, editedAt }, title, text) =>
  ({ id: `${source} ${id}`, trackerId: source, source, date, editedAt, linked: true, value: { text, question: title } });

function feelingNotes(records, today) {
  return FEELINGS.flatMap((tracker) => [...feelingDays(records, tracker, today)]
    .filter(([, { note }]) => note)
    .map(([date, { level, reasons, note }]) =>
      beside(tracker.id, { id: date, date }, titled(`${tracker.label}: ${level}`, ...reasons), note)));
}

function dayNotes(records, habits) {
  return records.filter(({ trackerId, value }) => trackerId === DAY_DETAILS.id && value.note).flatMap((record) => {
    const { of, note } = record.value;
    if (!hasReading(records, record.date, of)) return [];
    if (NOTED.includes(of)) return [beside(of, record, labelOf(of), note)];
    const habit = habits.find(({ id }) => id === of);
    return habit ? [beside(HABITS.id, record, habit.name, note)] : [];
  });
}

function sessionNotes(records) {
  const projects = projectList(records);
  return records.filter(({ trackerId, value }) => trackerId === SESSION.id && value.note).map((record) => {
    const { tracker, project, note } = record.value;
    return beside(tracker, record, titled(labelOf(tracker), projectName(projects, project)), note);
  });
}

const dueNotes = (records) => DUE_WITH_NOTES.flatMap((tracker) => records
  .filter(({ trackerId, value }) => trackerId === tracker.id && value.note)
  .map((record) => beside(tracker.id, { ...record, date: record.value.doneOn ?? record.date },
    `${tracker.label}: ${record.value.name}`, record.value.note)));

const answerNotes = (records) => records.filter(({ trackerId }) => trackerId === DECISION.id)
  .flatMap((record) => answersOf(record).flatMap(({ on, choice, note }, index) => (note
    ? [beside(DECISION.id, { ...record, id: `${record.id} ${index}`, date: on }, `${record.value.decision}, ${CHOICES[choice]}`, note)]
    : [])));

// Everything written anywhere, newest first. Nothing is copied: a note beside a reading is only shown here.
export function allNotes(allRecords, { habits, today, isShown }) {
  const records = allRecords.filter(({ deleted }) => !deleted);
  const own = [...withoutUsedThoughts(liveNotes(records)), ...records.filter(({ trackerId }) => trackerId === JOURNAL.id)]
    .map((record) => ({ ...record, source: record.trackerId }));
  return [
    ...own, ...feelingNotes(records, today), ...dayNotes(records, habits), ...sessionNotes(records), ...dueNotes(records),
    ...answerNotes(records),
  ].filter(({ source }) => [NOTE.id, DECISION.id].includes(source) || isShown(source)).sort(newestFirst);
}

// A note also belongs to each tracker it is about.
const placesOf = ({ source, value }) => (source === NOTE.id ? [source, ...aboutTrackers(value)] : [source]);

export const notesFrom = (entries, source, query) =>
  searchEntries(source ? entries.filter((entry) => placesOf(entry).includes(source)) : entries, query);

export const sourcesIn = (entries) => {
  const used = new Set(entries.flatMap(placesOf));
  return [...SOURCE_LABELS].filter(([source]) => used.has(source));
};
