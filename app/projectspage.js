import { localDate } from './trackers.js';
import { fullDate } from './due.js';
import { lengthText } from './sleep.js';
import {
  INTEREST_TRACKERS, PROJECT, PROJECT_NAME_LIMIT, SESSION, datedText, projectFacts, projectList,
} from './interests.js';
import { NOTE, aboutText, planAddNote } from './notes.js';
import { PROJECTS_HASH, projectHash, projectItems } from './projects.js';
import { thoughtsIn } from './notebook.js';
import { act, loadRowDetails, noteForm, noteRow, showNotebooks } from './noterow.js';
import { putProjectAway, removeProject, saveProject } from './sessiontimer.js';
import { saveChange } from './fastingpage.js';
import { habitList } from './habits.js';
import { habitRecords } from './habitactions.js';
import {
  byId, button, el, enqueue, field, isOn, isRepeatTap, lineItem, nameForm, note, reconcile, replaceHash, twoStep,
} from './ui.js';
import { entriesOfTrackers, getSettings } from './store.js';

const LOAD_FAILED = "Couldn't open your projects. Close the app and open it again.";
const TYPE_NAMES = { hobbies: 'Hobby', learning: 'Learning' };

const load = () => entriesOfTrackers([PROJECT.id, SESSION.id, NOTE.id]);

const countText = (count, word) => count > 0 && `${count} ${word}${count === 1 ? '' : 's'}`;

function listPage(settings) {
  const addSummary = el('summary', { 'aria-label': 'Add a project' }, 'Add');
  const list = el('ul', { className: 'due-items' });
  const empty = note('No current projects.');
  const awayList = el('ul', { className: 'due-items' });
  const away = el('details', {}, el('summary', {}, 'Put away'), awayList);
  const on = INTEREST_TRACKERS.filter((tracker) => isOn(tracker, settings));
  const type = el('select', {}, el('option', { value: '' }, 'Other'),
    ...on.map(({ id }) => el('option', { value: id }, TYPE_NAMES[id])));
  const add = nameForm({
    limit: PROJECT_NAME_LIMIT,
    fields: on.length ? [field('Type', type), el('p', { className: 'hint' }, 'A hobby or learning project can also be timed.')] : [],
    buttons: [el('button', { type: 'submit', 'aria-label': 'Add project' }, 'Add')],
  }, async (name, form) => {
    const saved = await saveChange(() => saveProject({ name, tracker: type.value }), refresh);
    if (saved && form.querySelector('input').value === name) form.reset();
  });

  async function refresh() {
    const records = await load();
    const projects = projectList(records);
    const rowsOf = (shown) => shown.map(({ id, name, tracker }) => {
      const { open, notes } = projectItems(records, id);
      const { minutes, last } = projectFacts(records, id, localDate());
      const details = [
        TYPE_NAMES[tracker],
        [countText(open.length, 'open to-do'), countText(notes.length, 'note')].filter(Boolean).join(', '),
        last && `${lengthText(minutes)} in total, last ${fullDate(last)}`,
      ];
      return {
        key: id,
        signature: JSON.stringify([name, details]),
        build: () => lineItem(el('a', { href: projectHash(id) }, name), ...details),
      };
    });
    const current = projects.filter((project) => !project.away);
    const closed = projects.filter((project) => project.away);
    empty.hidden = current.length > 0;
    away.hidden = !closed.length;
    reconcile(list, rowsOf(current), addSummary);
    reconcile(awayList, rowsOf(closed), addSummary);
  }
  return {
    element: el('div', {}, list, empty, el('details', {}, addSummary, add), away),
    refresh,
  };
}

function itemPage(hash, settings) {
  let project;
  const title = el('h2', { className: 'person-name', tabIndex: -1 });
  const type = el('p', { className: 'hint' });
  const edit = button('Edit', showForm);
  const away = button('Put away', () => {
    if (!isRepeatTap('put away project')) saveChange(() => putProjectAway(project.id, !project.away), refresh);
  });
  const remove = twoStep({
    action: 'remove project', trigger: 'Remove', confirm: 'Remove', className: 'remove',
    question: 'Remove this project? Its to-dos, notes and sessions stay, without a project.',
    run: () => saveChange(() => removeProject(project.id), refresh),
  });
  const actions = el('div', { className: 'actions' }, edit, away, remove);
  const listOf = () => el('ul', { className: 'due-items' });
  const lists = { open: listOf(), done: listOf(), notes: listOf() };
  const noTodos = note('No open to-dos.');
  const noNotes = note('No notes yet.');
  const doneFold = el('details', {}, el('summary', {}, 'Done'), lists.done);
  const sessionList = listOf();
  const total = el('p', {});
  const timed = el('section', {}, el('h2', {}, 'Sessions'), total, sessionList);
  const todos = el('section', {}, el('h2', {}, 'To-dos'));
  const notes = el('section', {}, el('h2', {}, 'Notes'));

  const addFold = (label, kind) => el('details', {}, el('summary', {}, label),
    noteForm(null, kind, [el('button', { type: 'submit' }, 'Add')], async (fields, clear) => {
      const id = crypto.randomUUID();
      if (await act(() => planAddNote({ ...fields, kind }, localDate(), id), refresh)) clear();
    }, [], project.id));

  function showForm() {
    const close = () => {
      form.replaceWith(actions);
      edit.focus();
    };
    const form = nameForm({
      limit: PROJECT_NAME_LIMIT,
      value: project.name,
      buttons: [
        el('button', { type: 'submit', 'aria-label': `Save ${project.name}` }, 'Save'),
        button('Cancel', close, { 'aria-label': `Cancel editing ${project.name}` }),
      ],
    }, async (name) => {
      if (await saveChange(() => saveProject({ id: project.id, name }), refresh) && form.isConnected) close();
    });
    actions.replaceWith(form);
    form.querySelector('input').focus();
  }

  function showSessions(records) {
    const today = localDate();
    const tracker = INTEREST_TRACKERS.find(({ id }) => id === project.tracker);
    timed.hidden = !tracker || !isOn(tracker, settings);
    if (timed.hidden) return;
    const { sessions, minutes } = projectFacts(records, project.id, today);
    total.textContent = sessions.length ? `${lengthText(minutes)} in total` : 'No sessions yet.';
    sessionList.replaceChildren(...sessions.map((entry) =>
      lineItem(datedText({ date: entry.date, tracker: entry.value.tracker, entry }, today), entry.value.note)));
  }

  async function refresh() {
    await loadRowDetails();
    const records = await load();
    project = projectList(records).find(({ id }) => projectHash(id) === hash);
    if (!project) return replaceHash(PROJECTS_HASH);
    const habits = habitList(await habitRecords(), settings);
    showNotebooks(records);
    if (!todos.querySelector('form')) {
      todos.append(addFold('Add a to-do', 'todo'), noTodos, lists.open, doneFold);
      notes.append(addFold('Add a note', 'note'), noNotes, lists.notes);
    }
    title.textContent = project.name;
    type.textContent = [TYPE_NAMES[project.tracker], project.away && 'Put away'].filter(Boolean).join(', ');
    type.hidden = !type.textContent;
    edit.setAttribute('aria-label', `Edit ${project.name}`);
    away.textContent = project.away ? 'Bring back' : 'Put away';
    away.setAttribute('aria-label', `${away.textContent}: ${project.name}`);

    const items = projectItems(records, project.id);
    for (const [name, list] of Object.entries(lists)) {
      reconcile(list, items[name].map((entry) => {
        const about = aboutText(entry.value.about, habits);
        const hasThoughts = thoughtsIn(records, entry.id).length > 0;
        return {
          key: entry.id,
          signature: JSON.stringify([localDate(), entry.date, entry.value, about, hasThoughts]),
          build: () => noteRow(entry, refresh, { about, hasThoughts, inProject: true }),
        };
      }), title);
    }
    noTodos.hidden = items.open.length > 0;
    noNotes.hidden = items.notes.length > 0;
    doneFold.hidden = !items.done.length;
    showSessions(records);
  }
  return { element: el('div', {}, title, type, actions, todos, notes, timed), refresh };
}

const showPage = (makePage, backHash) => enqueue(async () => {
  const host = byId('projects-content');
  byId('projects').querySelector('.back').setAttribute('href', backHash);
  host.replaceChildren();
  const page = makePage(await getSettings());
  await page.refresh();
  host.replaceChildren(page.element);
}, LOAD_FAILED);

export const showProjectsPage = () => showPage(listPage, '#/');

export const projectPageFor = (hash) => (hash.startsWith(`${PROJECTS_HASH}/`)
  ? { id: 'projects', show: () => showPage((settings) => itemPage(hash, settings), PROJECTS_HASH) }
  : undefined);
