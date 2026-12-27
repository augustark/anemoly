import { localDate, dayLabel, formatAmount } from './trackers.js';
import {
  NOTE, NOTE_TEXT_LIMIT, NOTEBOOK_NAME_LIMIT, PRIORITIES, planEditNote, planSetKind, planRemoveNote, planTapDone, planTapMark,
} from './notes.js';
import { matchNotebook, notebookNames, noteHash } from './notebook.js';
import { PROJECT, projectList, projectName } from './interests.js';
import { photoCountText } from './photos.js';
import { byId, el, button, field, say, twoStep, isRepeatTap, enqueue, saveThenRefresh } from './ui.js';
import { changeTracker, entriesOfTrackers, photoCounts, removePhotosOfRemovedNotes } from './store.js';

export const SAVE_FAILED = "Couldn't save that. Try again.";
const LOAD_FAILED = "Couldn't open your notes. Close the app and open it again.";
const SNIPPET_LENGTH = 30;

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

const textArea = (value = '') => el('textarea', { rows: 4, maxLength: NOTE_TEXT_LIMIT, value });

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
let photosOn = new Map();

// Before any note form or row is built, because they show project names and how many photos there are.
export async function loadRowDetails() {
  photosOn = await photoCounts();
  projects = projectList(await entriesOfTrackers([PROJECT.id]));
}

// With inProject the project is settled, so there is no choice.
function projectChoice(chosen = '', inProject) {
  if (inProject) return { nodes: [], read: () => inProject };
  const offered = projects.filter(({ id, away }) => !away || id === chosen);
  const labels = [['', 'No project'], ...offered.map(({ id, name }) => [id, name])];
  const select = el('select', {}, ...labels.map(([value, label]) =>
    el('option', { value, defaultSelected: value === chosen }, label)));
  return { nodes: offered.length ? [field('Project', select)] : [], read: () => select.value };
}

// The fields a kind has beside its text, and how to read them.
const KIND_FIELDS = {
  todo({ due: dueOn = '', priority: chosen = '', project: projectId } = {}, inProject) {
    const project = projectChoice(projectId, inProject);
    const due = el('input', { type: 'date', min: '2000-01-01', max: '9999-12-31', value: dueOn });
    const priority = choiceOf({ high: PRIORITIES.high, '': 'Normal', low: PRIORITIES.low }, chosen);
    return {
      nodes: [field('Date (optional)', due), field('Priority', priority), ...project.nodes],
      // A half-typed date reads as empty, and would be dropped without a word.
      problem: () => due.validity.badInput && 'Finish or clear the date.',
      read: () => ({ due: due.value, priority: priority.value, project: project.read() }),
    };
  },
  note({ notebook: name = '', project: projectId } = {}, inProject) {
    const project = projectChoice(projectId, inProject);
    const notebook = el('input', { type: 'text', maxLength: NOTEBOOK_NAME_LIMIT, autocomplete: 'off', defaultValue: name });
    // An input's `list` property is read-only.
    notebook.setAttribute('list', NOTEBOOK_LIST);
    return {
      nodes: [field('Notebook (optional)', notebook), ...project.nodes],
      problem: () => '',
      read: () => ({ notebook: matchNotebook(shownNotebooks(), notebook.value), project: project.read() }),
    };
  },
  wish({ need: isNeed = false, price: amount = '' } = {}) {
    const need = choiceOf({ want: 'Want', need: 'Need' }, isNeed ? 'need' : 'want');
    const price = el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', value: String(amount) });
    return {
      nodes: [field('Want or need', need), field('Price (optional)', price)],
      problem: () => '',
      read: () => ({ need: need.value === 'need', price: price.value }),
    };
  },
};

export function noteForm(entry, kind, actions, save, more = [], inProject = undefined) {
  const text = textArea(entry?.value.text);
  const extra = KIND_FIELDS[kind]?.(entry?.value, inProject);
  const form = el('form', { className: 'due-form', noValidate: true },
    field('Text', text), ...(extra?.nodes ?? []), ...more, el('div', { className: 'actions' }, ...actions));
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const problem = extra?.problem();
    if (problem) return say(problem);
    saving = true;
    await save({ text: text.value, ...extra?.read() }, () => form.reset());
    saving = false;
  };
  return form;
}

// By action, not by entry: the next row's button can move under the same finger.
export function tapDone(id, done, refresh) {
  if (!isRepeatTap('done todo')) act((records) => planTapDone(records, id, done, localDate()), refresh);
}

export function clampedText(text) {
  const body = el('span', { className: 'answer clamp' }, text);
  const showAll = button('Show all', () => {
    body.classList.remove('clamp');
    showAll.remove();
  }, { hidden: true });
  // Sizes are only known once the row is on screen.
  new ResizeObserver(() => {
    if (body.classList.contains('clamp') && body.clientHeight) showAll.hidden = body.scrollHeight <= body.clientHeight;
  }).observe(body);
  return [body, showAll];
}

export const wishText = ({ need, price }) => [need ? 'Need' : 'Want', price !== undefined && formatAmount(price)].filter(Boolean).join(', ');

export function noteRow(entry, refresh, { what, about, hasThoughts, isPage, inProject }) {
  const { id, date, value } = entry;
  const element = el('li', {});
  const day = dayLabel(date, localDate());
  const snippet = value.text.slice(0, SNIPPET_LENGTH);
  const named = (text) => ({ 'aria-label': `${text}: ${snippet}` });
  const sort = (label, kind) => button(label, () => {
    // By action: the next row's button moves under the same finger.
    if (!isRepeatTap('sort note')) act((records) => planSetKind(records, id, kind), refresh);
  }, named(label));

  const todo = value.kind === 'todo';
  const marked = value.markedFor === localDate();

  const photos = photosOn.get(id) ?? 0;
  // On its own page photos can come and go while this row stays.
  const question = `Remove this${isPage || photos ? ' and any photos on it' : ''}?${hasThoughts ? ' Its thoughts go back to Thoughts.' : ''}`;

  const actionsWith = (edit) => {
    const open = isPage ? [] : [el('a', { href: noteHash(id), ...named('Open') }, 'Open')];
    const remove = twoStep({
      action: `remove note ${id}`, trigger: 'Remove', confirm: 'Remove', className: 'remove', ...named('Remove'),
      question,
      run: async () => {
        if (await act((records) => planRemoveNote(records, id), refresh)) enqueue(removePhotosOfRemovedNotes, SAVE_FAILED);
      },
    });
    if (value.doneOn) return [...open, button('Undo', () => tapDone(id, false, refresh), named('Undo'))];
    if (todo) {
      const mark = button('Mark for today', () => {
        if (!isRepeatTap(`mark todo ${id}`)) act((records) => planTapMark(records, id, !marked, localDate()), refresh);
      }, { 'aria-pressed': String(marked), ...named('Mark for today') });
      return [button('Done', () => tapDone(id, true, refresh), named('Done')), mark, ...open, edit, sort('Make it a note', 'note'), remove];
    }
    if (value.kind === 'wish') return [...open, edit, remove];
    const toTodo = sort('Make it a to-do', 'todo');
    return value.kind === 'inbox'
      ? [sort('Make it a note', 'note'), toTodo, sort('Make it a wish', 'wish'), ...open, edit, remove]
      : [...open, edit, remove, toTodo];
  };

  const showText = () => {
    const edit = button('Edit', showForm, named('Edit'));
    const heading = what ? `${what}, ${day}` : !todo && day;
    const facts = [
      value.due && dayLabel(value.due, localDate()),
      value.priority && `${PRIORITIES[value.priority]} priority`,
      value.kind === 'wish' && wishText(value),
      value.notebook && `Notebook: ${value.notebook}`,
      !inProject && value.project && projectName(projects, value.project) && `Project: ${projectName(projects, value.project)}`,
      about && `About ${about}`,
      !isPage && photos > 0 && photoCountText(photos),
    ].filter(Boolean).join(', ');
    element.replaceChildren(
      ...(heading ? [el('span', { className: 'detail' }, heading)] : []),
      ...clampedText(value.text),
      ...(facts ? [el('span', { className: 'detail' }, facts)] : []),
      el('div', { className: 'actions' }, ...actionsWith(edit)));
    return edit;
  };

  function showForm() {
    const cancel = button('Cancel', () => {
      say('');
      showText().focus();
    }, named('Cancel editing'));
    const submit = el('button', { type: 'submit', ...named('Save') }, 'Save');
    const form = noteForm(entry, value.kind, [submit, cancel], async (fields) => {
      if (!await act((records) => planEditNote(records, id, fields), refresh)) return;
      // A changed entry has a new row by now; an unchanged one still shows this form.
      const stayed = element.isConnected;
      const edit = showText();
      if (stayed) edit.focus();
    });
    element.replaceChildren(form);
    form.querySelector('textarea').focus();
  }

  showText();
  return element;
}
