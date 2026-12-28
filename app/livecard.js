import { el, button, reconcile, saveChange, withUnits } from './ui.js';
import { entriesOfTrackers } from './store.js';
import { TRACKERS, localDate, shiftDay } from './trackers.js';
import { SLEEP_STARTED_KEY, lengthText, isTooLong as sleptTooLong } from './sleep.js';
import { finishSleep } from './sleeptimer.js';
import {
  FASTING, FAST_TIMES, FASTING_STARTED_KEY, USUAL_TIMES_FASTS, fastList, fastedMinutes, isTooLong as fastedTooLong,
} from './fasting.js';
import { finishFast } from './fasttimer.js';
import { PROJECT, KIND_WORDS, projectList, projectName, isTooLong as sessionTooLong } from './interests.js';
import { finishSession, runningSession } from './sessiontimer.js';
import { WORKOUT, unfinishedWorkout } from './workout.js';
import { usualRange, recentValues } from './daily.js';
import { USUAL_TIMES_NIGHTS, USUAL_WINDOW_DAYS } from './facts.js';
import { svg, icon, sinceText } from './trackerparts.js';

const TICK_MS = 15_000;
const MINUTE_MS = 60_000;
const SLEEP_RULER_MINUTES = 12 * 60;
const FAST_RULER_MINUTES = 20 * 60;
const RULER_WIDTH = 160;
const RULER_TICKS = 10;
const RULER_STEP_MINUTES = 4 * 60;
const CONTOURS = 'M-10 150C60 128 95 158 160 132S270 92 340 118M-10 126C62 104 100 134 165 108S265 70 340 94M-10 102C70 80 105 110 170 84S260 46 340 70M-10 78C75 56 110 86 175 60S255 22 340 46M-10 54C80 32 115 62 180 36S250-2 340 22';

const sleep = TRACKERS.find(({ id }) => id === 'sleep');
const minutesSince = (startedAt) => Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / MINUTE_MS));

function cardRuler(minutes, range, minimum) {
  const scale = Math.ceil(Math.max(minimum, range?.high ?? 0) / RULER_STEP_MINUTES) * RULER_STEP_MINUTES;
  const x = (value) => Math.min(1, value / scale) * RULER_WIDTH;
  const usual = range ? `Your usual: ${lengthText(Math.round(range.low))} to ${lengthText(Math.round(range.high))}.` : '';
  return svg('svg', {
    viewBox: `0 0 ${RULER_WIDTH} 40`, class: 'card-ruler', role: 'img',
    'aria-label': `${lengthText(minutes)} of a ${scale / 60} h ruler. ${usual}`,
  },
  svg('path', { class: 'marks', d: Array.from({ length: RULER_TICKS + 1 }, (_, index) => `M${(index * RULER_WIDTH) / RULER_TICKS} 10v8`).join('') }),
  svg('path', { class: 'base', d: `M0 14H${RULER_WIDTH}` }),
  svg('path', { class: 'progress', d: `M0 14H${x(minutes)}` }),
  ...(range ? [
    svg('rect', { class: 'usual-box', x: x(range.low), y: 6, width: x(range.high) - x(range.low), height: 16, rx: 3 }),
    svg('text', { class: 'usual-text', x: Math.min(RULER_WIDTH - 34, Math.max(24, x((range.low + range.high) / 2))), y: 36, 'text-anchor': 'middle' }, 'Usual'),
  ] : []),
  svg('circle', { cx: x(minutes), cy: 14, r: 5 }),
  svg('text', { x: 0, y: 36 }, '0'),
  svg('text', { x: RULER_WIDTH, y: 36, 'text-anchor': 'end' }, String(scale / 60)));
}

function paint(card) {
  const minutes = minutesSince(card.dataset.since);
  card.querySelector('.number').replaceChildren(...withUnits(lengthText(minutes)));
  card.querySelector('.card-ruler')?.replaceWith(cardRuler(minutes, card.range, card.scale));
}

setInterval(() => document.querySelectorAll('.live[data-since]').forEach(paint), TICK_MS);

// Each thing running now, with the usual length where there are enough readings.
function running(records) {
  const today = localDate();
  const projects = projectList(records);
  const found = [];
  const now = new Date().toISOString();
  const sleptAt = localStorage.getItem(SLEEP_STARTED_KEY);
  if (sleptAt) {
    const range = usualRange(recentValues(records, 'sleep', today).map((hours) => hours * 60), USUAL_TIMES_NIGHTS);
    found.push({ id: 'sleep', name: 'Sleep', icon: 'moon', href: '#/tracker/sleep', startedAt: sleptAt, range, scale: SLEEP_RULER_MINUTES,
      over: sleptTooLong({ startedAt: sleptAt, wokeAt: now }), done: 'Done sleeping', finish: () => finishSleep(sleep) });
  }
  const fastedAt = localStorage.getItem(FASTING_STARTED_KEY);
  if (fastedAt) {
    const earliest = shiftDay(today, -USUAL_WINDOW_DAYS);
    const lengths = fastList(records, today).filter(({ date, entry }) => entry && date >= earliest)
      .map(({ entry }) => fastedMinutes(entry.value));
    found.push({ id: FASTING.id, name: 'Fasting', icon: 'hourglass', href: '#/tracker/fasting', startedAt: fastedAt,
      range: usualRange(lengths, USUAL_TIMES_FASTS), scale: FAST_RULER_MINUTES,
      over: fastedTooLong({ startedAt: fastedAt, endedAt: now }), done: 'End fast', finish: finishFast });
  }
  const session = runningSession();
  if (session) {
    found.push({ id: 'session', name: projectName(projects, session.project) ?? KIND_WORDS[session.tracker], icon: 'hourglass-line',
      href: '#/tracker/interests', startedAt: session.startedAt,
      over: sessionTooLong({ startedAt: session.startedAt, endedAt: now }), done: 'End session', finish: finishSession });
  }
  const workout = unfinishedWorkout(records);
  if (workout) {
    found.push({ id: 'workout', name: workout.value.planName ?? 'Workout', icon: 'side-training', href: '#/workout',
      startedAt: workout.value.startedAt });
  }
  return found;
}

function card({ name, icon: symbol, href, startedAt, range, scale, over, done, finish }, save) {
  let foot = el('a', { className: 'button', href }, 'Continue');
  if (finish && !over) {
    foot = button('Done', async () => {
      foot.disabled = true;
      await save(finish);
      foot.disabled = false;
    }, { className: 'button', 'aria-label': done });
  } else if (over) foot = el('p', { className: 'since' }, 'Running too long. Open it to stop it.');
  const element = el('li', { className: 'live older-live', 'data-since': startedAt },
    svg('svg', { class: 'contours', viewBox: '0 0 324 170', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, svg('path', { d: CONTOURS })),
    el('a', { href, className: 'open-card' }, icon(symbol), name),
    el('p', { className: 'number' }),
    el('p', { className: 'since' }, `Since ${sinceText(startedAt)}`),
    el('div', { className: 'foot' }, ...(scale ? [cardRuler(minutesSince(startedAt), range, scale)] : [el('span', {})]), foot));
  Object.assign(element, { range, scale });
  paint(element);
  return element;
}

// onChange redraws the screen after a timer is ended here.
export function liveCards(onChange, fallback, heading) {
  const list = el('ul', { className: 'live-list' });
  const element = el('section', { className: 'live-area', hidden: true }, ...(heading ? [el('h2', {}, heading)] : []), list);
  const save = (write) => saveChange(write, onChange);
  return {
    element,
    async show() {
      const records = await entriesOfTrackers(['sleep', FASTING.id, FAST_TIMES.id, PROJECT.id, WORKOUT.id]);
      const items = running(records);
      reconcile(list, items.map((item) => ({
        key: item.id,
        signature: JSON.stringify([item.startedAt, item.name, item.range, item.over]),
        build: () => card(item, save),
      })), fallback);
      element.hidden = !items.length;
    },
  };
}
