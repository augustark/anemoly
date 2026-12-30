import { TRACKERS, AMOUNT_RULES, parseNumber, shiftDay } from './trackers.js';
import { HABITS, REMOVED_HABIT, isHabitWatch, watchId } from './habits.js';
import { TITLE_LIMIT, cleanBlocks, safeHref, textOf } from './noteblocks.js';

export const NOTE = { id: 'note', label: 'Note', type: 'noteItem', multiple: true };
// 'inbox' is the saved name of a thought, kept from before the page was renamed.
export const NOTE_KINDS = ['inbox', 'note', 'todo', 'wish'];
// Normal is saved as no priority.
export const PRIORITIES = { high: 'High', low: 'Low' };
export const WISH_KINDS = { do: 'To do', have: 'To have', dream: 'Dream' };
export const ASK_AGAIN_DAYS = { 30: 'In a month', 91: 'In 3 months', 182: 'In 6 months', 365: 'In a year' };
const USUAL_ASK_AGAIN = 91;
export const WISH_ENDS = { 'came-true': 'Came true', 'let-go': 'Let go' };
export const WAITS_FOR_LIMIT = 120;
export const URL_LIMIT = 10;
const DAYS_AHEAD = 7;
// Room for several thoughts joined into one note.
export const NOTE_TEXT_LIMIT = 10_000;
export const NOTEBOOK_NAME_LIMIT = 40;
export const TODO_MARKS = 3;
export const DONE_SHOWN = 50;
const MOST_EARLIER_ROWS = 3;
const SHORT_LENGTH = 80;
const EARLIEST_DUE = '2000-01-01';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const liveNotes = (records) => records.filter(({ trackerId, deleted }) => trackerId === NOTE.id && !deleted);

export const newestFirst = (a, b) => b.date.localeCompare(a.date)
  || (b.value.createdAt ?? b.editedAt ?? '').localeCompare(a.value.createdAt ?? a.editedAt ?? '') || a.id.localeCompare(b.id);

export const notesOfKind = (records, kind) =>
  liveNotes(records).filter(({ value }) => value.kind === kind).sort(newestFirst);

// A thought made into part of a note is shown there instead, and comes back if that note is removed.
export function withoutUsedThoughts(notes) {
  const ids = new Set(notes.map(({ id }) => id));
  return notes.filter(({ value }) => !ids.has(value.partOf));
}

export const looseThoughts = (records) => withoutUsedThoughts(liveNotes(records))
  .filter(({ value }) => value.kind === 'inbox').sort(newestFirst);

export const todos = (records) => notesOfKind(records, 'todo');

// Dated ones first by date; the rest keep newest first.
const byDue = (a, b) => (a.value.due ?? '9999').localeCompare(b.value.due ?? '9999');

// A note is about trackers, or habits as `habit:<id>`, which belong to the Habits tracker.
const trackerOf = (id) => (isHabitWatch(id) ? HABITS.id : id);

export const aboutTrackers = ({ about = [] }) => about.map(trackerOf);

export const notesAbout = (records, ids) => liveNotes(records)
  .filter(({ value: { about = [] } }) => about.some((id) => ids.includes(id) || ids.includes(trackerOf(id)))).sort(newestFirst);

const aboutName = (id, habits) => (isHabitWatch(id)
  ? habits.find((habit) => watchId(habit.id) === id)?.name ?? REMOVED_HABIT
  : TRACKERS.find((tracker) => tracker.id === id).label);

export const aboutText = (about = [], habits = []) => about.map((id) => aboutName(id, habits)).join(', ');

const PRIORITY_ORDER = ['high', undefined, 'low'];
const byPriority = (a, b) => PRIORITY_ORDER.indexOf(a.value.priority) - PRIORITY_ORDER.indexOf(b.value.priority) || byDue(a, b);

export const openTodos = (records) => todos(records).filter(({ value }) => !value.doneOn).sort(byPriority);

export const TODO_FILTERS = {
  priority: { high: 'High', normal: 'Normal', low: 'Low' },
  due: { today: 'Today', week: 'Next 7 days', none: 'No date' },
};
const DUE_WITHIN = {
  today: (due, today) => due <= today,
  week: (due, today) => due <= shiftDay(today, DAYS_AHEAD),
  none: (due) => due === undefined,
};

// What comes next: first what is due, marked for today or high priority, then the dated ones, then the rest.
export function todoGroups(records, today, { priority, due } = {}) {
  const marked = ({ value }) => value.markedFor === today;
  const open = todos(records).filter(({ value }) => !value.doneOn).sort((a, b) => marked(b) - marked(a) || byDue(a, b));
  const matching = open.filter(({ value }) => (!priority || (value.priority ?? 'normal') === priority)
    && (!due || DUE_WITHIN[due](value.due, today)));
  const isFirst = ({ value }) => value.markedFor === today || value.due <= today || value.priority === 'high';
  const rest = matching.filter((todo) => !isFirst(todo));
  const groups = [
    ['Do first', matching.filter(isFirst)],
    ['Coming up', rest.filter(({ value }) => value.due)],
    ['Any time', rest.filter(({ value }) => !value.due)],
  ].filter(([, entries]) => entries.length);
  return { groups, matching: matching.length, open: open.length };
}

export const wishes = (records) => notesOfKind(records, 'wish');

export const isOpenWish = ({ value }) => !value.endedAs;

// Wishes saved before kinds existed had a price or a need only if they were something to have.
export const wishKind = ({ wishKind: kind, need, price }) => kind ?? (need || price !== undefined ? 'have' : undefined);

export const isTimeToLook = ({ value }, today) => Boolean(value.notYet && !value.endedAs && value.lookAgain <= today);

export const wishesToLookAt = (records, today) => wishes(records).filter((wish) => isTimeToLook(wish, today))
  .sort((a, b) => a.value.lookAgain.localeCompare(b.value.lookAgain));

// The changes to a wish, for planWrite.
export const askLater = ({ askEvery = USUAL_ASK_AGAIN }, today) =>
  ({ notYet: true, askEvery, lookAgain: shiftDay(today, askEvery) });
export const WISH_NOW = { notYet: undefined, lookAgain: undefined };
export const endWish = (endedAs, today) => ({ endedAs, endedOn: today });
export const REOPENED = { endedAs: undefined, endedOn: undefined };

export const stepsOf = (records, wishId) => todos(records).filter(({ value }) => value.stepFor === wishId);

// Never the same one twice in a row, unless it is the only one.
export function pickOne(entries, previousId, random = Math.random) {
  const others = entries.filter(({ id }) => id !== previousId);
  const offered = others.length ? others : entries;
  return offered[Math.floor(random() * offered.length)];
}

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
    rows: listed.filter((todo) => !folded.has(todo)).sort((a, b) => marked(b) - marked(a) || byPriority(a, b)),
    earlier: folded.size,
  };
}

export function shortened(text) {
  const line = text.replace(/\s+/g, ' ');
  return line.length > SHORT_LENGTH ? `${line.slice(0, SHORT_LENGTH - 1).trimEnd()}…` : line;
}

function textProblem(text) {
  if (!text) return 'Write something first.';
  if (text.length > NOTE_TEXT_LIMIT) return `Use at most ${NOTE_TEXT_LIMIT} characters.`;
}

export const changeNote = (records, id, change) => {
  const current = liveNotes(records).find((record) => record.id === id);
  return current ? change(current) : { writes: [] };
};

export const saved = ({ id, date }, value) => ({ writes: [{ id, trackerId: NOTE.id, date, value }] });

const dueProblem = (due) => {
  const real = DATE.test(due) && shiftDay(due, 0) === due && due >= EARLIEST_DUE;
  if (due && !real) return 'Choose a date.';
};

// What a kind has beside its text. Anything left empty is not saved.
const FIELDS_OF = {
  todo({ due, priority, project }) {
    const error = due && dueProblem(due);
    return error ? { error } : { fields: { ...(due && { due }), ...(priority && { priority }), ...(project && { project }) } };
  },
  note({ notebook = '', project }) {
    const name = notebook.trim();
    const error = notebookProblem(name);
    return error ? { error } : { fields: { ...(name && { notebook: name }), ...(project && { project }) } };
  },
  wish({ need, price = '' }) {
    const { value, error } = parseNumber(price, AMOUNT_RULES);
    return error ? { error: `Price: ${error}` } : { fields: { ...(need && { need: true }), ...(value !== null && { price: value }) } };
  },
};

const notebookProblem = (name) => name.length > NOTEBOOK_NAME_LIMIT && `Notebook: Use at most ${NOTEBOOK_NAME_LIMIT} characters.`;

const fieldsOf = (kind, given) => FIELDS_OF[kind]?.(given) ?? { fields: {} };

export function planAddNote({ text, kind = 'inbox', about, ...given }, today, newId, createdAt = new Date().toISOString()) {
  const value = text.trim();
  const { fields, error } = fieldsOf(kind, given);
  const problem = textProblem(value) || error;
  return problem ? { error: problem } : saved({ id: newId, date: today }, { kind, text: value, createdAt, ...(about?.length && { about }), ...fields });
}

function writtenProblem({ text, title, blocks, notebook, due, price, waitsFor, urls }) {
  if (title?.length > TITLE_LIMIT) return `Title: Use at most ${TITLE_LIMIT} characters.`;
  if (blocks && !cleanBlocks(blocks)) return 'This note is too long to save. Split it in two.';
  if (notebook && notebookProblem(notebook)) return notebookProblem(notebook);
  if (waitsFor?.length > WAITS_FOR_LIMIT) return `It waits for: Use at most ${WAITS_FOR_LIMIT} characters.`;
  if (urls && (urls.length > URL_LIMIT || !urls.every(safeHref))) return `Use at most ${URL_LIMIT} web addresses that start with http or https.`;
  if (price !== undefined && (typeof price !== 'number' || parseNumber(String(price), AMOUNT_RULES).error)) return 'Price: Enter a number above 0.';
  return (due && dueProblem(due)) || textProblem(text);
}

const isLeftOut = (value) => value === undefined || value === '' || value === false;

// Saving as it is written: the fields given replace the saved ones and an empty one is cleared. A new id is added.
export function planWrite(records, id, changes, today, initial = {}) {
  const current = records.find((record) => record.id === id);
  if (current?.deleted) return { writes: [] };
  const { createdAt = new Date().toISOString(), date = today, ...start } = initial;
  const value = { ...(current?.value ?? { kind: 'inbox', createdAt, ...start }), ...changes };
  if (changes.blocks) {
    value.title = changes.title?.replaceAll('\n', ' ').trim();
    // A note of only a title keeps one empty line, because a list of no blocks counts as damaged.
    if (!value.blocks.length) value.blocks = [{}];
    value.text = textOf(value.title, value.blocks);
  } else if (changes.text !== undefined) {
    value.text = changes.text.trim();
    // Words changed as plain text no longer match the formatting they had.
    if (value.text !== current?.value.text) {
      delete value.blocks;
      delete value.title;
    }
  }
  for (const [name, field] of Object.entries(value)) if (isLeftOut(field)) delete value[name];
  const problem = writtenProblem(value);
  if (problem) return { error: problem };
  if (current && JSON.stringify(current.value) === JSON.stringify(value)) return { writes: [] };
  return saved(current ?? { id, date }, value);
}

// The id, date and createdAt stay, so a capture cannot end up twice after a sync.
export const planSetKind = (records, id, kind) => changeNote(records, id, (current) => {
  const { text, title, blocks, createdAt, about, links, project } = current.value;
  if (current.value.kind === kind) return { writes: [] };
  return saved(current, {
    kind, text, createdAt, ...(title && { title }), ...(blocks && { blocks }), ...(about && { about }), ...(links && { links }),
    ...(project && { project }),
  });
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
