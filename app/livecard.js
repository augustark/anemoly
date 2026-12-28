import { el, enqueue, reconcile } from './ui.js';
import { entriesOfTrackers } from './store.js';
import { TRACKERS, localDate, shiftDay } from './trackers.js';
import { SLEEP_STARTED_KEY, lengthText, clockTime } from './sleep.js';
import { sleepTimer } from './sleeptimer.js';
import { FASTING, FAST_TIMES, FASTING_STARTED_KEY, USUAL_TIMES_FASTS, fastList, fastedMinutes, startText } from './fasting.js';
import { fastTimer } from './fasttimer.js';
import { PROJECT, KIND_WORDS, projectList, projectName } from './interests.js';
import { sessionPanel, runningSession } from './sessiontimer.js';
import { WORKOUT, unfinishedWorkout } from './workout.js';
import { usualRange, recentValues } from './daily.js';
import { USUAL_TIMES_NIGHTS, USUAL_WINDOW_DAYS } from './facts.js';

const SAVE_FAILED = "Couldn't save that reading. Try again.";
const TICK_MS = 15_000;
const MINUTE_MS = 60_000;
const SLEEP_RULER_MINUTES = 12 * 60;
const FAST_RULER_MINUTES = 20 * 60;

const tracker = (id) => TRACKERS.find((candidate) => candidate.id === id);

const minutesSince = (startedAt) => Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / MINUTE_MS));

const percent = (minutes, scale) => `${Math.min(100, (minutes / scale) * 100)}%`;

function paint(card) {
  const minutes = minutesSince(card.dataset.since);
  card.querySelector('.live-number').textContent = lengthText(minutes);
  const ruler = card.querySelector('.ruler');
  if (!ruler) return;
  const scale = Number(ruler.dataset.scale);
  ruler.style.setProperty('--now', percent(minutes, scale));
  ruler.querySelector('.ruler-track').setAttribute('aria-label',
    `${lengthText(minutes)}. ${ruler.dataset.usual}`);
}

setInterval(() => document.querySelectorAll('.live[data-since]').forEach(paint), TICK_MS);

function ruler({ low, high }, minimum) {
  const scale = Math.max(minimum, Math.ceil(high / 60 / 4) * 4 * 60);
  const element = el('div', { className: 'ruler', 'data-scale': String(scale), 'data-usual': `Your usual: ${lengthText(Math.round(low))} to ${lengthText(Math.round(high))}` },
    el('div', { className: 'ruler-track', role: 'img' }, el('span', { className: 'ruler-fill' }), el('span', { className: 'ruler-usual' }), el('span', { className: 'ruler-now' })),
    el('div', { className: 'ruler-ends', 'aria-hidden': 'true' }, el('span', {}, '0'), el('b', {}, 'Usual'), el('span', {}, String(scale / 60))));
  element.style.setProperty('--low', percent(low, scale));
  element.style.setProperty('--high', percent(high, scale));
  return element;
}

// Each thing running now, with the usual length where there are enough readings.
function running(records, save) {
  const today = localDate();
  const projects = projectList(records);
  const found = [];
  const sleptAt = localStorage.getItem(SLEEP_STARTED_KEY);
  if (sleptAt) {
    const range = usualRange(recentValues(records, 'sleep', today).map((hours) => hours * 60), USUAL_TIMES_NIGHTS);
    found.push({ id: 'sleep', name: 'Sleep', href: '#/tracker/sleep', startedAt: sleptAt, since: clockTime(sleptAt),
      range, scale: SLEEP_RULER_MINUTES, timer: () => sleepTimer(tracker('sleep'), save) });
  }
  const fastedAt = localStorage.getItem(FASTING_STARTED_KEY);
  if (fastedAt) {
    const earliest = shiftDay(today, -USUAL_WINDOW_DAYS);
    const lengths = fastList(records, today).filter(({ date, entry }) => entry && date >= earliest)
      .map(({ entry }) => fastedMinutes(entry.value));
    found.push({ id: FASTING.id, name: 'Fasting', href: '#/tracker/fasting', startedAt: fastedAt, since: startText(fastedAt),
      range: usualRange(lengths, USUAL_TIMES_FASTS), scale: FAST_RULER_MINUTES, timer: () => fastTimer(save) });
  }
  const session = runningSession();
  if (session) {
    found.push({ id: 'session', name: projectName(projects, session.project) ?? KIND_WORDS[session.tracker], href: '#/tracker/interests',
      startedAt: session.startedAt, since: startText(session.startedAt),
      timer: () => sessionPanel({ startFields: [], choice: () => [], shows: () => true, projects: () => projects }, save) });
  }
  const workout = unfinishedWorkout(records);
  if (workout) {
    found.push({ id: 'workout', name: workout.value.planName ?? 'Workout', href: '#/workout', startedAt: workout.value.startedAt,
      since: startText(workout.value.startedAt) });
  }
  return found;
}

function card({ name, href, startedAt, since, range, scale, timer }) {
  const made = timer?.();
  const element = el('li', { className: 'live', 'data-since': startedAt },
    el('a', { href, className: 'live-name' }, name),
    el('p', { className: 'live-number' }),
    ...(made ? [made.element] : [el('p', {}, `Since ${since}`), el('a', { className: 'button wake', href }, 'Continue')]),
    ...(range ? [ruler(range, scale)] : []));
  made?.render();
  paint(element);
  return element;
}

// onChange redraws the screen after a timer is ended or cancelled here.
export function liveCards(onChange, fallback, heading) {
  const list = el('ul', { className: 'live-list' });
  const element = el('section', { className: 'live-area', hidden: true }, ...(heading ? [el('h2', {}, heading)] : []), list);
  const save = async (write) => {
    await enqueue(write, SAVE_FAILED);
    await onChange();
  };
  return {
    element,
    async show() {
      const records = await entriesOfTrackers(['sleep', FASTING.id, FAST_TIMES.id, PROJECT.id, WORKOUT.id]);
      const items = running(records, save);
      reconcile(list, items.map((item) => ({
        key: item.id,
        signature: JSON.stringify([item.startedAt, item.name, item.range]),
        build: () => card(item),
      })), fallback);
      element.hidden = !items.length;
    },
  };
}
