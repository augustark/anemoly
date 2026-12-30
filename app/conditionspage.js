import { localDate } from './trackers.js';
import { READABLE, latestReading } from './conditions.js';
import { SLEEP_STARTED_KEY, clockTime, lengthText } from './sleep.js';
import { FASTING_STARTED_KEY, startText } from './fasting.js';
import { WORKOUT, unfinishedWorkout } from './workout.js';
import { PROJECT, projectList } from './interests.js';
import { runningText } from './sessiontimer.js';
import { byId, el, enqueue, isOn, withUnits } from './ui.js';
import { section } from './trackerparts.js';
import { entriesOfTrackers, getSettings } from './store.js';
import { withHabits } from './habits.js';
import { entriesWithHabits } from './habitactions.js';
import { trackerName } from './trackerpage.js';

const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";

const linked = (text, href) => el('a', { href }, text);

function latestRow(name, value, when, before) {
  return el('li', {},
    el('div', { className: 'what' }, el('span', {}, name), el('span', { className: 'detail' }, when)),
    el('span', { className: 'value' }, ...withUnits(value)),
    ...(before ? [el('span', { className: 'detail before' }, before)] : []));
}

const latestList = (rows) => el('ul', { className: 'entry-rows readings-list' }, ...rows);

export function runningNow(records) {
  const sleepStartedAt = localStorage.getItem(SLEEP_STARTED_KEY);
  const fastStartedAt = localStorage.getItem(FASTING_STARTED_KEY);
  const session = runningText(projectList(records));
  const running = [
    sleepStartedAt && latestRow(linked('Sleep', '#/log'), '', `Since ${clockTime(sleepStartedAt)}`),
    fastStartedAt && latestRow(linked('Fasting', '#/log'), '', `Since ${startText(fastStartedAt)}`),
    session && latestRow(linked('Session', '#/log'), '', session),
    unfinishedWorkout(records) && latestRow(linked('Workout', '#/workout'), '', 'Not finished yet'),
  ].filter(Boolean);
  return running.length ? [section('Running now', latestList(running))] : [];
}

const asLengths = ({ latest, previous }) => {
  const asLength = (own) => own && { ...own, text: lengthText(Math.round(parseFloat(own.text) * 60)) };
  return { latest: asLength(latest), previous: asLength(previous) };
};

async function readingRows() {
  const settings = await getSettings();
  const switchedOn = READABLE.filter((tracker) => isOn(tracker, settings));
  const { trackers, records } = withHabits(switchedOn,
    await entriesWithHabits(switchedOn.map(({ id }) => id)), settings);
  const today = localDate();
  return trackers.flatMap((tracker) => {
    const reading = latestReading(tracker, records, today);
    if (!reading) return [];
    const name = trackerName(tracker);
    const { latest, previous } = tracker.id === 'sleep' ? asLengths(reading) : reading;
    const before = previous && `Before: ${previous.text}, ${previous.when}`;
    return [{ domain: tracker.domain, row: latestRow(name, latest.text, latest.when, before) }];
  });
}

const noReadings = () => el('p', { className: 'empty' }, 'No readings yet.');

export function showConditionsPage() {
  return enqueue(async () => {
    const host = byId('insights-content');
    host.replaceChildren();
    const rows = await readingRows();
    const sections = [...Map.groupBy(rows, ({ domain }) => domain)].map(([domain, inDomain]) =>
      section(domain, latestList(inDomain.map(({ row }) => row))));
    host.append(...runningNow(await entriesOfTrackers([WORKOUT.id, PROJECT.id])), ...(sections.length ? sections : [noReadings()]));
  }, LOAD_FAILED);
}
