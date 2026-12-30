import { localDate, dayLabel } from './trackers.js';
import { lengthText } from './sleep.js';
import {
  INTEREST_TRACKERS, PROJECT, PROJECT_NAME_LIMIT, SESSION, projectFacts, projectList, sessionMinutes,
} from './interests.js';
import { NOTE, aboutText, planAddNote } from './notes.js';
import { PROJECTS_HASH, projectHash, projectItems } from './projects.js';
import { act, dayInSentence, detailOf, loadRowDetails, noteForm, noteRow, showNotebooks } from './noterow.js';
import { beginSession, putProjectAway, removeProject, runningSession, saveProject } from './sessiontimer.js';
import { habitList } from './habits.js';
import { habitRecords } from './habitactions.js';
import {
  byId, button, el, enqueue, field, isOn, note, paneLink, redrawPage, replaceHash, saveChange, saveWithUndo, setPageAdd,
  showItemPanes, wideWindow, withUnits,
} from './ui.js';
import { entriesOfTrackers, getSettings } from './store.js';
import { openSheet } from './sheet.js';
import { moreButton } from './habitparts.js';
import { icon, mainButton, section, entryRows, foldRow } from './trackerparts.js';

const LOAD_FAILED = "Couldn't open your projects. Close the app and open it again.";
const TYPE_NAMES = { hobbies: 'Hobby', learning: 'Learning' };

const load = () => entriesOfTrackers([PROJECT.id, SESSION.id, NOTE.id]);
const loadProjects = () => entriesOfTrackers([PROJECT.id]);

const countText = (count, word) => count > 0 && `${count} ${word}${count === 1 ? '' : 's'}`;

const headed = (title, side, ...children) => el('section', {},
  el('div', { className: 'headed' }, el('h2', {}, title), el('span', { className: 'count' }, side)), ...children);

function addSheet(settings) {
  const on = INTEREST_TRACKERS.filter((tracker) => isOn(tracker, settings));
  const name = el('input', { type: 'text', maxLength: PROJECT_NAME_LIMIT, autocomplete: 'off', className: 'boxed' });
  const type = el('select', {}, el('option', { value: '' }, 'Other'),
    ...on.map(({ id }) => el('option', { value: id }, TYPE_NAMES[id])));
  const dialog = openSheet({
    title: 'New project',
    content: [field('Name', name), ...(on.length ? [field('Type', type), el('p', { className: 'small-note' }, 'A hobby or learning project can also be timed.')] : [])],
    actions: [mainButton('Add', async () => {
      if (await saveChange(() => saveProject({ name: name.value, tracker: type.value }), redrawPage)) dialog.close();
    }), button('Close', () => dialog.close())],
  });
  name.focus();
}

function describedItems(records, { id, tracker }) {
  const { open, notes } = projectItems(records, id);
  return [TYPE_NAMES[tracker], countText(open.length, 'open to-do'), countText(notes.length, 'note')].filter(Boolean).join(', ');
}

function projectRow(records, project) {
  const { id, name } = project;
  const { minutes, last } = projectFacts(records, id, localDate());
  return el('li', {},
    el('div', { className: 'what' }, el('a', { href: projectHash(id) }, name),
      el('span', { className: 'detail' }, describedItems(records, project))),
    ...(last ? [el('span', { className: 'project-time' },
      el('strong', { className: 'value' }, ...withUnits(lengthText(minutes))),
      el('span', { className: 'detail' }, `Last ${dayInSentence(last)}`))] : []),
    icon('right', 'icon onward'));
}

const projectRows = (records, projects) =>
  el('ul', { className: 'entry-rows' }, ...projects.map((project) => projectRow(records, project)));

async function listPage(settings) {
  setPageAdd('Add a project', () => addSheet(settings));
  const records = await load();
  const projects = projectList(records);
  const current = projects.filter((project) => !project.away);
  const away = projects.filter((project) => project.away);
  return [
    current.length ? projectRows(records, current) : note('No current projects.'),
    ...(away.length ? [foldRow('Put away', projectRows(records, away))] : []),
  ];
}

function noteSheet(kind, projectId) {
  const title = kind === 'todo' ? 'New to-do' : 'New note';
  const form = noteForm(kind, [el('button', { type: 'submit', className: 'main' }, 'Add'), button('Close', () => dialog.close())],
    async (fields) => {
      if (await act(() => planAddNote({ ...fields, kind }, localDate(), crypto.randomUUID()), redrawPage)) dialog.close();
    }, [], projectId);
  const dialog = openSheet({ title, content: [form], actions: [] });
  form.querySelector('textarea').focus();
}

function sessionStart(project) {
  const running = runningSession();
  if (running) {
    return el('p', {}, el('a', { href: '#/log' }, running.project === project.id ? 'A session is running.' : 'Another session is running.'));
  }
  return mainButton('Start session', () => {
    beginSession(project.tracker, project.id);
    redrawPage();
  });
}

function projectMenu(project) {
  return moreButton(project.name, () => [[{
    name: project.away ? 'Bring back' : 'Put away',
    run: () => saveWithUndo(project.away ? 'Brought back.' : 'Put away.',
      () => putProjectAway(project.id, !project.away), loadProjects, redrawPage),
  }, {
    name: 'Remove',
    symbol: 'trash',
    isDanger: true,
    run: () => saveWithUndo('Removed. Its to-dos and notes stay.', () => removeProject(project.id), loadProjects, redrawPage),
  }]]);
}

function nameField(project) {
  const input = el('input', {
    type: 'text', className: 'name-title', maxLength: PROJECT_NAME_LIMIT, value: project.name, 'aria-label': 'Project name',
    onchange: async () => {
      const name = input.value;
      if (await saveChange(() => saveProject({ id: project.id, name }), async () => {})) project.name = name.trim();
      else input.value = project.name;
    },
  });
  return input;
}

async function projectParts(project, records, settings) {
  await loadRowDetails();
  const habits = habitList(await habitRecords(), settings);
  showNotebooks(records);
  setPageAdd('Add a to-do', () => noteSheet('todo', project.id));

  const items = projectItems(records, project.id);
  const rows = (entries) => el('ul', { className: 'item-list' }, ...entries.map((entry) =>
    noteRow(entry, redrawPage, { detail: detailOf(entry, { about: aboutText(entry.value.about, habits), inProject: true }) })));
  const tracker = INTEREST_TRACKERS.find(({ id }) => id === project.tracker);
  const timed = tracker && isOn(tracker, settings);
  const { sessions, minutes } = projectFacts(records, project.id, localDate());
  const type = [TYPE_NAMES[project.tracker], project.away && 'Put away'].filter(Boolean).join(', ');

  const kind = type ? [el('p', { className: 'small-note' }, type)] : [];
  const start = timed && !project.away ? [sessionStart(project)] : [];
  const written = [
    headed('To-dos', String(items.open.length), items.open.length ? rows(items.open) : note('No open to-dos.'),
      ...(items.done.length ? [foldRow('Done', rows(items.done))] : [])),
    section('Notes', items.notes.length ? rows(items.notes) : note('No notes yet.'),
      button('Add a note', () => noteSheet('note', project.id))),
  ];
  const sessionList = (...controls) => (timed ? [headed('Sessions', sessions.length ? `${lengthText(minutes)} in total` : '', ...controls,
      sessions.length ? entryRows(sessions.map((entry) => ({
        key: entry.id,
        name: dayLabel(entry.date, localDate()),
        note: entry.value.note,
        value: lengthText(sessionMinutes(entry.value)),
      }))) : note('No sessions yet.'))] : []);
  return { kind, start, written, sessionList };
}

async function itemPage(hash, settings) {
  const records = await load();
  const project = projectList(records).find(({ id }) => projectHash(id) === hash);
  if (!project) return replaceHash(PROJECTS_HASH);
  byId('projects-actions').replaceChildren(projectMenu(project));
  const { kind, start, written, sessionList } = await projectParts(project, records, settings);
  return [nameField(project), ...kind, ...start, ...written, ...sessionList()];
}

// The projects, the open one or else the first, and its sessions.
async function widePage(settings) {
  const records = await load();
  const projects = projectList(records);
  const [current, away] = [false, true].map((isAway) => projects.filter((project) => Boolean(project.away) === isAway));
  const isListed = location.hash !== PROJECTS_HASH;
  const opened = isListed ? projects.find(({ id }) => projectHash(id) === location.hash) : current[0];
  if (isListed && !opened) return replaceHash(PROJECTS_HASH);
  const linkTo = (project) => {
    const { minutes, last } = projectFacts(records, project.id, localDate());
    return paneLink(projectHash(project.id), project.name,
      [describedItems(records, project), last && `${lengthText(minutes)}, last ${dayInSentence(last)}`], project === opened);
  };
  const awayFold = away.length ? [foldRow('Put away', ...away.map(linkTo))] : [];
  if (opened?.away) awayFold[0].open = true;
  const list = [...current.map(linkTo), button('Add a project', () => addSheet(settings)), ...awayFold];
  if (!opened) return showItemPanes(byId('projects-content'), 'Projects', { list, main: [note('No current projects.')] });
  const { kind, start, written, sessionList } = await projectParts(opened, records, settings);
  showItemPanes(byId('projects-content'), 'Projects', {
    list,
    main: [el('div', { className: 'name-line' }, nameField(opened), projectMenu(opened)), ...kind, ...written],
    side: sessionList(...start),
  });
}

const showPage = (makeNodes, title, backHash) => enqueue(async () => {
  const host = byId('projects-content');
  const page = byId('projects');
  page.querySelector('.back').setAttribute('href', backHash);
  byId('projects-actions').replaceChildren();
  page.querySelector('h1').textContent = wideWindow.matches ? 'Projects' : title;
  if (wideWindow.matches) return widePage(await getSettings());
  const nodes = await makeNodes(await getSettings());
  if (nodes) host.replaceChildren(...nodes);
}, LOAD_FAILED);

export const showProjectsPage = () => showPage(listPage, 'Projects', '#/');

export const projectPageFor = (hash) => (hash.startsWith(`${PROJECTS_HASH}/`)
  ? { id: 'projects', show: () => showPage((settings) => itemPage(hash, settings), 'Project', PROJECTS_HASH) }
  : undefined);
