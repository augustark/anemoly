import { localDate, dayLabel, formatAmount } from './trackers.js';
import {
  NOTE, NOTE_TEXT_LIMIT, NOTEBOOK_NAME_LIMIT, PRIORITIES, WISH_KINDS, WISH_ENDS, WISH_NOW, REOPENED, askLater, endWish,
  isTimeToLook, planSetKind, planRemoveNote, planTapDone, planTapMark, planWrite, shortened, wishKind,
} from './notes.js';
import { matchNotebook, notebookNames, noteHash } from './notebook.js';
import { PROJECT, projectList, projectName } from './interests.js';
import { timeText } from './pickers.js';
import { openMenu } from './menu.js';
import { byId, el, button, field, say, enqueue, saveThenRefresh, saveWithUndo, isRepeatTap } from './ui.js';
import { changeTracker, entriesOfTrackers, attachmentCounts } from './store.js';

export const SAVE_FAILED = "Couldn't save that. Try again.";
const LOAD_FAILED = "Couldn't open your notes. Close the app and open it again.";
const CHECK_SHOWS_MS = 1200;
const KIND_NAMES = { inbox: 'Thought', todo: 'To-do', note: 'Note', wish: 'Wish' };
const KIND_SYMBOLS = { inbox: 'thought', todo: 'todo', note: 'note', wish: 'wish' };

export const kindName = (kind) => KIND_NAMES[kind];

const SVG = 'http://www.w3.org/2000/svg';

export function icon(name) {
  const drawn = document.createElementNS(SVG, 'svg');
  drawn.setAttribute('class', 'icon');
  drawn.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `#${name}`);
  drawn.append(use);
  return drawn;
}

export const iconButton = (name, label, onclick, properties = {}) => {
  const node = button('', onclick, { className: 'icon-button', 'aria-label': label, ...properties });
  node.append(icon(name));
  return node;
};

// Its title, or else its first line.
export const noteName = ({ title, text }) => title ?? shortened(text.split('\n')[0]);

export const loadNotes = () => entriesOfTrackers([NOTE.id]);

// Resolves to why nothing was written, if so.
export async function change(plan) {
  let problem;
  await changeTracker(NOTE.id, (records) => {
    const planned = plan(records);
    problem = planned.error;
    return planned.writes ?? [];
  });
  return problem;
}

export async function act(plan, refresh) {
  let problem;
  const saved = await saveThenRefresh(async () => {
    problem = await change(plan);
  }, refresh, SAVE_FAILED, LOAD_FAILED);
  if (problem) say(problem);
  return Boolean(saved) && !problem;
}

export const actWithUndo = (message, plan, refresh) => saveWithUndo(message, () => change(plan), loadNotes, refresh);

const textArea = () => el('textarea', { rows: 4, maxLength: NOTE_TEXT_LIMIT });

const options = (labels) => Object.entries(labels).map(([value, label]) => el('option', { value }, label));

// The default is marked on its option, so that a form reset returns to it.
export function choiceOf(labels, chosen) {
  const select = el('select', {}, ...options(labels));
  [...select.options].find(({ value }) => value === chosen).defaultSelected = true;
  return select;
}

const NOTEBOOK_LIST = 'notebooks';

// The names every notebook field offers.
export const showNotebooks = (records) =>
  byId(NOTEBOOK_LIST).replaceChildren(...notebookNames(records).map((name) => el('option', { value: name })));

const shownNotebooks = () => [...byId(NOTEBOOK_LIST).options].map(({ value }) => value);

let projects = [];
let attachmentsOn = new Map();

// Before any note form or row is built, because they show project names and what is attached.
export async function loadRowDetails() {
  attachmentsOn = await attachmentCounts();
  projects = projectList(await entriesOfTrackers([PROJECT.id]));
}

export const offeredProjects = (chosen = '') => projects.filter(({ id, away }) => !away || id === chosen);

// With inProject the project is settled, so there is no choice.
function projectChoice(chosen = '', inProject) {
  if (inProject) return { nodes: [], read: () => inProject };
  const offered = offeredProjects(chosen);
  const labels = [['', 'No project'], ...offered.map(({ id, name }) => [id, name])];
  const select = el('select', {}, ...labels.map(([value, label]) =>
    el('option', { value, defaultSelected: value === chosen }, label)));
  return { nodes: offered.length ? [field('Project', select)] : [], read: () => select.value };
}

// The fields a kind has beside its text, and how to read them.
const KIND_FIELDS = {
  todo(inProject) {
    const project = projectChoice('', inProject);
    const due = el('input', { type: 'date', min: '2000-01-01', max: '9999-12-31' });
    const priority = choiceOf({ high: PRIORITIES.high, '': 'Normal', low: PRIORITIES.low }, '');
    return {
      nodes: [field('Date (optional)', due), field('Priority', priority), ...project.nodes],
      // A half-typed date reads as empty, and would be dropped without a word.
      problem: () => due.validity.badInput && 'Finish or clear the date.',
      read: () => ({ due: due.value, priority: priority.value, project: project.read() }),
    };
  },
  note(inProject) {
    const project = projectChoice('', inProject);
    const notebook = el('input', { type: 'text', maxLength: NOTEBOOK_NAME_LIMIT, autocomplete: 'off' });
    // An input's `list` property is read-only.
    notebook.setAttribute('list', NOTEBOOK_LIST);
    return {
      nodes: [field('Notebook (optional)', notebook), ...project.nodes],
      problem: () => '',
      read: () => ({ notebook: matchNotebook(shownNotebooks(), notebook.value), project: project.read() }),
    };
  },
};

// A form that adds a note or a to-do from another page.
export function noteForm(kind, actions, save, more = [], inProject = undefined) {
  const text = textArea();
  const extra = KIND_FIELDS[kind](inProject);
  const form = el('form', { className: 'due-form', noValidate: true },
    field('Text', text), ...extra.nodes, ...more, el('div', { className: 'actions' }, ...actions));
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const problem = extra.problem();
    if (problem) return say(problem);
    saving = true;
    await save({ text: text.value, ...extra.read() }, () => form.reset());
    saving = false;
  };
  return form;
}

// By action, not by entry: the next row's button can move under the same finger.
export function tapDone(id, done, refresh) {
  if (!isRepeatTap(`done todo ${id}`)) actWithUndo(done ? 'Done.' : 'Open again.', (records) => planTapDone(records, id, done, localDate()), refresh);
}

const leaving = new Map();

// The check shows for a moment before the to-do leaves the list. A second tap in that time takes it back.
export function tick({ id, value }, refresh) {
  const node = button('', () => {
    if (value.doneOn) return tapDone(id, false, refresh);
    const pending = leaving.get(id);
    clearTimeout(pending);
    leaving.delete(id);
    node.setAttribute('aria-pressed', String(!pending));
    if (!pending) {
      leaving.set(id, setTimeout(() => {
        leaving.delete(id);
        tapDone(id, true, refresh);
      }, CHECK_SHOWS_MS));
    }
  }, { className: 'tick', 'aria-pressed': String(Boolean(value.doneOn) || leaving.has(id)), 'aria-label': `Done: ${shortened(value.text)}` });
  return node;
}

export const monthAndYear = (date) => new Date(`${date}T12:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

export const inSentence = (words) => words.replace(/^(Today|Yesterday|Tomorrow)$/, (word) => word.toLowerCase());

export const dayInSentence = (date) => inSentence(dayLabel(date, localDate()));

export function countText(id) {
  const { photos = 0, files = 0 } = attachmentsOn.get(id) ?? {};
  return [photos && `${photos} ${photos === 1 ? 'photo' : 'photos'}`, files && `${files} ${files === 1 ? 'file' : 'files'}`]
    .filter(Boolean).join(', ');
}

export const priceText = ({ price }) => (price === undefined ? '' : formatAmount(price));

const DETAILS = {
  inbox: ({ value }) => [timeText(new Date(value.createdAt).toTimeString().slice(0, 5))],
  todo: ({ value: { due, priority, markedFor, doneOn } }) => [
    due && `Due ${dayInSentence(due)}`, priority && `${PRIORITIES[priority]} priority`,
    !doneOn && markedFor === localDate() && 'Marked for today',
  ],
  note: ({ id, value }) => [value.notebook ?? 'No notebook', countText(id)],
  wish: ({ value }) => [
    WISH_KINDS[wishKind(value)], wishKind(value) === 'have' && (value.need ? 'Need' : 'Want'),
    value.endedAs ? WISH_ENDS[value.endedAs]
      : value.notYet && (isTimeToLook({ value }, localDate()) ? 'Time to look again' : `look again in ${monthAndYear(value.lookAgain)}`),
  ],
};

export const projectText = ({ project }) => {
  const name = project && projectName(projects, project);
  return name ? `Project: ${name}` : '';
};

export function detailOf(entry, { withKind = false, about = '', inProject = false } = {}) {
  const details = DETAILS[entry.value.kind](entry);
  if (entry.value.kind === 'wish' && withKind) details.push(priceText(entry.value));
  const parts = [...details, !inProject && projectText(entry.value), about && `About ${about}`].filter(Boolean);
  if (!withKind) return parts.join(', ');
  return [KIND_NAMES[entry.value.kind], ...parts.map((part) => part.replace(/^Due/, 'due'))].join(', ');
}

function menuGroups(entry, refresh) {
  const { id, value } = entry;
  const { kind } = value;
  const today = localDate();
  const run = (message, plan) => () => actWithUndo(message, plan, refresh);
  const into = (other, name = KIND_NAMES[other]) =>
    ({ name, symbol: KIND_SYMBOLS[other], run: run(`Now a ${KIND_NAMES[other].toLowerCase()}.`, (records) => planSetKind(records, id, other)) });
  const changed = (message, changes) => run(message, (records) => planWrite(records, id, changes, today));
  // Its photos stay until the app is next opened, so that Undo brings them back with it.
  const remove = [{ name: 'Remove', symbol: 'trash', isDanger: true, run: run('Removed.', (records) => planRemoveNote(records, id)) }];
  if (kind === 'inbox') return { heading: 'Make it a', groups: [[into('note'), into('todo'), into('wish')], remove] };
  if (kind === 'note') return { groups: [[into('todo', 'Make it a to-do')], remove] };
  if (kind === 'todo') {
    const marked = value.markedFor === today;
    const mark = {
      name: marked ? 'Unmark for today' : 'Mark for today', symbol: 'today-mark',
      run: run(marked ? 'No longer marked for today.' : 'Marked for today.', (records) => planTapMark(records, id, !marked, today)),
    };
    return { groups: [[...(value.doneOn ? [] : [mark]), into('note', 'Make it a note')], remove] };
  }
  if (value.endedAs) return { groups: [[{ name: 'Put it back', symbol: 'undo', run: changed('Back on your wishlist.', REOPENED) }], remove] };
  const later = askLater(value, today);
  return { groups: [[
    { name: 'It came true', symbol: 'todo', run: changed('It came true.', endWish('came-true', today)) },
    value.notYet
      ? { name: 'Move to Now', symbol: 'today-mark', run: changed('Moved to Now.', WISH_NOW) }
      : { name: 'Not yet', symbol: 'history', run: changed(`You see it again ${dayInSentence(later.lookAgain)}.`, later) },
    { name: 'Let it go', symbol: 'let-go', run: changed('Let go.', endWish('let-go', today)) },
  ], remove] };
}

export function moreButton(entry, refresh, label = `More for: ${shortened(entry.value.text)}`) {
  const more = iconButton('more', label, () => openMenu(more, { label: 'More', ...menuGroups(entry, refresh) }),
    { className: 'icon-button more', 'aria-haspopup': 'menu' });
  return more;
}

export function openItem(href, text, detail) {
  return el('a', { className: 'open-item', href },
    el('span', { className: 'clamp' }, text.replace(/\n\s*\n/g, '\n')), ...(detail ? [el('span', { className: 'small-muted' }, detail)] : []));
}

export function noteRow(entry, refresh, { detail = detailOf(entry), value: shown = '', control = entry.value.kind === 'todo' } = {}) {
  return el('li', { className: 'item' },
    ...(control ? [tick(entry, refresh)] : []),
    openItem(noteHash(entry.id), entry.value.text, detail),
    ...(shown ? [el('span', { className: 'value' }, shown)] : []),
    moreButton(entry, refresh));
}

export const runQueued = (task) => enqueue(task, LOAD_FAILED);

const OPENED_KEY = 'anemoly.openedNotes';
export const MOST_RECENT = 3;

export const recentList = (key) => {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    return Array.isArray(saved) ? saved.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
};

export const remember = (key, item) =>
  localStorage.setItem(key, JSON.stringify([item, ...recentList(key).filter((other) => other !== item)].slice(0, MOST_RECENT)));

export const rememberOpened = (id) => remember(OPENED_KEY, id);
export const openedLately = () => recentList(OPENED_KEY);
