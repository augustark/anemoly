import { localDate, shiftDay, dateLabel } from './trackers.js';
import { dayAndMonth } from './due.js';
import { weekdaysText } from './workout.js';
import { clockText, lengthText, wallClock } from './sleep.js';
import {
  FASTING, FAST_TIMES, FASTING_STARTED_KEY, USUAL_LENGTH_FASTS, USUAL_TIMES_FASTS, fastText, fastFromTimes,
  fastedMinutes, fastList, fastLengths, usualFastTimes, weeklyFastCounts, usualFastDays,
} from './fasting.js';
import { el, button, field, say, factList, note, reconcile, twoStep, saveThenRefresh } from './ui.js';
import { entriesOfTrackers } from './store.js';
import { fastTimer, saveFast, removeFast, removeFastDay } from './fasttimer.js';

const SAVE_FAILED = "Couldn't save that reading. Try again.";
const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
const EARLIEST_DATE = '2000-01-01';
const RECENT_FASTS = 10;

const load = () => entriesOfTrackers([FASTING.id, FAST_TIMES.id]);

const itemText = ({ date, entry }, today) =>
  (entry ? fastText(entry.value, today) : `${dateLabel(date, today)}, not timed`);

export async function saveChange(write, refresh) {
  let problem;
  const saved = await saveThenRefresh(async () => {
    problem = await write();
  }, refresh, SAVE_FAILED, LOAD_FAILED);
  if (problem) say(problem);
  return Boolean(saved) && !problem;
}

function overview(refresh) {
  const current = el('section', {});
  const recent = el('section', {});
  const timer = fastTimer((write) => saveThenRefresh(write, refresh, SAVE_FAILED, LOAD_FAILED));
  return {
    element: el('div', {}, current, timer.element, recent),
    show(records) {
      const today = localDate();
      const fasts = fastList(records, today);
      const startedAt = localStorage.getItem(FASTING_STARTED_KEY);
      if (startedAt) {
        const soFar = Math.max(0, fastedMinutes({ startedAt, endedAt: new Date().toISOString() }));
        current.replaceChildren(el('h2', {}, 'Running fast'), el('p', {}, `${lengthText(soFar)} so far`));
      } else {
        current.replaceChildren(el('h2', {}, 'Last fast'),
          el('p', {}, fasts.length ? itemText(fasts[0], today) : 'No fasts yet.'));
      }
      timer.render();
      recent.replaceChildren(...(fasts.length ? [
        el('h2', {}, 'Recent fasts'),
        el('ul', { className: 'due-items' }, ...fasts.slice(0, RECENT_FASTS).map((item) => el('li', {}, itemText(item, today)))),
      ] : []));
    },
  };
}

function fastForm({ entry, save, cancel }) {
  const today = localDate();
  const inputs = (timestamp, fallbackDate) => {
    const at = timestamp && wallClock(timestamp);
    return {
      date: el('input', { type: 'date', min: EARLIEST_DATE, max: today, defaultValue: at?.date ?? fallbackDate }),
      time: el('input', { type: 'time', defaultValue: at?.time ?? '' }),
    };
  };
  const start = inputs(entry?.value.startedAt, shiftDay(today, -1));
  const end = inputs(entry?.value.endedAt, today);
  const form = el('form', { className: 'due-form', noValidate: true },
    el('div', { className: 'pair' }, field('Start date', start.date), field('Start time', start.time)),
    el('div', { className: 'pair' }, field('End date', end.date), field('End time', end.time)),
    el('div', { className: 'actions' },
      el('button', { type: 'submit' }, entry ? 'Save' : 'Add'),
      ...(cancel ? [button('Cancel', cancel)] : [])));
  const read = ({ date, time }) => ({ date: date.value, time: time.value });
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const from = read(start);
    const to = read(end);
    if (![from, to].every(({ date }) => date >= EARLIEST_DATE)) return say('Choose both dates.');
    if (!from.time || !to.time) return say('Enter both times.');
    saving = true;
    if (await save(fastFromTimes(from, to, entry?.value)) && !entry) form.reset();
    saving = false;
  };
  return form;
}

function historyRow(item, today, refresh) {
  const { date, entry } = item;
  const text = itemText(item, today);
  const element = el('li', {});
  const removal = () => twoStep({
    action: `remove fast ${entry?.id ?? date}`, trigger: 'Remove', confirm: 'Remove',
    question: entry ? 'Remove this fast?' : "Remove this day's fast?",
    className: 'remove', 'aria-label': `Remove fast ${text}`,
    run: () => saveChange(() => (entry ? removeFast(entry) : removeFastDay(date)), refresh),
  });
  const showText = () => {
    const edit = entry && button('Edit', showForm, { 'aria-label': `Edit fast ${text}` });
    element.replaceChildren(el('span', {}, text),
      el('div', { className: 'actions' }, ...(edit ? [edit] : []), removal()));
    return edit;
  };
  function showForm() {
    const cancel = () => {
      say('');
      showText().focus();
    };
    const save = async (fast) => {
      const saved = await saveChange(() => saveFast(fast, entry), refresh);
      // A save that changes nothing shown leaves the row in place, so the form has to close itself.
      if (saved && element.isConnected) cancel();
      return saved;
    };
    element.replaceChildren(fastForm({ entry, save, cancel }));
    element.querySelector('input').focus();
  }
  showText();
  return element;
}

function historyView(refresh) {
  const heading = el('h2', { tabIndex: -1 }, 'All fasts');
  const list = el('ul', { className: 'due-items' });
  const empty = note('No fasts yet.');
  const add = fastForm({ save: (fast) => saveChange(() => saveFast(fast), refresh) });
  return {
    element: el('div', {}, el('details', {}, el('summary', {}, 'Add a fast'), add), heading, empty, list),
    show(records) {
      const today = localDate();
      const fasts = fastList(records, today);
      empty.hidden = fasts.length > 0;
      reconcile(list, fasts.map((item) => ({
        key: item.entry?.id ?? item.date,
        signature: JSON.stringify([today, item]),
        build: () => historyRow(item, today, refresh),
      })), heading);
    },
  };
}

function lengthBlock(records, today) {
  const { usual, thisMonth, lastMonth } = fastLengths(records, today);
  const length = (minutes) => (minutes === null ? `Needs ${USUAL_LENGTH_FASTS} timed fasts` : lengthText(minutes));
  return [
    el('h2', {}, 'Usual length'),
    factList([
      ['Last 8 weeks', length(usual)],
      ['This month', length(thisMonth)],
      ['Last month', length(lastMonth)],
    ]),
  ];
}

function timesBlock(records, today) {
  const times = usualFastTimes(records, today);
  return [
    el('h2', {}, 'Usual times'),
    times
      ? factList([['Start', clockText(times.start)], ['End', clockText(times.end)]])
      : note(`Usual times appear after ${USUAL_TIMES_FASTS} timed fasts in 8 weeks.`),
  ];
}

const weeksBlock = (records, today) => [
  el('h2', {}, 'Fasts per week'),
  factList(weeklyFastCounts(records, today).map(({ start, count }, index) =>
    [index ? `Week of ${dayAndMonth(start)}` : 'This week', count ? String(count) : 'none'])),
];

function daysBlock(records, today) {
  const weekdays = usualFastDays(records, today);
  return [
    el('h2', {}, 'Usual days'),
    weekdays
      ? el('p', {}, weekdaysText(weekdays) || 'No usual days')
      : note('Usual days appear after 4 weeks of readings.'),
  ];
}

function patternsView() {
  const element = el('div', {});
  return {
    element,
    show(records) {
      const today = localDate();
      element.replaceChildren(
        el('p', { className: 'hint' }, 'Length and times come from timed fasts only.'),
        ...lengthBlock(records, today),
        ...timesBlock(records, today),
        ...weeksBlock(records, today),
        ...daysBlock(records, today));
    },
  };
}

export const FASTING_PAGES = {
  load,
  pages: [
    { path: '', label: 'Overview', view: overview },
    { path: 'history', label: 'History', view: historyView },
    { path: 'patterns', label: 'Patterns', view: patternsView },
  ],
};
