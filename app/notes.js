import { shiftDay } from './trackers.js';
import { JOURNAL, journalEntries, searchEntries } from './journal.js';

export const NOTE = { id: 'note', label: 'Note', type: 'noteItem', multiple: true };
export const NOTE_KINDS = ['inbox', 'note', 'todo'];
export const NOTE_TEXT_LIMIT = 2000;
export const TODO_MARKS = 3;
export const DONE_SHOWN = 50;
const MOST_EARLIER_ROWS = 3;
const SHORT_LENGTH = 80;
const EARLIEST_DUE = '2000-01-01';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const liveNotes = (records) => records.filter(({ trackerId, deleted }) => trackerId === NOTE.id && !deleted);

const newestFirst = (a, b) => b.date.localeCompare(a.date)
  || (b.value.createdAt ?? b.editedAt ?? '').localeCompare(a.value.createdAt ?? a.editedAt ?? '') || a.id.localeCompare(b.id);

export const notesOfKind = (records, kind) =>
  liveNotes(records).filter(({ value }) => value.kind === kind).sort(newestFirst);

const todos = (records) => notesOfKind(records, 'todo');

// Dated ones first by date; the rest keep newest first.
const byDue = (a, b) => (a.value.due ?? '9999').localeCompare(b.value.due ?? '9999');

export const openTodos = (records) => todos(records).filter(({ value }) => !value.doneOn).sort(byDue);

export const doneTodos = (records) => todos(records).filter(({ value }) => value.doneOn)
  .sort((a, b) => b.value.doneOn.localeCompare(a.value.doneOn)).slice(0, DONE_SHOWN);

export function dailyTodos(records, today) {
  const marked = ({ value }) => value.markedFor === today;
  const listed = todos(records).filter((todo) => {
    const { due, doneOn } = todo.value;
    return (!doneOn || doneOn === today) && (marked(todo) || due <= today);
  });
  const earlier = listed.filter((todo) => !todo.value.doneOn && !marked(todo) && todo.value.due < today);
  const folded = new Set(earlier.length > MOST_EARLIER_ROWS ? earlier : []);
  return {
    rows: listed.filter((todo) => !folded.has(todo)).sort((a, b) => marked(b) - marked(a) || byDue(a, b)),
    earlier: folded.size,
  };
}

export function shortened(text) {
  const line = text.replace(/\s+/g, ' ');
  return line.length > SHORT_LENGTH ? `${line.slice(0, SHORT_LENGTH - 1).trimEnd()}…` : line;
}

export function searchEverything(records, query, journalOn) {
  const journal = journalOn ? journalEntries(records) : [];
  return searchEntries([...liveNotes(records), ...journal], query).sort(newestFirst);
}

function textProblem(text) {
  if (!text) return 'Write something first.';
  if (text.length > NOTE_TEXT_LIMIT) return `Use at most ${NOTE_TEXT_LIMIT} characters.`;
}

const changeNote = (records, id, change) => {
  const current = liveNotes(records).find((record) => record.id === id);
  return current ? change(current) : { writes: [] };
};

const saved = ({ id, date }, value) => ({ writes: [{ id, trackerId: NOTE.id, date, value }] });

const dueProblem = (due) => {
  const real = DATE.test(due) && shiftDay(due, 0) === due && due >= EARLIEST_DUE;
  if (due && !real) return 'Choose a date.';
};

export function planAddNote({ text, kind = 'inbox', due }, today, newId, createdAt = new Date().toISOString()) {
  const value = text.trim();
  const dated = kind === 'todo' && due;
  const error = textProblem(value) || (dated && dueProblem(due));
  return error ? { error } : saved({ id: newId, date: today }, { kind, text: value, createdAt, ...(dated && { due }) });
}

// A to-do takes the date given, so an empty one clears it.
export const planEditNote = (records, id, { text, due }) => changeNote(records, id, (current) => {
  const value = text.trim();
  const todo = current.value.kind === 'todo';
  const error = textProblem(value) || (todo && dueProblem(due));
  if (error) return { error };
  const { due: previous, ...rest } = current.value;
  return saved(current, { ...rest, text: value, ...(todo && due && { due }) });
});

// The id, date and createdAt stay, so a capture cannot end up twice after a sync.
export const planSetKind = (records, id, kind) => changeNote(records, id, (current) => {
  const { text, createdAt } = current.value;
  return current.value.kind === kind ? { writes: [] } : saved(current, { kind, text, createdAt });
});

export const planRemoveNote = (records, id) => changeNote(records, id, (current) =>
  ({ writes: [{ ...current, value: null, deleted: true }] }));

const changeTodo = (records, id, change) =>
  changeNote(records, id, (current) => (current.value.kind === 'todo' ? change(current) : { writes: [] }));

const marksLeft = (records, id, today) =>
  TODO_MARKS - openTodos(records).filter((todo) => todo.id !== id && todo.value.markedFor === today).length;

// The wanted state is passed, not flipped, so a double tap cannot act twice.
export const planTapDone = (records, id, done, today) => changeTodo(records, id, (current) => {
  const { doneOn, ...open } = current.value;
  if (Boolean(doneOn) === done) return { writes: [] };
  if (done) return saved(current, { ...open, doneOn: today });
  // Another three may have been marked while this one was done.
  if (open.markedFor === today && marksLeft(records, id, today) <= 0) delete open.markedFor;
  return saved(current, open);
});

export const planTapMark = (records, id, marked, today) => changeTodo(records, id, (current) => {
  const { markedFor, ...unmarked } = current.value;
  if (current.value.doneOn || (markedFor === today) === marked) return { writes: [] };
  if (!marked) return saved(current, unmarked);
  if (marksLeft(records, id, today) <= 0) return { error: 'Up to three to-dos can be marked for today.' };
  return saved(current, { ...unmarked, markedFor: today });
});
