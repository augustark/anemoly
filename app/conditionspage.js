import { localDate } from './trackers.js';
import { READABLE, latestReading } from './conditions.js';
import { SLEEP_STARTED_KEY, clockTime } from './sleep.js';
import { FASTING_STARTED_KEY, startText } from './fasting.js';
import { WORKOUT, unfinishedWorkout } from './workout.js';
import { PROJECT, projectList } from './interests.js';
import { runningText } from './sessiontimer.js';
import { byId, el, enqueue, isOn } from './ui.js';
import { entriesOfTrackers, getSettings } from './store.js';
import { withHabits } from './habits.js';
import { entriesWithHabits } from './habitactions.js';
import { trackerName } from './trackerpage.js';

const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";

function runningNow(records) {
  const sleepStartedAt = localStorage.getItem(SLEEP_STARTED_KEY);
  const fastStartedAt = localStorage.getItem(FASTING_STARTED_KEY);
  const session = runningText(projectList(records));
  const running = [
    sleepStartedAt && el('a', { href: '#/' }, `Sleep timer, since ${clockTime(sleepStartedAt)}`),
    fastStartedAt && el('a', { href: '#/' }, `Fast timer, since ${startText(fastStartedAt)}`),
    session && el('a', { href: '#/' }, session),
    unfinishedWorkout(records) && el('a', { href: '#/workout' }, 'Workout, not finished yet'),
  ].filter(Boolean);
  if (!running.length) return [];
  return [el('section', {}, el('h2', {}, 'Running now'), el('ul', {}, ...running.map((link) => el('li', {}, link))))];
}

function readingRow(name, { latest, previous }) {
  return el('li', {},
    el('div', { className: 'latest' },
      el('span', { className: 'item-name' }, name),
      el('span', {}, latest.text)),
    el('span', { className: 'detail' }, latest.when),
    ...(previous ? [el('span', { className: 'detail' }, `Before: ${previous.text}, ${previous.when}`)] : []));
}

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
    return [{ domain: tracker.domain, row: readingRow(name, reading) }];
  });
}

const readingList = (rows) => el('ul', { className: 'due-items' }, ...rows.map(({ row }) => row));

const noReadings = () => el('p', { className: 'empty' }, 'No readings yet.');

export async function fillLatest() {
  const rows = await readingRows();
  byId('latest-content').replaceChildren(rows.length ? readingList(rows) : noReadings());
}

export function showConditionsPage() {
  return enqueue(async () => {
    const host = byId('conditions-content');
    host.replaceChildren();
    const rows = await readingRows();
    const sections = [...Map.groupBy(rows, ({ domain }) => domain)].map(([domain, inDomain]) =>
      el('section', {}, el('h2', {}, domain), readingList(inDomain)));
    host.append(...runningNow(await entriesOfTrackers([WORKOUT.id, PROJECT.id])), ...(sections.length ? sections : [noReadings()]));
  }, LOAD_FAILED);
}
