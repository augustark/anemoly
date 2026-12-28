import { localDate, shiftDay, dayLabel, dateLabel } from './trackers.js';
import { addMonths, monthStart } from './due.js';
import { weekdaysText } from './workout.js';
import { lengthText, clockTime, wallClock, sleepFromTimes, SLEEP_TIMES } from './sleep.js';
import { readingsOf, sleepDays, usualValue, usualWeekdays, weeklyDays, USUAL_WINDOW_DAYS } from './facts.js';
import { againstUsual, usualRange } from './daily.js';
import {
  INTEREST_TRACKERS, INTEREST_IDS, KIND_WORDS, PROJECT, SESSION, PROJECT_NAME_LIMIT, SESSION_NOTE_LIMIT,
  USUAL_LENGTH_SESSIONS, sessionMinutes, projectList, projectName, visibleRecords, sessionList, projectFacts,
  monthTime, projectTime, usualSessionMinutes, isTooLong, RUNNING_KEY,
} from './interests.js';
import {
  saveSession, removeSession, saveProject, runningSession, fillProjects, beginSession, finishSession,
} from './sessiontimer.js';
import { NOTE } from './notes.js';
import { projectHash, projectItems } from './projects.js';
import {
  el, button, field, note, saveChange, saveWithUndo, undoToast, isOn, guarded, withUnits, setPageAdd
} from './ui.js';
import { entriesOfTrackers, getSettings } from './store.js';
import { openSheet } from './sheet.js';
import {
  icon, section, small, latestReading, actions, mainButton, entryRows, historyByWeek, weeklyCycle, weekdayName,
  fourWeeks, usualRuler, findingLink, monthWord, findingsSection, comparedWithSleep, sinceText, draftSheet,
} from './trackerparts.js';

const PAGE_HASH = '#/tracker/interests';
const ALL_OFF = 'Hobbies and Learning are off. ';
const KIND_TITLES = { hobbies: 'Hobby', learning: 'Learning' };
const PAGE_TITLE = 'Hobbies and Interests';
const RULER_MINUTES = 2 * 60;
const TICK_MS = 15_000;
const MINUTE_MS = 60_000;
const DEFAULT_LENGTH_MINUTES = 60;
const NOT_YET = 'Not yet';

async function load() {
  const settings = await getSettings();
  const on = INTEREST_TRACKERS.filter((tracker) => isOn(tracker, settings)).map(({ id }) => id);
  const records = await entriesOfTrackers([SESSION.id, PROJECT.id, ...INTEREST_IDS]);
  const notes = await entriesOfTrackers([NOTE.id]);
  const sleep = await entriesOfTrackers(['sleep', SLEEP_TIMES.id]);
  return { on, records: visibleRecords(records, on), notes, sleep };
}

const loadOwn = () => entriesOfTrackers([SESSION.id, ...INTEREST_IDS]);

const onlyWhenOn = (view) => guarded(view, ALL_OFF);

const timeRange = ({ startedAt, endedAt }) => `${clockTime(startedAt)} to ${clockTime(endedAt)}`;
const minutesSince = (startedAt) => Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / MINUTE_MS));
const timeOrNone = (minutes) => (minutes ? lengthText(minutes) : 'none');

const datesDone = (records, today) => new Set([
  ...INTEREST_IDS.flatMap((id) => [...readingsOf(records, id, today).keys()]),
  ...sessionList(records, today).map(({ date }) => date),
]);

const recentLengths = (records, today) => {
  const earliest = shiftDay(today, -USUAL_WINDOW_DAYS);
  return sessionList(records, today).filter(({ entry, date }) => entry && date >= earliest)
    .map(({ entry }) => sessionMinutes(entry.value));
};

const itemValue = ({ entry, minutes }) => {
  if (entry) return lengthText(sessionMinutes(entry.value));
  return minutes ? lengthText(minutes) : 'Done';
};

// Adds a session, or changes `entry`.
function sessionSheet({ records, on, refresh, entry, date }) {
  const saved = entry?.value;
  const at = saved && { start: wallClock(saved.startedAt), end: wallClock(saved.endedAt) };
  const projects = projectList(records);
  const sessionOf = (draft) => {
    const times = sleepFromTimes(draft.date, draft.start, draft.end, saved && { startedAt: saved.startedAt, wokeAt: saved.endedAt });
    return {
      tracker: draft.tracker, startedAt: times.startedAt, endedAt: times.wokeAt, project: draft.project, note: draft.note,
    };
  };
  draftSheet({
    title: entry ? 'Edit a session' : 'Add a session',
    draft: {
      tracker: saved?.tracker ?? on[0],
      date: at?.end.date ?? date ?? localDate(),
      start: at?.start.time ?? wallClock(new Date(Date.now() - DEFAULT_LENGTH_MINUTES * MINUTE_MS)).time,
      end: at?.end.time ?? wallClock(new Date()).time,
      project: saved?.project ?? '',
      note: saved?.note ?? '',
    },
    rows: ({ pickDay, pickRange, change, draft }) => {
      const kind = el('select', {}, ...on.map((id) => el('option', { value: id }, KIND_TITLES[id])));
      kind.value = draft.tracker;
      kind.onchange = () => change({ tracker: kind.value, project: '' });
      const project = el('select', {});
      const offered = fillProjects(project, projects, draft.tracker, draft.project, saved?.project);
      project.onchange = () => change({ project: project.value });
      const text = el('input', { type: 'text', maxLength: SESSION_NOTE_LIMIT, autocomplete: 'off', value: draft.note });
      text.oninput = () => { draft.note = text.value; };
      return [
        ...(!entry && on.length > 1 ? [field('Type', kind)] : []),
        pickDay('Date it ended', 'date'), pickRange('Started', 'start', 'end'), pickRange('Ended', 'start', 'end', true),
        ...(offered ? [field('Project', project)] : []),
        field('Note (optional)', text),
      ];
    },
    heading: (draft) => lengthText(Math.max(0, sessionMinutes(sessionOf(draft)))),
    problem: (draft) => {
      const { startedAt, endedAt } = sessionOf(draft);
      if (Date.parse(endedAt) > Date.now()) return 'That end time is still to come.';
      if (sessionMinutes({ startedAt, endedAt }) < 1) return 'The end must be after the start.';
      return '';
    },
    save: (draft) => saveWithUndo(`${dayLabel(draft.date, localDate())} saved.`,
      () => saveSession(sessionOf(draft), entry), loadOwn, refresh),
    remove: entry && (() => saveWithUndo('Session removed.', () => removeSession(entry), loadOwn, refresh)),
  });
}

function startSession(tracker, project, refresh) {
  if (runningSession()) return;
  beginSession(tracker, project);
  refresh();
}

async function done(refresh) {
  const running = localStorage.getItem(RUNNING_KEY);
  if (!running) return;
  await saveWithUndo('Session ended.', finishSession, loadOwn, refresh,
    () => localStorage.setItem(RUNNING_KEY, running));
}

function stopWithoutSaving(refresh) {
  const running = localStorage.getItem(RUNNING_KEY);
  localStorage.removeItem(RUNNING_KEY);
  refresh();
  undoToast('Stopped. Not saved.', () => {
    localStorage.setItem(RUNNING_KEY, running);
    refresh();
  });
}

// ---------------------------------------------------------------- Overview

function ruler(records, startedAt, today) {
  const range = usualRange(recentLengths(records, today), USUAL_LENGTH_SESSIONS);
  const elapsed = minutesSince(startedAt);
  const scale = Math.ceil(Math.max(RULER_MINUTES, range?.high ?? 0, elapsed) / 60) * 60;
  const step = scale > 6 * 60 ? 180 : 60;
  return usualRuler({
    to: scale,
    ...(range && { low: range.low, high: range.high }),
    now: elapsed,
    ticks: Array.from({ length: Math.floor(scale / step) + 1 }, (_, index) => [index * step, `${(index * step) / 60} h`]),
  });
}

function runningPanel(records, running, today, refresh) {
  const name = projectName(projectList(records), running.project) ?? KIND_TITLES[running.tracker];
  const over = isTooLong({ startedAt: running.startedAt, endedAt: new Date().toISOString() });
  return el('div', { className: 'live panel' },
    el('p', { className: 'label' }, `${name} now`),
    el('p', { className: 'number' }, ...withUnits(lengthText(minutesSince(running.startedAt)))),
    el('p', { className: 'muted' }, `Since ${sinceText(running.startedAt, today)}`),
    ruler(records, running.startedAt, today),
    ...(over ? [el('p', {}, 'The session timer has run for over 24 hours. Stop it and enter the times yourself.')] : []),
    actions(...(over ? [] : [mainButton('Done', () => done(refresh), { 'aria-label': 'End session' })]),
      button('Stop without saving', () => stopWithoutSaving(refresh), { className: 'plain' })));
}

function startBlock(records, on, today, refresh) {
  const [last] = sessionList(records, today);
  const projects = projectList(records);
  const kind = el('select', {}, ...on.map((id) => el('option', { value: id }, KIND_TITLES[id])));
  const project = el('select', {});
  const projectField = field('Project', project);
  const showProjects = () => {
    projectField.hidden = !fillProjects(project, projects, kind.value);
  };
  kind.onchange = showProjects;
  showProjects();
  const usual = usualSessionMinutes(records, today);
  const minutes = last?.entry ? sessionMinutes(last.entry.value) : null;
  return [
    ...(last ? latestReading(
      `Last session, ${dayLabel(last.date, today).replace(/^(Today|Yesterday)/, (name) => name.toLowerCase())}`,
      itemValue(last),
      [KIND_TITLES[last.tracker], projectName(projects, last.entry?.value.project), last.entry && timeRange(last.entry.value)]
        .filter(Boolean).join(', '),
      minutes !== null && usual !== null && againstUsual(minutes / 60, usual / 60))
      : [el('p', { className: 'muted reading-label' }, 'No sessions yet.')]),
    ...(on.length > 1 ? [field('Type', kind)] : []),
    projectField,
    actions(mainButton('Start session', () => startSession(kind.value, project.value, refresh)),
      button('Add a session', () => sessionSheet({ records, on, refresh }))),
  ];
}

function overview(refresh) {
  const element = el('div', {});
  let ticking;
  function show({ on, records }) {
    clearInterval(ticking);
    const today = localDate();
    const running = runningSession();
    const current = running ? [runningPanel(records, running, today, refresh)] : startBlock(records, on, today, refresh);
    const days = datesDone(records, today);
    element.replaceChildren(
      ...current,
      fourWeeks(today, (date) => (date === today && running && !days.has(date) ? 'running' : days.has(date)), {
        label: 'Days with a hobby or learning',
        caption: `Filled: a day with a hobby or learning.${running ? ' Orange dot: running now.' : ''}`,
      }),
      findingLink(on, `${PAGE_HASH}/patterns`));
    if (running) {
      ticking = setInterval(() => {
        if (!element.isConnected) return clearInterval(ticking);
        current[0].querySelector('.number').replaceChildren(...withUnits(lengthText(minutesSince(running.startedAt))));
        current[0].querySelector('.long-ruler').replaceWith(ruler(records, running.startedAt, today));
      }, TICK_MS);
    }
  }
  return { element, show };
}

// ---------------------------------------------------------------- Projects

const countText = (count, word) => count > 0 && `${count} ${word}${count === 1 ? '' : 's'}`;

function projectRow(records, notes, project, today) {
  const { minutes, last } = projectFacts(records, project.id, today);
  const items = projectItems(notes, project.id);
  const detail = [KIND_TITLES[project.tracker], countText(items.open.length, 'open to-do'), countText(items.notes.length, 'note')]
    .filter(Boolean).join(', ');
  return el('li', {}, el('div', { className: 'what' },
    el('a', { className: 'open-row', href: projectHash(project.id) }, project.name), el('span', { className: 'detail' }, detail)),
  el('div', { className: 'project-time' }, ...(last ? [
    el('strong', { className: 'value' }, ...withUnits(lengthText(minutes))),
    el('span', { className: 'detail' }, `Last ${dateLabel(last, today).replace(/^(Today|Yesterday)/, (name) => name.toLowerCase())}`),
  ] : [])), icon('right', 'icon onward'));
}

function addProjectSheet(on, refresh) {
  const name = el('input', { type: 'text', maxLength: PROJECT_NAME_LIMIT, autocomplete: 'off' });
  const kind = el('select', {}, ...on.map((id) => el('option', { value: id }, KIND_TITLES[id])));
  const save = mainButton('Add', async () => {
    if (await saveChange(() => saveProject({ name: name.value, tracker: kind.value }), refresh)) dialog.close();
  }, { 'aria-label': 'Add project' });
  const dialog = openSheet({
    title: 'Add a project',
    content: [field('Name', name), ...(on.length > 1 ? [field('Type', kind)] : [])],
    actions: [save, button('Close', () => dialog.close())],
  });
  name.focus();
}

function projectsView(refresh) {
  const element = el('div', {});
  return {
    element,
    show({ on, records, notes }) {
      const today = localDate();
      const projects = projectList(records);
      const list = (own) => el('ul', { className: 'entry-rows' }, ...own.map((project) => projectRow(records, notes, project, today)));
      const open = projects.filter((project) => !project.away);
      const closed = projects.filter((project) => project.away);
      element.replaceChildren(
        open.length ? list(open) : note('No current projects.'),
        ...(closed.length ? [el('details', {}, el('summary', {}, 'Put away'), list(closed))] : []));
      setPageAdd('Add a project', () => addProjectSheet(on, refresh));
    },
  };
}

// ---------------------------------------------------------------- History

function historyView(refresh) {
  const element = el('div', {});
  return {
    element,
    show({ on, records }) {
      const today = localDate();
      const projects = projectList(records);
      const items = sessionList(records, today).map((item) => {
        const { date, tracker, entry, minutes } = item;
        const saved = entry?.value;
        const detail = [
          KIND_TITLES[tracker], saved && timeRange(saved), projectName(projects, saved?.project), saved?.note,
          !entry && (minutes ? 'No times' : 'Not timed'),
        ].filter(Boolean).join(', ');
        return {
          date, key: entry?.id ?? `${date}/${tracker}`, name: dayLabel(date, today), detail, value: itemValue(item),
          onOpen: entry && (() => sessionSheet({ records, on, refresh, entry })),
        };
      });
      const running = runningSession();
      element.replaceChildren(
        ...(running ? [entryRows([{
          name: 'Running', detail: `Since ${sinceText(running.startedAt, today)}`, value: lengthText(minutesSince(running.startedAt)),
        }])] : []),
        ...historyByWeek(items, (week) => `${week.length} ${week.length === 1 ? 'session' : 'sessions'}`, today),
        ...(items.length || running ? [] : [note('No sessions yet.')]),
        actions(button('Add a session', () => sessionSheet({ records, on, refresh }))));
    },
  };
}

// ---------------------------------------------------------------- Patterns

function usualRows(records, on, today) {
  const usual = usualSessionMinutes(records, today);
  const lastMonth = monthWord(addMonths(monthStart(today), -1));
  return [
    {
      name: 'Session length',
      value: usual === null ? NOT_YET : lengthText(usual),
      detail: usual === null ? `Needs ${USUAL_LENGTH_SESSIONS} timed sessions in 8 weeks.` : 'Last 8 weeks',
    },
    ...on.flatMap((id) => {
      const weekdays = usualWeekdays(readingsOf(records, id, today), today);
      const { thisMonth, lastMonth: before } = monthTime(records, id, today);
      let days = NOT_YET;
      if (weekdays) days = weekdaysText(weekdays) || 'No usual days';
      return [
        { name: `Usual ${KIND_WORDS[id]} days`, value: days, detail: weekdays ? '' : 'Appears after 4 weeks of readings.' },
        {
          name: `${KIND_TITLES[id]} in ${monthWord(today)}`, value: timeOrNone(thisMonth),
          detail: `${lastMonth}: ${timeOrNone(before)}. ${id === 'learning' ? 'Time counts each day’s total.' : 'Time counts timed sessions only.'}`,
        },
      ];
    }),
  ];
}

function cycle(records, today) {
  const readings = new Map([...datesDone(records, today)].sort().map((date) => [date, true]));
  const days = weeklyDays(readings, today);
  if (!days) return [note('The weekly cycle appears after 4 weeks of readings.')];
  const { values, peak, seen } = days;
  return weeklyCycle({
    statement: peak === null ? 'No weekday stands out.' : `Most on ${weekdayName(peak)}s, ${seen} of the last 8 weeks.`,
    values,
    words: (value) => `${value} of 8`,
    peak,
    caption: 'Each column: weeks with a hobby or learning on that weekday, over the last 8 weeks.',
  });
}

function patternsView() {
  const element = el('div', {});
  return {
    element,
    show({ on, records, sleep }) {
      const today = localDate();
      const byProject = projectTime(records, today);
      const lastMonth = monthWord(addMonths(monthStart(today), -1));
      const nights = sleepDays(sleep, today);
      const usualSleep = usualValue(readingsOf(sleep, 'sleep', today), today);
      const done = new Set(datesDone(records, today));
      element.replaceChildren(
        section('What is usual', entryRows(usualRows(records, on, today))),
        section('Weekly cycle', ...cycle(records, today)),
        section('Time by project', byProject.length
          ? entryRows(byProject.map(({ name, thisMonth, lastMonth: before }) =>
            ({ name, value: timeOrNone(thisMonth), detail: `${lastMonth}: ${timeOrNone(before)}` })))
          : note('No timed sessions this month or last.')),
        findingsSection(on, PAGE_TITLE),
        ...(nights.size ? [section('Compare with Sleep', ...comparedWithSleep(sleep, today,
          [{ name: 'Sleep', marked: done, what: 'a hobby or learning' }],
          usualSleep === null ? null : Math.round(usualSleep * 60)))] : []),
        small('Time by project compares this month with last month.'));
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
  ],
};
