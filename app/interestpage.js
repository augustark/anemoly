import { localDate } from './trackers.js';
import { fullDate } from './due.js';
import { weekdaysText } from './workout.js';
import { lengthText, wallClock, sleepFromTimes } from './sleep.js';
import { readingsOf, usualWeekdays } from './facts.js';
import {
  INTEREST_TRACKERS, INTEREST_IDS, KIND_WORDS, PROJECT, SESSION, PROJECT_NAME_LIMIT, SESSION_NOTE_LIMIT,
  USUAL_LENGTH_SESSIONS, sessionMinutes, projectList, projectName, visibleRecords, datedText, sessionList,
  projectFacts, monthTime, projectTime, usualSessionMinutes,
} from './interests.js';
import {
  saveSession, removeSession, saveProject, putProjectAway, removeProject, runningSession, fillProjects,
  sessionPanel,
} from './sessiontimer.js';
import {
  el, button, field, say, note, factList, table, reconcile, twoStep, replaceHash, isOn, isRepeatTap,
  nameForm, lineItem, guarded,
} from './ui.js';
import { entriesOfTrackers, getSettings } from './store.js';
import { saveChange } from './fastingpage.js';

const PAGE_HASH = '#/tracker/interests';
const EARLIEST_DATE = '2000-01-01';
const RECENT_ITEMS = 10;
const ALL_OFF = 'Hobbies and Learning are off. ';

const kindTitle = { hobbies: 'Hobby', learning: 'Learning' };

async function load() {
  const settings = await getSettings();
  const on = INTEREST_TRACKERS.filter((tracker) => isOn(tracker, settings)).map(({ id }) => id);
  const records = await entriesOfTrackers([SESSION.id, PROJECT.id, ...INTEREST_IDS]);
  return { on, records: visibleRecords(records, on) };
}

const onlyWhenOn = (view) => guarded(view, ALL_OFF);

const kindSelect = () => el('select', {}, ...INTEREST_IDS.map((id) => el('option', { value: id }, kindTitle[id])));

// Offers the trackers that are on, and hides the choice when there is only one.
function showKinds(select, labelled, on) {
  for (const option of select.options) option.hidden = option.disabled = !on.includes(option.value);
  if (!on.includes(select.value)) select.value = on[0];
  labelled.hidden = on.length < 2;
}

const itemKey = ({ date, tracker, entry }) => entry?.id ?? `${date}/${tracker}`;

const projectLink = ({ id, name }) => el('a', { href: `${PAGE_HASH}/project/${encodeURIComponent(id)}` }, name);

function overview(refresh) {
  let projects = [];
  let on = [];
  const kind = kindSelect();
  const project = el('select', {});
  const kindField = field('Type', kind);
  const projectField = field('Project', project);
  const showProjects = () => {
    projectField.hidden = !fillProjects(project, projects, kind.value);
  };
  kind.onchange = showProjects;

  const current = el('section', {});
  const recent = el('section', {});
  const openProjects = el('section', {});
  const panel = sessionPanel({
    startLabel: 'Start session',
    startFields: [kindField, projectField],
    choice: () => [kind.value, project.value],
    shows: () => true,
    projects: () => projects,
  }, (write) => saveChange(write, refresh));
  return {
    element: el('div', {}, current, panel.element, recent, openProjects),
    show({ on: shown, records }) {
      const today = localDate();
      on = shown;
      projects = projectList(records);
      showKinds(kind, kindField, on);
      showProjects();

      const running = runningSession();
      if (running) {
        const soFar = Math.max(0, sessionMinutes({ startedAt: running.startedAt, endedAt: new Date().toISOString() }));
        current.replaceChildren(el('h2', {}, 'Running session'),
          el('p', {}, `${projectName(projects, running.project) ?? kindTitle[running.tracker]}, ${lengthText(soFar)} so far`));
      } else {
        current.replaceChildren(el('h2', {}, 'Session'));
      }
      panel.render();

      const items = sessionList(records, today).slice(0, RECENT_ITEMS);
      recent.replaceChildren(el('h2', {}, 'Recent'), items.length
        ? el('ul', { className: 'due-items' }, ...items.map((item) =>
          el('li', {}, datedText(item, today, projectName(projects, item.entry?.value.project)))))
        : note('No sessions yet.'));
      const open = projects.filter(({ away }) => !away);
      openProjects.replaceChildren(...(open.length ? [
        el('h2', {}, 'Projects'),
        el('ul', { className: 'due-items' }, ...open.map((item) => el('li', {}, projectLink(item)))),
      ] : []));
    },
  };
}

function projectsView(refresh) {
  const heading = el('h2', { tabIndex: -1 }, 'Projects');
  const list = el('ul', { className: 'due-items' });
  const empty = note('No current projects.');
  const awayList = el('ul', { className: 'due-items' });
  const away = el('details', {}, el('summary', {}, 'Put away'), awayList);
  const kind = kindSelect();
  const kindField = field('Type', kind);
  const add = nameForm({
    limit: PROJECT_NAME_LIMIT,
    fields: [kindField],
    buttons: [el('button', { type: 'submit', 'aria-label': 'Add project' }, 'Add')],
  }, async (name, form) => {
    const saved = await saveChange(() => saveProject({ name, tracker: kind.value }), refresh);
    if (saved && form.querySelector('input').value === name) form.reset();
  });

  return {
    element: el('div', {}, heading, list, empty,
      el('details', {}, el('summary', { 'aria-label': 'Add a project' }, 'Add'), add), away),
    show({ on, records }) {
      const today = localDate();
      const projects = projectList(records);
      const open = projects.filter((project) => !project.away);
      const closed = projects.filter((project) => project.away);
      showKinds(kind, kindField, on);
      const rows = (items) => items.map((project) => {
        const { minutes, last } = projectFacts(records, project.id, today);
        const details = [
          on.length > 1 && kindTitle[project.tracker],
          last ? `${lengthText(minutes)} in total, last ${fullDate(last)}` : 'No sessions yet',
        ];
        return {
          key: project.id,
          signature: JSON.stringify([project.name, details]),
          build: () => lineItem(projectLink(project), ...details),
        };
      });
      empty.hidden = open.length > 0;
      away.hidden = !closed.length;
      reconcile(list, rows(open), heading);
      reconcile(awayList, rows(closed), heading);
    },
  };
}

function sessionForm({ entry, save, cancel }) {
  const today = localDate();
  const saved = entry?.value;
  const at = saved && { start: wallClock(saved.startedAt), end: wallClock(saved.endedAt) };
  const kind = kindSelect();
  const kindField = field('Type', kind);
  if (saved) kind.value = saved.tracker;
  const date = el('input', { type: 'date', min: EARLIEST_DATE, max: today, defaultValue: at?.end.date ?? today });
  const start = el('input', { type: 'time', defaultValue: at?.start.time ?? '' });
  const end = el('input', { type: 'time', defaultValue: at?.end.time ?? '' });
  const project = el('select', {});
  const projectField = field('Project', project);
  const text = el('input', { type: 'text', maxLength: SESSION_NOTE_LIMIT, autocomplete: 'off', defaultValue: saved?.note ?? '' });
  const form = el('form', { className: 'due-form', noValidate: true },
    ...(entry ? [] : [kindField]),
    field('Date it ended', date),
    el('div', { className: 'pair' }, field('Start time', start), field('End time', end)),
    projectField,
    field('Note (optional)', text),
    el('div', { className: 'actions' },
      el('button', { type: 'submit' }, entry ? 'Save' : 'Add'),
      ...(cancel ? [button('Cancel', cancel)] : [])));

  let projects = [];
  const showProjects = (chosen) => {
    const offered = fillProjects(project, projects, kind.value, chosen, saved?.project);
    projectField.hidden = !offered;
  };
  kind.onchange = () => showProjects();

  let shown = [];
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!(date.value >= EARLIEST_DATE)) return say('Choose the date it ended.');
    if (!start.value || !end.value) return say('Enter both times.');
    const times = sleepFromTimes(date.value, start.value, end.value,
      saved && { startedAt: saved.startedAt, wokeAt: saved.endedAt });
    const session = {
      tracker: kind.value, startedAt: times.startedAt, endedAt: times.wokeAt, project: project.value, note: text.value,
    };
    saving = true;
    if (await save(session) && !entry) {
      form.reset();
      showKinds(kind, kindField, shown);
      showProjects('');
    }
    saving = false;
  };

  return {
    element: form,
    update(on, list) {
      shown = on;
      projects = list;
      if (!entry) showKinds(kind, kindField, on);
      showProjects(project.options.length ? project.value : saved?.project ?? '');
    },
  };
}

function historyRow(item, { on, projects, today }, refresh) {
  const { entry } = item;
  const text = datedText(item, today, projectName(projects, entry?.value.project));
  const element = el('li', {});
  if (!entry) {
    element.append(text);
    return element;
  }
  const showText = () => {
    const edit = button('Edit', showForm, { 'aria-label': `Edit session ${text}` });
    element.replaceChildren(el('span', {}, text),
      ...(entry.value.note ? [el('span', { className: 'detail' }, entry.value.note)] : []),
      el('div', { className: 'actions' }, edit, twoStep({
        action: `remove session ${entry.id}`, trigger: 'Remove', confirm: 'Remove', question: 'Remove this session?',
        className: 'remove', 'aria-label': `Remove session ${text}`,
        run: () => saveChange(() => removeSession(entry), refresh),
      })));
    return edit;
  };
  function showForm() {
    const cancel = () => {
      say('');
      showText().focus();
    };
    const save = async (session) => {
      const done = await saveChange(() => saveSession(session, entry), refresh);
      // A save that changes nothing shown leaves the row in place, so the form has to close itself.
      if (done && element.isConnected) cancel();
      return done;
    };
    const form = sessionForm({ entry, save, cancel });
    form.update(on, projects);
    element.replaceChildren(form.element);
    element.querySelector('input').focus();
  }
  showText();
  return element;
}

function historyView(refresh) {
  const heading = el('h2', { tabIndex: -1 }, 'All sessions');
  const list = el('ul', { className: 'due-items' });
  const empty = note('No sessions yet.');
  const add = sessionForm({ save: (session) => saveChange(() => saveSession(session), refresh) });
  return {
    element: el('div', {}, el('details', {}, el('summary', {}, 'Add a session'), add.element), heading, empty, list),
    show({ on, records }) {
      const today = localDate();
      const projects = projectList(records);
      const items = sessionList(records, today);
      add.update(on, projects);
      empty.hidden = items.length > 0;
      reconcile(list, items.map((item) => ({
        key: itemKey(item),
        signature: JSON.stringify([today, item, projectName(projects, item.entry?.value.project)]),
        build: () => historyRow(item, { on, projects, today }, refresh),
      })), heading);
    },
  };
}

function trackerBlock(tracker, records, today) {
  const { thisMonth, lastMonth } = monthTime(records, tracker.id, today);
  const weekdays = usualWeekdays(readingsOf(records, tracker.id, today), today);
  const time = (minutes) => (minutes ? lengthText(minutes) : 'none');
  return [
    el('h2', {}, kindTitle[tracker.id]),
    el('p', { className: 'hint' }, tracker.id === 'learning' ? 'Time counts each day’s total.' : 'Time counts timed sessions only.'),
    factList([['This month', time(thisMonth)], ['Last month', time(lastMonth)]]),
    el('h2', {}, `Usual ${KIND_WORDS[tracker.id]} days`),
    weekdays
      ? el('p', {}, weekdaysText(weekdays) || 'No usual days')
      : note('Usual days appear after 4 weeks of readings.'),
  ];
}

function patternsView() {
  const element = el('div', {});
  return {
    element,
    show({ on, records }) {
      const today = localDate();
      const rows = projectTime(records, today);
      const usual = usualSessionMinutes(records, today);
      const time = (minutes) => (minutes ? lengthText(minutes) : 'none');
      element.replaceChildren(
        ...INTEREST_TRACKERS.filter(({ id }) => on.includes(id)).flatMap((tracker) => trackerBlock(tracker, records, today)),
        el('h2', {}, 'Time by project'),
        rows.length
          ? table(['Project', 'This month', 'Last month'],
            rows.map(({ name, thisMonth, lastMonth }) => [name, time(thisMonth), time(lastMonth)]))
          : note('No timed sessions this month or last.'),
        el('h2', {}, 'Usual session length'),
        usual === null
          ? note(`Needs ${USUAL_LENGTH_SESSIONS} timed sessions in 8 weeks.`)
          : el('p', {}, `${lengthText(usual)}, last 8 weeks`));
    },
  };
}

function projectView(itemId, refresh) {
  let project;
  const title = el('h2', { className: 'person-name' });
  const edit = button('Edit', showForm);
  const away = button('Put away', () => {
    if (!isRepeatTap('put away project')) saveChange(() => putProjectAway(project.id, !project.away), refresh);
  });
  const remove = twoStep({
    action: 'remove project', trigger: 'Remove', confirm: 'Remove', className: 'remove',
    question: 'Remove this project? Its sessions stay, without a project.',
    run: () => saveChange(() => removeProject(project.id), refresh),
  });
  const actions = el('div', { className: 'actions' }, edit, away, remove);
  const body = el('div', {});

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

  return {
    element: el('div', {}, title, actions, body),
    show({ records }) {
      project = projectList(records).find(({ id }) => encodeURIComponent(id) === itemId);
      if (!project) return replaceHash(`${PAGE_HASH}/projects`);
      const today = localDate();
      const { sessions, minutes } = projectFacts(records, project.id, today);
      title.textContent = project.name;
      edit.setAttribute('aria-label', `Edit ${project.name}`);
      away.textContent = project.away ? 'Bring back' : 'Put away';
      away.setAttribute('aria-label', `${away.textContent}: ${project.name}`);
      remove.querySelector('button').setAttribute('aria-label', `Remove ${project.name}`);
      body.replaceChildren(
        el('p', {}, sessions.length ? `${lengthText(minutes)} in total` : 'No sessions yet.'),
        el('ul', { className: 'due-items' }, ...sessions.map((entry) => lineItem(
          datedText({ date: entry.date, tracker: entry.value.tracker, entry }, today), entry.value.note))));
    },
  };
}

export const INTEREST_PAGES = {
  load,
  pages: [
    { path: '', label: 'Overview', view: (refresh) => onlyWhenOn(overview(refresh)) },
    { path: 'projects', label: 'Projects', view: (refresh) => onlyWhenOn(projectsView(refresh)) },
    { path: 'history', label: 'History', view: (refresh) => onlyWhenOn(historyView(refresh)) },
    { path: 'patterns', label: 'Patterns', view: () => onlyWhenOn(patternsView()) },
    { path: 'project', backPath: 'projects', itemView: (itemId, refresh) => onlyWhenOn(projectView(itemId, refresh)) },
  ],
};
