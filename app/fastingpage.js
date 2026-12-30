import { localDate, shiftDay, dayLabel, dateLabel } from './trackers.js';
import { addMonths, monthStart } from './due.js';
import { lengthText, clockText, clockTime, clockMinutes, clockQuantiles, wallClock, timeAxis, SLEEP_TIMES } from './sleep.js';
import {
  FASTING, FAST_TIMES, FASTING_STARTED_KEY, USUAL_LENGTH_FASTS, USUAL_TIMES_FASTS, fastFromTimes, fastedMinutes,
  fastList, fastLengths, usualFastTimes, planSaveFast, isTooLong,
} from './fasting.js';
import { readingsOf, sleepDays, usualValue, daysPerWeek, weeklyDays, USUAL_WINDOW_DAYS } from './facts.js';
import { againstUsual, usualRange } from './daily.js';
import {
  el, button, note, saveWithUndo, undoToast, replaceHash, setPageAdd, withUnits,
} from './ui.js';
import { entriesOfTrackers } from './store.js';
import { openSheet } from './sheet.js';
import { saveFast, removeFast, removeFastDay, finishFast } from './fasttimer.js';
import {
  section, small, latestReading, actions, mainButton, entryRows, historyByWeek, weeklyCycle, weekdayName, fourWeeks,
  usualRuler, findingLink, monthWord, findingsSection, comparedWithSleep, sinceText, draftSheet,
  whole, dayColumns, comparedWith,
} from './trackerparts.js';

const PAGE_HASH = '#/tracker/fasting';
export const FASTING_RUNNING_HASH = `${PAGE_HASH}/running`;
const EARLIEST_SCALE = 20 * 60;
const TICK_HOURS = 4;
const PAST_MARKS = 12;
const DEFAULT_START = '20:00';
const DEFAULT_END = '12:00';
const RECENT_DAYS_OFFERED = 7;
const TICK_MS = 15_000;
const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;
const NOT_YET = 'Not yet';

const load = () => entriesOfTrackers([FASTING.id, FAST_TIMES.id, 'sleep', SLEEP_TIMES.id, 'training']);
const loadOwn = () => entriesOfTrackers([FASTING.id, FAST_TIMES.id]);

const startedAtNow = () => localStorage.getItem(FASTING_STARTED_KEY);
const minutesSince = (startedAt) => Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / MINUTE_MS));
const hoursOf = (minutes) => (minutes === null ? null : minutes / 60);
const nearDay = dayLabel;

const timeRange = ({ startedAt, endedAt }, today) => {
  const times = `${clockTime(startedAt)} to ${clockTime(endedAt)}`;
  return fastedMinutes({ startedAt, endedAt }) <= DAY_MINUTES
    ? times
    : `${dateLabel(localDate(new Date(startedAt)), today)}, ${times}`;
};

const recentLengths = (records, today) => {
  const earliest = shiftDay(today, -USUAL_WINDOW_DAYS);
  return fastList(records, today).filter(({ date, entry }) => entry && date >= earliest)
    .map(({ entry }) => fastedMinutes(entry.value));
};

const rangeOf = (records, today) => usualRange(recentLengths(records, today), USUAL_TIMES_FASTS);

function usualEnd(startedAt, range) {
  if (!range) return `Your usual appears after ${USUAL_TIMES_FASTS} timed fasts.`;
  const start = clockMinutes(startedAt);
  return `Usually done ${clockText(start + range.low)} to ${clockText(start + range.high)}`;
}

function ruler(records, startedAt, today) {
  const range = rangeOf(records, today);
  const elapsed = minutesSince(startedAt);
  const step = TICK_HOURS * 60;
  const scale = Math.ceil(Math.max(EARLIEST_SCALE, range?.high ?? 0, elapsed) / step) * step;
  const every = scale > 2 * EARLIEST_SCALE ? 3 * step : step;
  const past = recentLengths(records, today).slice(0, PAST_MARKS);
  return usualRuler({
    to: scale,
    ...(range && { low: range.low, high: range.high }),
    now: elapsed,
    ticks: Array.from({ length: Math.floor(scale / every) + 1 }, (_, index) =>
      [index * every, `${(index * every) / 60}${(index + 1) * every > scale ? ' h' : ''}`]),
    past: past.map((minutes) => Math.min(minutes, scale)),
    pastName: `Small marks: your last ${past.length} timed ${past.length === 1 ? 'fast' : 'fasts'}`,
  });
}

function startFast(refresh) {
  if (startedAtNow()) return;
  localStorage.setItem(FASTING_STARTED_KEY, new Date().toISOString());
  refresh();
  undoToast('Fast started.', () => {
    localStorage.removeItem(FASTING_STARTED_KEY);
    refresh();
  });
}

async function done(refresh, after) {
  const startedAt = startedAtNow();
  if (!startedAt) return;
  const ended = await saveWithUndo('Fast ended.', finishFast, loadOwn, refresh,
    () => localStorage.setItem(FASTING_STARTED_KEY, startedAt));
  if (ended) after?.();
}

function stopWithoutSaving(refresh, after) {
  const startedAt = startedAtNow();
  localStorage.removeItem(FASTING_STARTED_KEY);
  after ? after() : refresh();
  undoToast('Stopped. Not saved.', () => {
    localStorage.setItem(FASTING_STARTED_KEY, startedAt);
    refresh();
  });
}

function correctStart(refresh) {
  const startedAt = startedAtNow();
  const before = wallClock(startedAt);
  const startOf = ({ date, time }) => fastFromTimes({ date, time }, { date, time }, { startedAt }).startedAt;
  draftSheet({
    title: 'Correct the start',
    draft: { ...before },
    rows: ({ pickDay, pickTime }) => [pickDay('Started on', 'date'), pickTime('Started at', 'time')],
    heading: (draft) => lengthText(minutesSince(startOf(draft))),
    problem: (draft) => {
      if (Date.parse(startOf(draft)) > Date.now()) return 'That time is still to come.';
      return isTooLong({ startedAt: startOf(draft), endedAt: new Date().toISOString() }) && 'A fast can be at most 30 days long.';
    },
    save: (draft) => {
      localStorage.setItem(FASTING_STARTED_KEY, startOf(draft));
      refresh();
      undoToast('Start changed.', () => {
        localStorage.setItem(FASTING_STARTED_KEY, startedAt);
        refresh();
      });
    },
  });
}

// Adds a fast, or changes `entry`.
function fastSheet({ records, refresh, entry, date }) {
  const today = localDate();
  const taken = new Set(fastList(records, today).map((item) => item.date));
  const free = Array.from({ length: RECENT_DAYS_OFFERED }, (_, index) => shiftDay(today, -index)).find((day) => !taken.has(day));
  const usual = usualFastTimes(records, today);
  const saved = entry && { start: wallClock(entry.value.startedAt), end: wallClock(entry.value.endedAt) };
  const asTime = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const fastOf = (draft) => fastFromTimes({ date: draft.startDate, time: draft.start }, { date: draft.endDate, time: draft.end }, entry?.value);
  draftSheet({
    title: entry ? 'Edit a fast' : 'Add a fast',
    draft: {
      endDate: saved?.end.date ?? date ?? free ?? today,
      start: saved?.start.time ?? (usual ? asTime(usual.start) : DEFAULT_START),
      end: saved?.end.time ?? (usual ? asTime(usual.end) : DEFAULT_END),
      chosenStart: saved?.start.date ?? null,
      // Until a day is chosen, a fast that starts later in the clock than it ends started the day before.
      get startDate() {
        return this.chosenStart ?? (this.start > this.end ? shiftDay(this.endDate, -1) : this.endDate);
      },
      set startDate(next) {
        this.chosenStart = next;
      },
    },
    rows: ({ pickDay, pickTime }) => [
      pickDay('Started on', 'startDate'), pickTime('Started', 'start'), pickDay('Ended on', 'endDate'), pickTime('Ended', 'end'),
    ],
    heading: (draft) => lengthText(Math.max(0, fastedMinutes(fastOf(draft)))),
    problem: (draft) => planSaveFast(records, fastOf(draft), { id: entry?.id, newId: 'draft' }).problem,
    save: (draft) => saveWithUndo(`${nearDay(draft.endDate, localDate())} saved.`,
      () => saveFast(fastOf(draft), entry), loadOwn, refresh),
    remove: entry && (() => saveWithUndo(`${nearDay(entry.date, localDate())} removed.`,
      () => removeFast(entry), loadOwn, refresh)),
  });
}

// A day marked as fasted, without times.
function untimedSheet({ records, refresh, date }) {
  const dialog = openSheet({
    title: `${nearDay(date, localDate())}, not timed`,
    content: [],
    actions: [
      mainButton('Add times', () => {
        dialog.close();
        fastSheet({ records, refresh, date });
      }),
      button('Close', () => dialog.close()),
      button('Remove', () => {
        dialog.close();
        saveWithUndo(`${nearDay(date, localDate())} removed.`, () => removeFastDay(date), loadOwn, refresh);
      }),
    ],
  });
}

// ---------------------------------------------------------------- Overview

function runningPanel(records, startedAt, today, refresh) {
  const range = rangeOf(records, today);
  const over = isTooLong({ startedAt, endedAt: new Date().toISOString() });
  return el('div', { className: 'live panel' },
    el('p', { className: 'label' }, 'Fasting now'),
    el('p', { className: 'number' }, ...withUnits(lengthText(minutesSince(startedAt)))),
    el('p', {}, button(`Since ${sinceText(startedAt, today)}`, () => correctStart(refresh), { className: 'start-time', 'aria-haspopup': 'dialog' })),
    el('p', { className: 'muted' }, usualEnd(startedAt, range)),
    ruler(records, startedAt, today),
    ...(over ? [
      el('p', {}, 'The fast timer has run for over 30 days. Stop it and enter the times yourself.'),
      actions(button('Stop without saving', () => stopWithoutSaving(refresh))),
    ] : [actions(
      mainButton('Done', () => done(refresh)),
      el('a', { className: 'button plain', href: FASTING_RUNNING_HASH }, 'Full screen'))]));
}

function tick(panel, records, startedAt, today) {
  const ticking = setInterval(() => {
    if (!panel.isConnected) return clearInterval(ticking);
    panel.querySelector('.number').replaceChildren(...withUnits(lengthText(minutesSince(startedAt))));
    panel.querySelector('.long-ruler').replaceWith(ruler(records, startedAt, today));
  }, TICK_MS);
  return ticking;
}

function lastFast(records, today, refresh, { hasAdd = true } = {}) {
  const [last] = fastList(records, today);
  const buttons = actions(mainButton('Start fast', () => startFast(refresh)),
    ...(hasAdd ? [button('Add a fast', () => fastSheet({ records, refresh }))] : []));
  if (!last) return [el('p', { className: 'muted reading-label' }, 'No fasts yet.'), buttons];
  const minutes = last.entry ? fastedMinutes(last.entry.value) : null;
  const usual = fastLengths(records, today).usual;
  return [
    ...latestReading(`Last fast, ${nearDay(last.date, today).replace(/^(Today|Yesterday)/, (name) => name.toLowerCase())}`,
      minutes === null ? 'Fasted' : lengthText(minutes),
      last.entry ? timeRange(last.entry.value, today) : 'Not timed',
      minutes !== null && usual !== null && againstUsual(hoursOf(minutes), hoursOf(usual))),
    buttons,
  ];
}

function overview(refresh) {
  const element = el('div', {});
  let ticking;
  function show(records) {
    clearInterval(ticking);
    const today = localDate();
    const startedAt = startedAtNow();
    const ended = new Set(fastList(records, today).map(({ date }) => date));
    const current = startedAt ? [runningPanel(records, startedAt, today, refresh)] : lastFast(records, today, refresh);
    element.replaceChildren(
      ...current,
      fourWeeks(today, (date) => (date === today && startedAt && !ended.has(date) ? 'running' : ended.has(date)), {
        label: 'Days a fast ended', caption: `Filled: a fast ended.${startedAt ? ' Orange dot: running now.' : ''}`,
      }),
      findingLink([FASTING.id], `${PAGE_HASH}/patterns`));
    if (startedAt) ticking = tick(current[0], records, startedAt, today);
  }
  return { element, show };
}

// ---------------------------------------------------------------- History

function historyWeeks(records, refresh, today) {
  const startedAt = startedAtNow();
  const items = fastList(records, today).map(({ date, entry }) => ({
    date,
    key: entry?.id ?? date,
    name: nearDay(date, today),
    detail: entry ? timeRange(entry.value, today) : 'Not timed',
    value: entry ? lengthText(fastedMinutes(entry.value)) : 'Fasted',
    was: entry?.was && lengthText(fastedMinutes(entry.was)),
    onOpen: () => openFast({ records, refresh, date, entry }),
  }));
  const running = startedAt && entryRows([{
    key: 'running', name: 'Running', detail: `Since ${sinceText(startedAt, today)}`,
    value: lengthText(minutesSince(startedAt)), onOpen: () => correctStart(refresh), label: 'Correct the start of the running fast',
  }]);
  return [
    ...(running ? [running] : []),
    ...historyByWeek(items, (week) => `${week.length} ${week.length === 1 ? 'fast' : 'fasts'}`, today),
    ...(items.length || running ? [] : [note('No fasts yet.')]),
  ];
}

const openFast = ({ records, refresh, date, entry }) =>
  (entry ? fastSheet({ records, refresh, entry }) : untimedSheet({ records, refresh, date }));

function historyView(refresh) {
  const element = el('div', {});
  return {
    element,
    show(records) {
      element.replaceChildren(
        ...historyWeeks(records, refresh, localDate()),
        actions(button('Add a fast', () => fastSheet({ records, refresh }))));
    },
  };
}

// ---------------------------------------------------------------- Patterns


function usualRows(records, today) {
  const { usual, thisMonth, lastMonth } = fastLengths(records, today);
  const range = rangeOf(records, today);
  const times = usualFastTimes(records, today);
  const earliest = shiftDay(today, -USUAL_WINDOW_DAYS);
  const timed = fastList(records, today).filter(({ date, entry }) => entry && date >= earliest).map(({ entry }) => entry.value);
  const mostly = (key) => {
    const [from, to] = clockQuantiles(timed.map((fast) => clockMinutes(fast[key])), [0.25, 0.75]);
    return `Mostly ${clockText(from)} to ${clockText(to)}`;
  };
  const perWeek = daysPerWeek(readingsOf(records, FASTING.id, today), today);
  const length = (minutes) => (minutes === null ? NOT_YET : lengthText(minutes));
  const needs = `Appears after ${USUAL_TIMES_FASTS} timed fasts in 8 weeks.`;
  return [
    {
      name: 'Length',
      value: length(usual),
      detail: [usual === null && `Needs ${USUAL_LENGTH_FASTS} timed fasts.`,
        range && `Mostly ${lengthText(Math.round(range.low))} to ${lengthText(Math.round(range.high))}`].filter(Boolean).join(' '),
    },
    { name: 'Start', value: times ? clockText(times.start) : NOT_YET, detail: times ? mostly('startedAt') : needs },
    { name: 'End', value: times ? clockText(times.end) : NOT_YET, detail: times ? mostly('endedAt') : needs },
    {
      name: 'Fasts',
      value: perWeek === null ? NOT_YET : `${Math.round(perWeek * 10) / 10} a week`,
      detail: perWeek === null ? 'Appears after 4 weeks of readings.' : '',
    },
    { name: monthWord(today), value: length(thisMonth), detail: `${monthWord(addMonths(monthStart(today), -1))}: ${length(lastMonth)}` },
  ];
}

export function fastingCycle(records, today) {
  const days = weeklyDays(readingsOf(records, FASTING.id, today), today);
  if (!days) return [note('The weekly cycle appears after 4 weeks of readings.')];
  const { values, peak, seen } = days;
  return weeklyCycle({
    statement: peak === null ? 'No weekday stands out.' : `Fasts ended most on ${weekdayName(peak)}s, ${seen} of the last 8 weeks.`,
    values,
    words: (value) => `${value} of 8`,
    peak,
    caption: 'Each column: fasts that ended on that weekday, over the last 8 weeks.',
  });
}

function patternsView() {
  const element = el('div', {});
  return {
    element,
    show(records) {
      const today = localDate();
      const nights = sleepDays(records, today);
      const usualSleep = usualValue(readingsOf(records, 'sleep', today), today);
      const started = new Set(fastList(records, today).map(({ date }) => shiftDay(date, -1)));
      element.replaceChildren(
        small('Length and times come from timed fasts only.'),
        section('What is usual', entryRows(usualRows(records, today))),
        section('Weekly cycle', ...fastingCycle(records, today)),
        findingsSection([FASTING.id], 'Fasting'),
        ...(nights.size ? [section('Compare with Sleep', ...comparedWithSleep(records, today,
          [{ name: 'Sleep', marked: started, what: 'a fast that started' }],
          usualSleep === null ? null : Math.round(usualSleep * 60)))] : []));
    },
  };
}

// ---------------------------------------------------------------- On a wide window

const DAYS_SHOWN_WIDE = 28;

// Each fast by the clock, on the day it ended.
function fastChart(records, refresh, today, compared) {
  const fasts = new Map(fastList(records, today).map(({ date, entry }) => [date, entry]));
  const startedAt = startedAtNow();
  const dates = Array.from({ length: DAYS_SHOWN_WIDE }, (_, index) => shiftDay(today, index - DAYS_SHOWN_WIDE + 1));
  const range = rangeOf(records, today);
  const times = usualFastTimes(records, today);
  const spanOf = (from, minutes) => ({ start: clockMinutes(from), length: Math.min(minutes, DAY_MINUTES), minutes });
  const spans = dates.map((date) => {
    const entry = fasts.get(date);
    if (entry) return spanOf(entry.value.startedAt, fastedMinutes(entry.value));
    return date === today && startedAt && !fasts.has(date) ? { ...spanOf(startedAt, minutesSince(startedAt)), isRunning: true } : undefined;
  });
  if (!spans.some(Boolean)) return [note('Fasts with times are drawn here.')];
  const usual = times && { start: times.start, length: (times.end - times.start + DAY_MINUTES) % DAY_MINUTES };
  const axis = timeAxis([...spans.filter(Boolean), ...(usual ? [usual] : [])]);
  const barOf = ({ start, length }, className) => {
    const { left, width } = axis.place(start, length);
    return { from: left, long: width, className };
  };
  const isUnusual = ({ minutes, isRunning }) => Boolean(range) && !isRunning && (minutes < range.low || minutes > range.high);
  const textOn = (date, span) => {
    if (span) return `${span.isRunning ? 'running, ' : ''}${lengthText(span.minutes)}`;
    return fasts.has(date) ? 'fasted, not timed' : 'no fast';
  };
  return compared([
    { name: 'Sleep', marked: new Set([...sleepDays(records, today)].filter(([, day]) => day.night || day.typedMinutes).map(([date]) => date)), what: 'a night with a reading' },
    { name: 'Training', marked: new Set(readingsOf(records, 'training', today).keys()), what: 'a workout that day' },
  ], (choice) => [
    dayColumns({
      label: 'Fasts of the last 28 days',
      today,
      ticks: axis.ticks.map(({ clock, at }) => ({ at, text: clockText(clock).replace(':00', '') })),
      usual: usual && barOf(usual),
      days: dates.map((date, index) => {
        const span = spans[index];
        const isMarked = choice?.marked.has(date);
        return {
          date, isMarked,
          text: [textOn(date, span), isMarked && choice.what].filter(Boolean).join(', '),
          bar: span ? barOf(span, span.isRunning ? 'running' : isUnusual(span) ? 'unusual' : '') : undefined,
          onOpen: () => {
            if (span?.isRunning) return correctStart(refresh);
            return fasts.has(date) ? openFast({ records, refresh, date, entry: fasts.get(date) }) : fastSheet({ records, refresh, date });
          },
        };
      }),
    }),
    small([
      times && `Shaded: your usual fast, ${clockText(times.start)} to ${clockText(times.end)}.`,
      range && 'Outlined: longer or shorter than usual.',
      spans.some((span) => span?.minutes > DAY_MINUTES) && 'A fast longer than a day is cut off.',
      dates.some((date) => fasts.has(date) && !fasts.get(date)) && 'Fasts without times are not drawn.',
    ].filter(Boolean).join(' ')),
  ]);
}

function widePage(refresh) {
  const findings = findingsSection([FASTING.id], 'Fasting', 'Finding');
  const compared = comparedWith();
  let ticking;
  return (records) => {
    clearInterval(ticking);
    const today = localDate();
    const startedAt = startedAtNow();
    setPageAdd('Add a fast', () => fastSheet({ records, refresh }));
    const now = startedAt ? runningPanel(records, startedAt, today, refresh)
      : el('section', {}, ...lastFast(records, today, refresh, { hasAdd: false }));
    if (startedAt) ticking = tick(now, records, startedAt, today);
    return {
      main: [
        now,
        findings,
        whole(section('Last 4 weeks', ...fastChart(records, refresh, today, compared))),
        section('What is usual', entryRows(usualRows(records, today)), small('Length and times come from timed fasts only.')),
        section('Weekly cycle', ...fastingCycle(records, today)),
      ],
      side: [section('History', ...historyWeeks(records, refresh, today))],
    };
  };
}

// ---------------------------------------------------------------- Full screen

const leave = () => (history.state?.fromApp ? history.back() : replaceHash(PAGE_HASH));

function runningView(refresh) {
  const element = el('div', { className: 'full-page' });
  let ticking;
  function show(records) {
    clearInterval(ticking);
    const startedAt = startedAtNow();
    const today = localDate();
    if (!startedAt) {
      element.replaceChildren(el('p', { className: 'muted' }, 'No fast is running.'),
        el('div', { className: 'push' }, actions(mainButton('Start fast', () => startFast(refresh)))));
      return;
    }
    const timer = el('p', { className: 'timer' }, ...withUnits(lengthText(minutesSince(startedAt))));
    const marks = el('div', {}, ruler(records, startedAt, today));
    const over = isTooLong({ startedAt, endedAt: new Date().toISOString() });
    element.replaceChildren(
      el('p', { className: 'running-label' }, `Fasting since ${sinceText(startedAt, today)}`),
      timer,
      el('p', { className: 'muted' }, usualEnd(startedAt, rangeOf(records, today))),
      el('div', { className: 'push' },
        marks,
        ...(over ? [el('p', {}, 'The fast timer has run for over 30 days. Stop it and enter the times yourself.')]
          : [actions(mainButton('Done', () => done(refresh, leave)))]),
        actions(button('Correct the start', () => correctStart(refresh), { 'aria-haspopup': 'dialog' })),
        actions(button('Stop without saving', () => stopWithoutSaving(refresh, leave), { className: 'quiet' }))));
    ticking = setInterval(() => {
      if (!element.isConnected) return clearInterval(ticking);
      timer.replaceChildren(...withUnits(lengthText(minutesSince(startedAt))));
      marks.replaceChildren(ruler(records, startedAt, today));
    }, TICK_MS);
  }
  return { element, show };
}

export const FASTING_PAGES = {
  load,
  wide: widePage,
  pages: [
    { path: '', label: 'Overview', view: overview },
    { path: 'history', label: 'History', view: historyView },
    { path: 'patterns', label: 'Patterns', view: patternsView },
    { path: 'running', full: 'forest', view: runningView },
  ],
};
