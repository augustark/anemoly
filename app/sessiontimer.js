import {
  INTEREST_IDS, KIND_WORDS, PROJECT, SESSION, RUNNING_KEY, readRunning, projectName, isTooShort, isTooLong,
  planSaveSession, planFinishSession, planRemoveSession, planTapDay, planProject, planAway, planRemoveProject,
} from './interests.js';
import { localDate } from './trackers.js';
import { startText } from './fasting.js';
import { changeTrackers } from './store.js';
import { el } from './ui.js';
import { timer } from './timer.js';

// Resolves to why nothing was written, if so.
async function change(plan) {
  let problem;
  await changeTrackers([SESSION.id, PROJECT.id, ...INTEREST_IDS], (records) => {
    const planned = plan(records);
    problem = planned.problem ?? planned.error;
    return planned.writes ?? [];
  });
  return problem;
}

export const saveSession = (session, entry) =>
  change((records) => planSaveSession(records, session, { id: entry?.id, newId: crypto.randomUUID() }));

export const removeSession = (entry) => change((records) => planRemoveSession(records, entry.id));

export const tapHobbyDay = (date) => change((records) => planTapDay(records, date));

export const saveProject = (project) =>
  change((records) => planProject(records, project, localDate(), crypto.randomUUID()));

export const putProjectAway = (id, away) => change((records) => ({ writes: planAway(records, id, away) }));

export const removeProject = (id) => change((records) => ({ writes: planRemoveProject(records, id) }));

export const runningSession = () => readRunning(localStorage.getItem(RUNNING_KEY));

export function beginSession(tracker, project) {
  if (runningSession()) return;
  const running = { startedAt: new Date().toISOString(), tracker, ...(project && { project }) };
  localStorage.setItem(RUNNING_KEY, JSON.stringify(running));
}

export async function finishSession() {
  const running = runningSession();
  if (!running) return;
  const session = { ...running, endedAt: new Date().toISOString() };
  // The timer can pass the limit while End is still on screen; the refresh then explains it.
  if (isTooLong(session)) return;
  if (!isTooShort(session)) {
    const problem = await change((records) => planFinishSession(records, session, { newId: crypto.randomUUID() }));
    if (problem) return problem;
  }
  localStorage.removeItem(RUNNING_KEY);
}

// The unknown project of a saved session is carried by "No project", so it is kept unless the choice changes.
export function fillProjects(select, projects, tracker, chosen = select.value, saved = undefined) {
  const offered = projects.filter((project) => project.tracker === tracker && (!project.away || project.id === chosen));
  const none = saved && !projects.some(({ id }) => id === saved) ? saved : '';
  select.replaceChildren(el('option', { value: none }, 'No project'),
    ...offered.map(({ id, name }) => el('option', { value: id }, name)));
  select.value = offered.some(({ id }) => id === chosen) ? chosen : none;
  return offered.length > 0;
}

// choice gives [tracker, project] for Start; shows says whether a running tracker's controls belong here.
export function sessionPanel({ startLabel, startFields, choice, shows, projects }, save) {
  const panel = timer({
    action: 'session-timer',
    startKey: RUNNING_KEY,
    startLabel,
    startFields,
    startedAtOf: () => runningSession()?.startedAt,
    begin: () => beginSession(...choice()),
    cancel: { action: 'cancel-session', question: 'Stop without saving this session?', label: 'Cancel session' },
    sinceText: (startedAt) => [startText(startedAt), projectName(projects(), runningSession()?.project)]
      .filter(Boolean).join(', '),
    isOver: (startedAt, now) => isTooLong({ startedAt, endedAt: now }),
    overNote: 'The session timer has run for over 24 hours. Cancel it and enter the times yourself.',
    done: { text: 'End', 'aria-label': 'End session' },
    finish: finishSession,
  }, save);
  return {
    element: panel.element,
    render() {
      const running = runningSession();
      if (!running || shows(running.tracker)) return panel.render();
      panel.element.replaceChildren(el('p', { className: 'sleep-note' }, 'Another session is running.'));
    },
  };
}

export const runningText = (projects) => {
  const running = runningSession();
  return running && `Session timer, ${projectName(projects, running.project) ?? KIND_WORDS[running.tracker]}, since ${startText(running.startedAt)}`;
};
