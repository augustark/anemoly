import { TRACKERS, localDate, shiftDay, dayLabel } from './trackers.js';
import {
  SLEEP_TIMES, lengthText, clockTime, clockText, clockMinutes, wallMinutesBetween, sleepText, timeAxis,
} from './sleep.js';
import {
  USUAL_TIMES_NIGHTS, MONTH_MEDIAN_DAYS, DAY_KIND_READINGS, USUAL_NAP_COUNT, readingsOf, sleepDays, usualSleepTimes,
  usualValue, monthMedians, weekdayAndWeekend, napFacts,
} from './facts.js';
import { el, factList, note, saveThenRefresh } from './ui.js';
import { entriesOfTrackers } from './store.js';
import { sleepTimer } from './sleeptimer.js';

const SLEEP = TRACKERS.find(({ id }) => id === 'sleep');
const SAVE_FAILED = "Couldn't save that reading. Try again.";
const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
const NIGHTS_SHOWN = 7;
const NOT_ENOUGH = 'Not enough readings';

const load = () => entriesOfTrackers([SLEEP.id, SLEEP_TIMES.id]);

const hoursText = (hours) => lengthText(Math.round(hours * 60));

const nightText = ({ startedAt, wokeAt, minutes }) => `${clockTime(startedAt)} to ${clockTime(wokeAt)}, ${lengthText(minutes)}`;

function nightSummary(day) {
  if (day?.night) return nightText(day.night);
  return day && day.typedMinutes !== null ? lengthText(day.typedMinutes) : null;
}

const lastNight = (day) => [
  el('h2', {}, 'Last night'),
  el('p', {}, nightSummary(day) ?? 'No reading for last night yet.'),
  ...(day?.naps ?? []).map((nap) => el('p', {}, `Nap: ${sleepText(nap)}`)),
];

const span = ({ startedAt, wokeAt }) => ({ start: clockMinutes(startedAt), length: wallMinutesBetween(startedAt, wokeAt) });

const usualSpan = ({ bed, wake }) => ({ start: bed, length: (wake - bed + 24 * 60) % (24 * 60) });

const percent = (fraction) => `${fraction * 100}%`;

const block = (className, { left, width }) =>
  el('span', { className, style: `left: ${percent(left)}; width: ${percent(width)}` });

function track(axis, night, usual) {
  const whole = span(night);
  const { left } = axis.place(whole.start, whole.length);
  const perMinute = axis.place(whole.start, 1).width;
  const pieces = night.sleeps.map(({ startedAt, wokeAt }) => block('asleep', {
    left: left + wallMinutesBetween(night.startedAt, startedAt) * perMinute,
    width: wallMinutesBetween(startedAt, wokeAt) * perMinute,
  }));
  const band = usual ? [block('usual', axis.place(usual.start, usual.length))] : [];
  return el('div', { className: 'night-track', 'aria-hidden': 'true' }, ...band, ...pieces);
}

// Shifting each label by its own position keeps the end labels inside the track.
const axisLabels = (axis) => el('div', { className: 'night-axis', 'aria-hidden': 'true' },
  ...axis.ticks.map(({ clock, at }) =>
    el('span', { style: `left: ${percent(at)}; transform: translateX(-${percent(at)})` }, clockText(clock))));

function nightsBlock(days, today) {
  const dates = Array.from({ length: NIGHTS_SHOWN }, (_, index) => shiftDay(today, -index));
  const times = usualSleepTimes(days, today);
  const usual = times && usualSpan(times);
  const nights = dates.map((date) => days.get(date)?.night).filter(Boolean);
  const axis = nights.length ? timeAxis([...nights.map(span), ...(usual ? [usual] : [])]) : null;
  const rows = dates.map((date) => {
    const day = days.get(date);
    return el('li', {},
      el('div', { className: 'latest' },
        el('span', { className: 'item-name' }, dayLabel(date, today)),
        el('span', {}, nightSummary(day) ?? 'No reading')),
      ...(day?.night ? [track(axis, day.night, usual)] : []));
  });
  const naps = dates.flatMap((date) => (days.get(date)?.naps ?? []).map((nap) => [dayLabel(date, today), sleepText(nap)]));
  return [
    el('h2', {}, 'Last 7 nights'),
    ...(axis && usual
      ? [el('p', { className: 'hint' }, `The shaded band is your usual time asleep, ${clockText(times.bed)} to ${clockText(times.wake)}.`)]
      : []),
    ...(axis ? [axisLabels(axis)] : []),
    el('ul', { className: 'due-items' }, ...rows),
    ...(naps.length ? [el('h2', {}, 'Naps'), factList(naps)] : []),
  ];
}

function overview(refresh) {
  const last = el('section', {});
  const nights = el('section', {});
  const timer = sleepTimer(SLEEP, (write) => saveThenRefresh(write, refresh, SAVE_FAILED, LOAD_FAILED));
  return {
    element: el('div', {}, last, timer.element, nights),
    show(records) {
      const today = localDate();
      const days = sleepDays(records, today);
      last.replaceChildren(...lastNight(days.get(today)));
      timer.render();
      nights.replaceChildren(...nightsBlock(days, today));
    },
  };
}

function usualHoursBlock(readings, today) {
  const usual = usualValue(readings, today);
  const { thisMonth, lastMonth } = monthMedians(readings, today);
  const median = (hours) => (hours === null ? NOT_ENOUGH : hoursText(hours));
  return [
    el('h2', {}, 'Usual hours'),
    factList([
      ['Usual', usual === null ? 'Usual hours appear after 4 weeks of readings.' : hoursText(usual)],
      ['This month', median(thisMonth)],
      ['Last month', median(lastMonth)],
    ]),
    el('p', { className: 'hint' }, `A month needs ${MONTH_MEDIAN_DAYS} logged days.`),
  ];
}

function usualTimesBlock(days, today) {
  const times = usualSleepTimes(days, today);
  return [
    el('h2', {}, 'Usual times'),
    times
      ? factList([
        ['Falling asleep', clockText(times.bed)],
        ['Waking', clockText(times.wake)],
        ['Bedtime', `Usually between ${clockText(times.bedFrom)} and ${clockText(times.bedTo)}`],
      ])
      : note(`Usual times appear after ${USUAL_TIMES_NIGHTS} timed nights in 8 weeks.`),
  ];
}

function weekBlock(readings, today) {
  const { weekdays, weekends } = weekdayAndWeekend(readings, today);
  return [
    el('h2', {}, 'Weekdays and weekends'),
    weekdays === null || weekends === null
      ? note(`This needs ${DAY_KIND_READINGS} weekdays and ${DAY_KIND_READINGS} weekend days with readings in 8 weeks.`)
      : factList([['Monday to Friday', hoursText(weekdays)], ['Saturday and Sunday', hoursText(weekends)]]),
  ];
}

function napsBlock(days, today) {
  const { thisMonth, lastMonth, usualMinutes } = napFacts(days, today);
  const count = (number) => `${number} ${number === 1 ? 'day' : 'days'}`;
  return [
    el('h2', {}, 'Naps'),
    factList([
      ['Days with a nap this month', count(thisMonth)],
      ['Days with a nap last month', count(lastMonth)],
      ['Usual length', usualMinutes === null
        ? `Appears after ${USUAL_NAP_COUNT} timed naps in 8 weeks.`
        : lengthText(Math.round(usualMinutes))],
    ]),
  ];
}

function patternsView() {
  const element = el('div', {});
  return {
    element,
    show(records) {
      const today = localDate();
      const readings = readingsOf(records, SLEEP.id, today);
      const days = sleepDays(records, today);
      element.replaceChildren(
        ...usualHoursBlock(readings, today),
        ...usualTimesBlock(days, today),
        ...weekBlock(readings, today),
        ...napsBlock(days, today));
    },
  };
}

export const SLEEP_PAGES = {
  load,
  pages: [
    { path: '', label: 'Overview', view: overview },
    { path: 'patterns', label: 'Patterns', view: patternsView },
  ],
};
