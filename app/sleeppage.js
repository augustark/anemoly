import { TRACKERS, localDate, shiftDay, dayLabel, dateLabel } from './trackers.js';
import { addMonths, monthStart } from './due.js';
import { WEEKDAYS, weekdayOf } from './workout.js';
import {
  SLEEP_TIMES, SLEEP_ALARM, SLEEP_STARTED_KEY, lengthText, clockTime, clockText, clockMinutes, wallMinutesBetween,
  sleepText, sleptMinutes, timeAxis, isSleep, isTooLong, overlaps, wallClock, sleepFromTimes, alarmOf, alarmRecord,
} from './sleep.js';
import {
  USUAL_TIMES_NIGHTS, MONTH_MEDIAN_DAYS, DAY_KIND_READINGS, USUAL_NAP_COUNT, readingsOf, sleepDays, usualSleepTimes,
  usualValue, monthMedians, weekdayAndWeekend, napFacts, weeklyAmounts,
} from './facts.js';
import { againstUsual, usualRange, recentValues } from './daily.js';
import {
  el, button, note, saveChange, saveWithUndo, undoToast, replaceHash, setPageAdd, withUnits,
} from './ui.js';
import { entriesOfTrackers, changeTracker } from './store.js';
import { openSheet } from './sheet.js';
import { saveSleep, removeSleep, finishSleep } from './sleeptimer.js';
import {
  svg, section, small, latestReading, actions, mainButton, entryRows, historyByWeek, weeklyCycle, weekdayName,
  fourWeeks, usualRuler, findingLink, monthWord, findingsSection, comparedWithSleep, sinceText, draftSheet,
  whole, usualBand, dayColumns, comparedWith,
} from './trackerparts.js';
import { timeText } from './pickers.js';

const SLEEP = TRACKERS.find(({ id }) => id === 'sleep');
const PAGE_HASH = '#/tracker/sleep';
export const SLEEP_RUNNING_HASH = `${PAGE_HASH}/running`;
const NIGHTS_SHOWN = 7;
const HOUR = 60;
const DAY_MINUTES = 24 * HOUR;
const NOON = 12 * 60;
const DEFAULT_BED = 23 * HOUR;
const DEFAULT_WAKE = 7 * HOUR;
const EVENING_AXIS = 22 * HOUR;
const RULER_MINUTES = 10 * HOUR;
const TICK_MS = 15_000;
const CHART = { top: 10, height: 170, firstColumn: 60, step: 41, width: 14 };

const load = () => entriesOfTrackers([SLEEP.id, SLEEP_TIMES.id, SLEEP_ALARM.id, 'training', 'fasting']);
const loadOwn = () => entriesOfTrackers([SLEEP.id, SLEEP_TIMES.id]);

const timedSleeps = (records) => records.filter(({ trackerId }) => trackerId === SLEEP_TIMES.id);
const hoursMinutes = (hours) => Math.round(hours * HOUR);
const timeRange = ({ startedAt, wokeAt }) => `${clockTime(startedAt)} to ${clockTime(wokeAt)}`;
const dayMinutes = (day) => day?.night?.minutes ?? day?.typedMinutes ?? null;
const twoDigits = (number) => String(number).padStart(2, '0');
const clockValue = (minutes) => `${twoDigits(Math.floor(minutes / HOUR) % 24)}:${twoDigits(minutes % HOUR)}`;
const aroundDay = (minutes) => ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;

function timesProblem(sleep, others) {
  if (Date.parse(sleep.wokeAt) > Date.now()) return 'That wake time is still to come.';
  if (!isSleep(sleep)) return 'Enter two different times.';
  const clash = others.find(({ value }) => overlaps(value, sleep));
  return clash && `That overlaps another sleep, ${sleepText(clash.value)}.`;
}

// Adds a sleep, or changes `entry`. A new one adds to the hours of its day.
function sleepSheet({ records, refresh, entry, date }) {
  const today = localDate();
  const days = sleepDays(records, today);
  const times = usualSleepTimes(days, today);
  const woke = entry && wallClock(entry.value.wokeAt);
  const missing = Array.from({ length: NIGHTS_SHOWN }, (_, index) => shiftDay(today, -index)).find((day) => !days.has(day));
  const others = timedSleeps(records).filter(({ id }) => id !== entry?.id);
  const sleepOf = (draft) => sleepFromTimes(draft.date, draft.asleep, draft.awake, entry?.value);
  draftSheet({
    title: entry ? 'Edit a sleep' : 'Add a night',
    draft: {
      date: woke?.date ?? date ?? missing ?? today,
      asleep: entry ? wallClock(entry.value.startedAt).time : clockValue(times?.bed ?? DEFAULT_BED),
      awake: woke?.time ?? clockValue(times?.wake ?? DEFAULT_WAKE),
    },
    rows: ({ pickDay, pickRange }) => [
      pickDay('Woke up on', 'date'), pickRange('Fell asleep', 'asleep', 'awake'), pickRange('Woke up', 'asleep', 'awake', true),
    ],
    heading: (draft) => lengthText(Math.max(0, sleptMinutes(sleepOf(draft)))),
    problem: (draft) => timesProblem(sleepOf(draft), others),
    remark: (draft) => {
      if (entry) return '';
      const day = days.get(draft.date);
      const logged = dayMinutes(day);
      if (logged === null) return 'This night has no reading yet.';
      // The same rule as isTypedNight in sleep.js.
      if (!day.night && sleptMinutes(sleepOf(draft)) * 2 >= day.typedMinutes) return 'These times take the place of the typed hours.';
      return `This day has ${lengthText(logged)} already. These times add to it.`;
    },
    save: (draft) => saveWithUndo(`${dayLabel(draft.date, localDate())} saved.`,
      () => saveSleep(SLEEP, sleepOf(draft), entry), loadOwn, refresh),
    remove: entry && (() => saveWithUndo(`${dayLabel(entry.date, localDate())} removed.`,
      () => removeSleep(SLEEP, entry), loadOwn, refresh)),
  });
}

// A night made of several sleeps opens a list of them.
function nightSheet({ records, refresh, date, entries }) {
  if (entries.length === 1) return sleepSheet({ records, refresh, entry: entries[0] });
  if (!entries.length) return sleepSheet({ records, refresh, date });
  const dialog = openSheet({
    title: dayLabel(date, localDate()),
    content: [entryRows(entries.map((entry) => ({
      key: entry.id,
      name: timeRange(entry.value),
      value: lengthText(sleptMinutes(entry.value)),
      onOpen: () => {
        dialog.close();
        sleepSheet({ records, refresh, entry });
      },
    })))],
    actions: [button('Close', () => dialog.close())],
  });
  return dialog;
}

// ---------------------------------------------------------------- Overview

// What a chart of the last `count` nights needs. The axis is missing when no night has times.
function nightsToDraw(records, today, count) {
  const days = sleepDays(records, today);
  const dates = Array.from({ length: count }, (_, index) => shiftDay(today, index - count + 1));
  const times = usualSleepTimes(days, today);
  const usual = times && { start: times.bed, length: aroundDay(times.wake - times.bed) };
  const nights = dates.map((date) => days.get(date)?.night);
  const spans = nights.map((night) => night
    && { start: clockMinutes(night.startedAt), length: wallMinutesBetween(night.startedAt, night.wokeAt) });
  const range = usualRange(recentValues(records, SLEEP.id, today).map(hoursMinutes), USUAL_TIMES_NIGHTS);
  const unusual = (date) => {
    const minutes = dayMinutes(days.get(date));
    return Boolean(range && minutes !== null) && (minutes < range.low || minutes > range.high);
  };
  const axis = spans.some(Boolean) ? timeAxis([...spans.filter(Boolean), ...(usual ? [usual] : [])]) : undefined;
  return { days, dates, times, usual, spans, range, unusual, axis };
}

function nightsCaption({ days, dates, times, usual, range }) {
  const untimed = dates.some((date) => days.get(date)?.typedMinutes > 0 && !days.get(date).night);
  return small([
    usual && `Shaded: your usual time asleep, ${clockText(times.bed)} to ${clockText(times.wake)}.`,
    range && 'Outlined: longer or shorter than usual.',
    !usual && `Your usual times appear after ${USUAL_TIMES_NIGHTS} timed nights.`,
    untimed && 'Nights with only hours are not drawn.',
  ].filter(Boolean).join(' '));
}

function nightColumns(records, today) {
  const drawn = nightsToDraw(records, today, NIGHTS_SHOWN);
  const { days, dates, usual, spans, unusual, axis } = drawn;
  if (!axis) {
    return dates.some((date) => dayMinutes(days.get(date)) !== null)
      ? [small('The last 7 nights have hours but no times, so there is nothing to draw.')]
      : [];
  }
  const y = (fraction) => CHART.top + fraction * CHART.height;
  const bars = dates.flatMap((date, index) => {
    const column = CHART.firstColumn + index * CHART.step;
    const isToday = date === today;
    const label = svg('text', { x: column + CHART.width / 2, y: 204, 'text-anchor': 'middle', class: isToday ? 'now-name' : '' },
      WEEKDAYS[weekdayOf(date)]);
    if (!spans[index]) return [label];
    const { left, width } = axis.place(spans[index].start, spans[index].length);
    const bar = svg('rect', {
      x: column, y: y(left), width: CHART.width, height: width * CHART.height, rx: 3,
      class: `night-bar${isToday ? ' latest' : ''}${unusual(date) ? ' unusual' : ''}`,
    });
    return [bar, label];
  });
  const band = usual && axis.place(usual.start, usual.length);
  const summary = dates.map((date) => {
    const minutes = dayMinutes(days.get(date));
    return `${WEEKDAYS[weekdayOf(date)]} ${minutes === null ? 'no reading' : lengthText(minutes)}`;
  }).join(', ');
  const plot = svg('svg', { class: 'night-columns', viewBox: '0 0 343 208', role: 'img', 'aria-label': `The last 7 nights: ${summary}` },
    ...(band ? [
      svg('rect', { x: 48, y: y(band.left), width: 295, height: band.width * CHART.height, class: 'usual-fill' }),
      svg('path', { d: `M48 ${y(band.left)}H343M48 ${y(band.left + band.width)}H343`, class: 'usual-edge' }),
    ] : []),
    ...axis.ticks.map(({ clock, at }) => svg('text', { x: 0, y: y(at) + 4 }, clockText(clock).replace(':00', ''))),
    ...bars);
  return [plot, nightsCaption(drawn)];
}

function lastNight(records, today) {
  const days = sleepDays(records, today);
  const readings = readingsOf(records, SLEEP.id, today);
  const date = [...days.keys()].at(-1);
  if (!date) return [el('p', { className: 'muted reading-label' }, 'No sleep readings yet.')];
  const day = days.get(date);
  const minutes = dayMinutes(day);
  const usual = usualValue(readings, date);
  return [
    ...latestReading(date === today ? 'Last night' : `Last reading, ${dayLabel(date, today).replace('Yesterday', 'yesterday')}`,
      minutes === null ? 'No night' : lengthText(minutes),
      day.night ? timeRange(day.night) : minutes !== null && 'No times',
      minutes !== null && againstUsual(minutes / HOUR, usual)),
    ...day.naps.map((nap) => el('p', { className: 'muted' }, `Nap: ${sleepText(nap)}`)),
  ];
}

const goRunning = () => {
  location.hash = SLEEP_RUNNING_HASH;
};

export function startSleep() {
  if (!localStorage.getItem(SLEEP_STARTED_KEY)) localStorage.setItem(SLEEP_STARTED_KEY, new Date().toISOString());
  goRunning();
}

function overview(refresh) {
  const element = el('div', {});
  return {
    element,
    show(records) {
      const today = localDate();
      const startedAt = localStorage.getItem(SLEEP_STARTED_KEY);
      const days = sleepDays(records, today);
      element.replaceChildren(
        ...lastNight(records, today),
        actions(
          startedAt ? mainButton(`Asleep since ${clockTime(startedAt)}`, goRunning) : mainButton('Start sleep', startSleep),
          button('Add a night', () => sleepSheet({ records, refresh }))),
        ...nightColumns(records, today),
        fourWeeks(today, (date) => dayMinutes(days.get(date)) !== null,
          { label: 'Nights with a reading', caption: 'Filled: a night with a reading. The last square is today.' }),
        findingLink([SLEEP.id], `${PAGE_HASH}/patterns`));
    },
  };
}

// ---------------------------------------------------------------- History

function historyItems(records, refresh, today) {
  const days = sleepDays(records, today);
  const entries = timedSleeps(records);
  const [first] = days.keys();
  if (!first) return [];
  const items = [];
  for (let date = today; date >= first; date = shiftDay(date, -1)) {
    const day = days.get(date);
    const ofDay = entries.filter((entry) => entry.date === date);
    const entryOf = (value) => ofDay.find((entry) => entry.value === value);
    for (const nap of day?.naps ?? []) {
      items.push({
        date, key: entryOf(nap).id, name: `Nap, ${dateLabel(date, today)}`, detail: timeRange(nap), value: lengthText(sleptMinutes(nap)),
        was: entryOf(nap).was && lengthText(sleptMinutes(entryOf(nap).was)),
        onOpen: () => sleepSheet({ records, refresh, entry: entryOf(nap) }),
      });
    }
    const minutes = dayMinutes(day);
    // A day with no reading keeps its line, except today before its night is in.
    if (date === today && !day) continue;
    const nightEntries = day?.night ? day.night.sleeps.map(entryOf) : [];
    let detail = minutes === null ? undefined : 'No times';
    if (day?.night) detail = timeRange(day.night);
    items.push({
      date, key: date, name: dayLabel(date, today), detail,
      value: minutes === null ? 'No reading' : lengthText(minutes), isNight: minutes !== null,
      was: nightEntries.some(({ was }) => was)
        ? lengthText(nightEntries.reduce((total, { value, was }) => total + sleptMinutes(was ?? value), 0)) : undefined,
      onOpen: () => nightSheet({ records, refresh, date, entries: nightEntries }),
    });
  }
  return items;
}

function historyView(refresh) {
  const element = el('div', {});
  return {
    element,
    show(records) {
      const today = localDate();
      const items = historyItems(records, refresh, today);
      element.replaceChildren(...historyWeeks(items, today), actions(button('Add a night', () => sleepSheet({ records, refresh }))));
    },
  };
}

const historyWeeks = (items, today) => (items.length
  ? historyByWeek(items, (week) => {
    const nights = week.filter(({ isNight }) => isNight).length;
    return `${nights} ${nights === 1 ? 'night' : 'nights'}`;
  }, today)
  : [note('No sleep readings yet.')]);

// ---------------------------------------------------------------- Patterns

const NOT_YET = 'Not yet';
const count = (number) => `${number} ${number === 1 ? 'day' : 'days'}`;

function usualRows(records, today) {
  const readings = readingsOf(records, SLEEP.id, today);
  const days = sleepDays(records, today);
  const usual = usualValue(readings, today);
  const range = usualRange(recentValues(records, SLEEP.id, today).map(hoursMinutes), USUAL_TIMES_NIGHTS);
  const times = usualSleepTimes(days, today);
  const { thisMonth, lastMonth } = monthMedians(readings, today);
  const naps = napFacts(days, today);
  const median = (hours) => (hours === null ? NOT_YET : lengthText(hoursMinutes(hours)));
  const needsTimes = `Appears after ${USUAL_TIMES_NIGHTS} timed nights in 8 weeks.`;
  return [
    {
      name: 'Time asleep',
      value: usual === null ? NOT_YET : lengthText(hoursMinutes(usual)),
      detail: [usual === null && 'Appears after 4 weeks of readings.',
        range && `Most nights ${lengthText(Math.round(range.low))} to ${lengthText(Math.round(range.high))}`].filter(Boolean).join(' '),
    },
    {
      name: 'Falling asleep',
      value: times ? clockText(times.bed) : NOT_YET,
      detail: times ? `Mostly ${clockText(times.bedFrom)} to ${clockText(times.bedTo)}` : needsTimes,
    },
    { name: 'Waking', value: times ? clockText(times.wake) : NOT_YET, detail: times ? '' : needsTimes },
    {
      name: `${monthWord(today)}`,
      value: median(thisMonth),
      detail: `${monthWord(addMonths(monthStart(today), -1))}: ${median(lastMonth)}${
        thisMonth === null || lastMonth === null ? `. A month needs ${MONTH_MEDIAN_DAYS} logged days.` : ''}`,
    },
    {
      name: `Naps in ${monthWord(today)}`,
      value: count(naps.thisMonth),
      detail: [`${monthWord(addMonths(monthStart(today), -1))}: ${count(naps.lastMonth)}.`,
        naps.usualMinutes === null
          ? `Usual length appears after ${USUAL_NAP_COUNT} timed naps.`
          : `Usually ${lengthText(Math.round(naps.usualMinutes))}.`].join(' '),
    },
  ];
}

export function sleepCycle(records, today) {
  const readings = readingsOf(records, SLEEP.id, today);
  const amounts = weeklyAmounts(readings, today);
  const { weekdays, weekends } = weekdayAndWeekend(readings, today);
  const split = weekdays !== null && weekends !== null
    ? ` Weekdays ${lengthText(hoursMinutes(weekdays))}, weekends ${lengthText(hoursMinutes(weekends))}.`
    : ` Weekdays and weekends need ${DAY_KIND_READINGS} of each.`;
  if (!amounts) return [note('The weekly cycle appears after 4 weeks of readings, with 3 on each weekday.')];
  const { values, peak, seen } = amounts;
  return weeklyCycle({
    statement: peak === null ? 'No night of the week stands out.'
      : `Longest on the night before ${weekdayName(peak)}, ${seen} of the last 8 weeks.`,
    values: values.map(hoursMinutes),
    words: lengthText,
    peak,
    caption: `Each column: your usual time asleep, by the day you woke up.${split}`,
  });
}

// Days another tracker has a reading, for a chart of nights.
function comparedTrackers(records) {
  const dates = (trackerId) => records.filter((record) => record.trackerId === trackerId).map(({ date }) => date);
  return [
    { name: 'Training', marked: new Set(dates('training')), what: 'a workout' },
    // A fast is dated by the day it ended, so the one that started that evening ended the next day.
    { name: 'Fasting', marked: new Set(dates('fasting').map((date) => shiftDay(date, -1))), what: 'a fast that started' },
  ];
}

function patternsView() {
  const element = el('div', {});
  return {
    element,
    show(records) {
      const today = localDate();
      const readings = readingsOf(records, SLEEP.id, today);
      const usual = usualValue(readings, today);
      element.replaceChildren(
        section('What is usual', entryRows(usualRows(records, today))),
        section('Weekly cycle', ...sleepCycle(records, today)),
        findingsSection([SLEEP.id], 'Sleep'),
        section('Compare with another tracker', ...comparedWithSleep(records, today, comparedTrackers(records), usual === null ? null : hoursMinutes(usual))));
    },
  };
}

// ---------------------------------------------------------------- On a wide window

const NIGHTS_SHOWN_WIDE = 28;

function widePage(refresh) {
  const findings = findingsSection([SLEEP.id], 'Sleep', 'Finding');
  const compared = comparedWith();
  return (records) => {
    const today = localDate();
    const startedAt = localStorage.getItem(SLEEP_STARTED_KEY);
    const drawn = nightsToDraw(records, today, NIGHTS_SHOWN_WIDE);
    const { days, dates, usual, spans, range, unusual, axis } = drawn;
    const items = historyItems(records, refresh, today);
    const openNight = new Map(items.filter(({ key, date }) => key === date).map(({ date, onOpen }) => [date, onOpen]));
    setPageAdd('Add a night', () => sleepSheet({ records, refresh }));
    const last = dayMinutes(days.get([...days.keys()].at(-1)));
    const chart = (choice) => [dayColumns({
      label: 'Time asleep on the last 28 nights',
      today,
      ticks: axis.ticks.map(({ clock, at }) => ({ at, text: clockText(clock).replace(':00', '') })),
      usual: usual && asBar(axis.place(usual.start, usual.length)),
      days: dates.map((date, index) => {
        const minutes = dayMinutes(days.get(date));
        return {
          date,
          text: [minutes === null ? 'no reading' : lengthText(minutes), choice?.marked.has(shiftDay(date, -1)) && choice.what].filter(Boolean).join(', '),
          bar: spans[index] && { ...asBar(axis.place(spans[index].start, spans[index].length)), className: unusual(date) ? 'unusual' : '' },
          isMarked: choice?.marked.has(shiftDay(date, -1)),
          onOpen: openNight.get(date) ?? (() => sleepSheet({ records, refresh, date })),
        };
      }),
    }), nightsCaption(drawn)];
    return {
      main: [
        el('section', {}, ...lastNight(records, today),
          ...(range && last !== null ? [usualBand({
            from: Math.min(range.low, last) - HOUR, to: Math.max(range.high, last) + HOUR, low: range.low, high: range.high, now: last,
            text: `Usual for you: ${lengthText(Math.round(range.low))} to ${lengthText(Math.round(range.high))}`,
          })] : []),
          actions(startedAt ? mainButton(`Asleep since ${clockTime(startedAt)}`, goRunning) : mainButton('Start sleep', startSleep))),
        findings,
        whole(section('Last 4 weeks', ...(axis
          ? compared(comparedTrackers(records).map((choice) => ({ ...choice, what: `${choice.what} the day before` })), chart)
          : [note('Nights with times are drawn here.')]))),
        section('What is usual', entryRows(usualRows(records, today))),
        section('Weekly cycle', ...sleepCycle(records, today)),
      ],
      side: [section('History', ...historyWeeks(items, today))],
    };
  };
}

const asBar = ({ left, width }) => ({ from: left, long: width });

// ---------------------------------------------------------------- While running

function ruler(records, startedAt, today) {
  const times = usualSleepTimes(sleepDays(records, today), today);
  const afterNoon = (minutes) => aroundDay(minutes - NOON);
  const started = afterNoon(clockMinutes(startedAt));
  // The ruler starts at 10 PM, earlier when I usually fall asleep earlier or did so tonight.
  const earliest = Math.min(afterNoon(EVENING_AXIS), started, times ? afterNoon(times.bed) : started);
  const from = Math.floor((started > earliest + RULER_MINUTES ? started : earliest) / HOUR) * HOUR;
  const offset = (minutes) => afterNoon(minutes) - from;
  const elapsed = Math.floor((Date.now() - Date.parse(startedAt)) / 60_000);
  const low = times && offset(times.bed);
  return usualRuler({
    to: RULER_MINUTES,
    ...(times && { low, high: low + aroundDay(times.wake - times.bed) }),
    now: started - from + elapsed,
    ticks: Array.from({ length: RULER_MINUTES / (2 * HOUR) + 1 }, (_, index) =>
      [index * 2 * HOUR, clockText(aroundDay(NOON + from + index * 2 * HOUR)).replace(':00', '')]),
  });
}

function alarmRow(records, refresh) {
  const usual = usualSleepTimes(sleepDays(records, localDate()), localDate());
  const saved = alarmOf(records) ?? { time: clockValue(usual?.wake ?? DEFAULT_WAKE), on: false };
  const save = (change) => saveChange(
    () => changeTracker(SLEEP_ALARM.id, () => [alarmRecord({ ...saved, ...change }, localDate())]), refresh);
  const time = el('input', { type: 'time', className: 'alarm-time', value: saved.time, 'aria-label': `Wake me at: ${timeText(saved.time)}` });
  time.onchange = () => time.value && save({ time: time.value });
  const on = el('input', { type: 'checkbox', role: 'switch', checked: saved.on, 'aria-label': 'Alarm' });
  on.onchange = () => save({ on: on.checked });
  return [
    el('div', { className: 'alarm-row' }, el('span', {}, 'Wake me at'), time, on),
    small("Anemoly can't ring yet, so set your phone's alarm too."),
  ];
}

const leave = () => (history.state?.fromApp ? history.back() : replaceHash(PAGE_HASH));

function stopWithoutSaving() {
  const startedAt = localStorage.getItem(SLEEP_STARTED_KEY);
  localStorage.removeItem(SLEEP_STARTED_KEY);
  leave();
  undoToast('Stopped. Not saved.', () => {
    localStorage.setItem(SLEEP_STARTED_KEY, startedAt);
    goRunning();
  });
}

function runningView(refresh) {
  const element = el('div', { className: 'full-page' });
  let ticking;
  function show(records) {
    clearInterval(ticking);
    const startedAt = localStorage.getItem(SLEEP_STARTED_KEY);
    const today = localDate();
    if (!startedAt) {
      element.replaceChildren(el('p', { className: 'muted' }, 'Not asleep.'),
        el('div', { className: 'push' }, actions(mainButton('Start sleep', () => {
          localStorage.setItem(SLEEP_STARTED_KEY, new Date().toISOString());
          show(records);
        }))));
      return;
    }
    const elapsed = () => lengthText(Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / 60_000)));
    const timer = el('p', { className: 'timer' }, ...withUnits(elapsed()));
    const marks = el('div', {}, ruler(records, startedAt, today));
    const over = isTooLong({ startedAt, wokeAt: new Date().toISOString() });
    const notAsleep = () => {
      localStorage.setItem(SLEEP_STARTED_KEY, new Date().toISOString());
      show(records);
      undoToast('Counting again from now.', () => {
        localStorage.setItem(SLEEP_STARTED_KEY, startedAt);
        show(records);
      });
    };
    const up = async () => {
      if (await saveChange(() => finishSleep(SLEEP), refresh)) leave();
    };
    element.replaceChildren(
      el('p', { className: 'running-label' }, `Asleep since ${clockTime(startedAt)}`),
      timer,
      ...alarmRow(records, refresh),
      el('div', { className: 'push' },
        marks,
        ...(over ? [el('p', {}, 'The sleep timer has run for over 24 hours. Stop it and enter the times yourself.')] : [
          actions(mainButton("I'm up", up)), actions(button('Not asleep yet?', notAsleep)),
        ]),
        actions(button('Stop without saving', stopWithoutSaving, { className: 'quiet' }))));
    ticking = setInterval(() => {
      if (!element.isConnected) return clearInterval(ticking);
      timer.replaceChildren(...withUnits(elapsed()));
      marks.replaceChildren(ruler(records, startedAt, today));
    }, TICK_MS);
  }
  return { element, show };
}

export const SLEEP_PAGES = {
  load,
  wide: widePage,
  pages: [
    { path: '', label: 'Overview', view: overview },
    { path: 'history', label: 'History', view: historyView },
    { path: 'patterns', label: 'Patterns', view: patternsView },
    { path: 'running', full: 'night', view: runningView },
  ],
};
