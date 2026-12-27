import { TRACKERS, localDate, shiftDay, dateLabel } from './trackers.js';
import { addMonths, monthStart } from './due.js';
import { median } from './charts.js';
import { clockTime, lengthText } from './sleep.js';
import { USUAL_WINDOW_DAYS, readingsOf } from './facts.js';

export const INTEREST_TRACKERS = ['hobbies', 'learning'].map((id) => TRACKERS.find((tracker) => tracker.id === id));
export const INTEREST_IDS = INTEREST_TRACKERS.map(({ id }) => id);
export const KIND_WORDS = { hobbies: 'hobby', learning: 'learning' };
export const PROJECT = { id: 'project', label: 'Project', type: 'project', multiple: true };
export const SESSION = { id: 'session', label: 'Session', type: 'session', multiple: true };
export const RUNNING_KEY = 'anemoly.session';
export const PROJECT_NAME_LIMIT = 40;
export const SESSION_NOTE_LIMIT = 500;
export const USUAL_LENGTH_SESSIONS = 3;

const MINUTE_MS = 60_000;
const LONGEST_HOURS = 24;
const TIMED_DAY = 'This day has a timed session. Remove that first.';

export const sessionMinutes = ({ startedAt, endedAt }) =>
  Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / MINUTE_MS);

export const isTooShort = (session) => sessionMinutes(session) < 1;

export const isTooLong = (session) => sessionMinutes(session) > LONGEST_HOURS * 60;

export const isSession = (session) => !isTooShort(session) && !isTooLong(session);

export function readRunning(text) {
  try {
    const { startedAt, tracker, project } = JSON.parse(text);
    if (Number.isNaN(Date.parse(startedAt)) || typeof startedAt !== 'string' || !INTEREST_IDS.includes(tracker)) return null;
    return { startedAt, tracker, ...(typeof project === 'string' && project && { project }) };
  } catch {
    return null;
  }
}

const liveOf = (records, trackerId) => records.filter((record) => record.trackerId === trackerId && !record.deleted);

const removed = (record) => ({ ...record, value: null, deleted: true });

export const projectList = (records) => liveOf(records, PROJECT.id)
  .map(({ id, value }) => ({ id, ...value }))
  .sort((a, b) => a.name.localeCompare(b.name));

export const projectName = (projects, id) => projects.find((project) => project.id === id)?.name;

export const visibleRecords = (records, trackerIds) => records.filter(({ trackerId, value }) =>
  (trackerId === SESSION.id || trackerId === PROJECT.id ? trackerIds.includes(value?.tracker) : trackerIds.includes(trackerId)));

// Without an id this adds a project; with one it renames it, and its tracker stays.
export function planProject(records, { id, name, tracker }, today, newId) {
  const projects = projectList(records);
  const previous = liveOf(records, PROJECT.id).find((record) => record.id === id);
  if (id && !previous) return { writes: [] };
  const trimmed = name.trim();
  if (!trimmed) return { error: 'Enter a name.' };
  if (trimmed.length > PROJECT_NAME_LIMIT) return { error: `Use at most ${PROJECT_NAME_LIMIT} characters.` };
  const taken = projects.find((other) => other.id !== id && other.name.toLowerCase() === trimmed.toLowerCase());
  if (taken) return { error: `There is already a project called ${taken.name}.` };
  // A project for anything else has no tracker, and so no sessions.
  if (!previous && tracker && !INTEREST_IDS.includes(tracker)) return { error: 'Choose hobby or learning.' };
  const value = previous ? { ...previous.value, name: trimmed } : { name: trimmed, ...(tracker && { tracker }) };
  return { writes: [{ id: id ?? newId, trackerId: PROJECT.id, date: previous?.date ?? today, value }] };
}

export const planAway = (records, id, away) => liveOf(records, PROJECT.id)
  .filter((record) => record.id === id)
  .map((record) => {
    const { away: _, ...value } = record.value;
    return { ...record, value: { ...value, ...(away && { away }) } };
  });

export const planRemoveProject = (records, id) => liveOf(records, PROJECT.id)
  .filter((record) => record.id === id)
  .map(removed);

export const sessionText = (session, project) =>
  [`${clockTime(session.startedAt)} to ${clockTime(session.endedAt)}`, lengthText(sessionMinutes(session)), project]
    .filter(Boolean).join(', ');

export const datedText = ({ date, tracker, entry, minutes }, today, project) => {
  const untimed = minutes ? `${lengthText(minutes)} without times` : 'not timed';
  return `${dateLabel(date, today)}, ${KIND_WORDS[tracker]}, ${entry ? sessionText(entry.value, project) : untimed}`;
};

const overlaps = (a, b) =>
  Date.parse(a.startedAt) < Date.parse(b.endedAt) && Date.parse(b.startedAt) < Date.parse(a.endedAt);

function sessionProblem(session, { others, projects, previous, now }) {
  if (Date.parse(session.endedAt) > now) return 'That end time is still to come.';
  if (isTooShort(session)) return 'The end must be after the start.';
  if (isTooLong(session)) return `A session can be at most ${LONGEST_HOURS} hours long.`;
  if (session.note?.length > SESSION_NOTE_LIMIT) return `Use at most ${SESSION_NOTE_LIMIT} characters for the note.`;
  const { project } = session;
  if (project && project !== previous?.value.project
    && !projects.some(({ id, tracker }) => id === project && tracker === session.tracker)) {
    return 'That project is not there any more. Choose another.';
  }
  const clash = others.find(({ value }) => overlaps(value, session));
  return clash && `That overlaps another session, ${
    datedText({ date: clash.date, tracker: clash.value.tracker, entry: clash }, localDate(new Date(now)),
      projectName(projects, clash.value.project))}.`;
}

// Hobbies are done or not; learning keeps a total of minutes, so hand-typed minutes stay as the difference.
function dayWrites(records, tracker, date, difference, hasSessions) {
  const reading = liveOf(records, tracker).find((record) => record.date === date);
  const written = (value) => ({ id: `${date}/${tracker}`, trackerId: tracker, date, value });
  if (tracker === 'hobbies') {
    if (hasSessions) return reading ? [] : [written(true)];
    return reading ? [removed(reading)] : [];
  }
  const before = reading?.value ?? 0;
  const total = Math.max(0, before + difference);
  if (!total && !hasSessions) return reading ? [removed(reading)] : [];
  return total === before ? [] : [written(total)];
}

const hasSessionOn = (sessions, tracker, date) =>
  sessions.some((record) => record.date === date && record.value.tracker === tracker);

const cleanSession = ({ tracker, startedAt, endedAt, project, note }) => ({
  tracker, startedAt, endedAt, ...(project && { project }), ...(note?.trim() && { note: note.trim() }),
});

// The plans below take the records of sessions, projects and both trackers, and return what to write or why nothing is.
export function planSaveSession(records, input, { id, newId, now = Date.now() }) {
  const session = cleanSession(input);
  const sessions = liveOf(records, SESSION.id);
  const previous = sessions.find((record) => record.id === id);
  const others = sessions.filter((record) => record !== previous);
  const problem = sessionProblem(session, { others, projects: projectList(records), previous, now });
  if (problem) return { problem, writes: [] };
  const { tracker } = session;
  const date = localDate(new Date(session.endedAt));
  const moved = previous && previous.date !== date;
  const difference = sessionMinutes(session) - (previous && !moved ? sessionMinutes(previous.value) : 0);
  return {
    writes: [
      { id: id ?? newId, trackerId: SESSION.id, date, value: session },
      ...dayWrites(records, tracker, date, difference, true),
      ...(moved ? dayWrites(records, tracker, previous.date, -sessionMinutes(previous.value),
        hasSessionOn(others, tracker, previous.date)) : []),
    ],
  };
}

// The timer's project may have been removed while it ran.
export function planFinishSession(records, session, options) {
  const known = projectList(records).some(({ id, tracker }) => id === session.project && tracker === session.tracker);
  return planSaveSession(records, known ? session : { ...session, project: undefined }, options);
}

export function planRemoveSession(records, id) {
  const sessions = liveOf(records, SESSION.id);
  const entry = sessions.find((record) => record.id === id);
  if (!entry) return { writes: [] };
  const { tracker } = entry.value;
  const left = hasSessionOn(sessions.filter((record) => record !== entry), tracker, entry.date);
  return { writes: [removed(entry), ...dayWrites(records, tracker, entry.date, -sessionMinutes(entry.value), left)] };
}

export function planTapDay(records, date) {
  const reading = liveOf(records, 'hobbies').find((record) => record.date === date);
  if (reading && hasSessionOn(liveOf(records, SESSION.id), 'hobbies', date)) return { problem: TIMED_DAY, writes: [] };
  return { writes: reading ? [removed(reading)] : [{ id: `${date}/hobbies`, trackerId: 'hobbies', date, value: true }] };
}

const sessionsUpTo = (records, today) => liveOf(records, SESSION.id)
  .filter(({ date }) => date <= today)
  .sort((a, b) => Date.parse(b.value.endedAt) - Date.parse(a.value.endedAt));

const timedMinutes = (sessions) => sessions.reduce((sum, { value }) => sum + sessionMinutes(value), 0);

// Newest first: each session, and each day with time or a done mark that no session accounts for.
export function sessionList(records, today) {
  const sessions = sessionsUpTo(records, today);
  const untimed = INTEREST_IDS.flatMap((tracker) => [...readingsOf(records, tracker, today)].flatMap(([date, value]) => {
    const onDay = sessions.filter((record) => record.date === date && record.value.tracker === tracker);
    if (tracker === 'hobbies') return onDay.length ? [] : [{ date, tracker }];
    const minutes = value - timedMinutes(onDay);
    return minutes > 0 ? [{ date, tracker, minutes }] : [];
  }));
  return [...sessions.map((entry) => ({ date: entry.date, tracker: entry.value.tracker, entry })), ...untimed]
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function projectFacts(records, projectId, today) {
  const sessions = sessionsUpTo(records, today).filter(({ value }) => value.project === projectId);
  return { sessions, minutes: timedMinutes(sessions), last: sessions[0]?.date ?? null };
}

const bothMonths = (today, of) => ({ thisMonth: of(monthStart(today)), lastMonth: of(addMonths(monthStart(today), -1)) });

export const monthTime = (records, tracker, today) => bothMonths(today, (month) => {
  if (tracker === 'learning') {
    return [...readingsOf(records, tracker, today)]
      .reduce((sum, [date, value]) => (monthStart(date) === month ? sum + value : sum), 0);
  }
  return timedMinutes(sessionsUpTo(records, today)
    .filter(({ date, value }) => value.tracker === tracker && monthStart(date) === month));
});

export function projectTime(records, today) {
  const sessions = sessionsUpTo(records, today);
  const projects = projectList(records);
  const row = (name, wanted) => ({
    name,
    ...bothMonths(today, (month) =>
      timedMinutes(sessions.filter(({ date, value }) => monthStart(date) === month && wanted(value.project)))),
  });
  return [
    ...projects.map(({ id, name }) => row(name, (project) => project === id)),
    row('No project', (project) => !projects.some(({ id }) => id === project)),
  ].filter(({ thisMonth, lastMonth }) => thisMonth || lastMonth);
}

export function usualSessionMinutes(records, today) {
  const earliest = shiftDay(today, -USUAL_WINDOW_DAYS);
  const lengths = sessionsUpTo(records, today)
    .filter(({ date }) => date >= earliest)
    .map(({ value }) => sessionMinutes(value));
  return lengths.length < USUAL_LENGTH_SESSIONS ? null : Math.round(median(lengths));
}
