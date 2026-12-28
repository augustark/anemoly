import { DAY_TAG, localDate, dayLabel, shiftDay } from './trackers.js';
import { monthStart } from './due.js';
import { FEELINGS, feelingDays } from './feelings.js';
import {
  MONTH_MEDIAN_DAYS, REASON_LEVEL_DAYS, USUAL_WINDOW_DAYS, readingsOf, optionCounts, commonLevels, levelsByWeekday,
  levelsByTag, reasonsByLevel,
} from './facts.js';
import { chartFor } from './charts.js';
import { entryText } from './journal.js';
import { figure, forgetFigures } from './chartspage.js';
import { el, factList, note, table, monthNav, isOn } from './ui.js';
import { entriesOfTrackers, getSettings } from './store.js';
import { WEEKDAYS, weekOrder } from './workout.js';

const JOURNAL_ID = 'journal';
const CHART_DAYS = 4 * 7;
const NOT_ENOUGH = 'Not enough readings';

const load = async () => ({
  settings: await getSettings(),
  records: await entriesOfTrackers([
    ...FEELINGS.flatMap(({ id, detailsId }) => [id, detailsId]), DAY_TAG.id, JOURNAL_ID,
  ]),
});

const readingLines = (name, day) => [
  el('span', { className: 'detail' }, `${name}: ${day.level}`),
  ...(day.reasons.length ? [el('span', { className: 'detail' }, `Reasons: ${day.reasons.join(', ')}`)] : []),
  ...(day.note ? [el('span', { className: 'detail' }, `Note: ${day.note}`)] : []),
];

function overview({ trackers, records, today }) {
  const rows = trackers.map((tracker) => {
    const name = tracker.label;
    const day = feelingDays(records, tracker, today).get(today);
    return el('li', {}, ...(day ? readingLines(name, day) : [el('span', { className: 'detail' }, `${name}: No reading yet`)]));
  });
  forgetFigures();
  const charts = trackers.map((tracker) => {
    const name = tracker.label;
    const chart = chartFor(tracker, records, [], today, CHART_DAYS);
    return chart ? figure(name, chart) : note(`${name}: no readings in the past 4 weeks.`);
  });
  return [el('h2', {}, 'Today'), el('ul', { className: 'due-items' }, ...rows), el('h2', {}, 'Past 4 weeks'), ...charts];
}

function history({ trackers, settings, records, today }) {
  const columns = trackers.map((tracker) => ({ name: tracker.label, days: feelingDays(records, tracker, today) }));
  const tags = readingsOf(records, DAY_TAG.id, today);
  const journal = settings.get(JOURNAL_ID)?.on
    ? records.filter(({ trackerId }) => trackerId === JOURNAL_ID).sort((a, b) => a.editedAt.localeCompare(b.editedAt))
    : [];
  const lines = Map.groupBy(journal, ({ date }) => date);
  const dates = [...new Set(columns.flatMap(({ days }) => [...days.keys()]))].sort().reverse();

  const dayRow = (date) => el('li', {},
    el('span', { className: 'item-name' }, dayLabel(date, today)),
    ...columns.flatMap(({ name, days }) => (days.has(date) ? readingLines(name, days.get(date)) : [])),
    ...(tags.has(date) ? [el('span', { className: 'detail' }, `${DAY_TAG.label}: ${tags.get(date)}`)] : []),
    ...(lines.get(date) ?? []).map(({ value }) => el('span', { className: 'detail answer' }, `Journal: ${entryText(value)}`)));

  const list = el('ul', { className: 'due-items' });
  const empty = note('No readings this month.');
  const nav = monthNav(today, (month) => {
    const shown = dates.filter((date) => monthStart(date) === month);
    empty.hidden = shown.length > 0;
    list.replaceChildren(...shown.map(dayRow));
  });
  nav.show(monthStart(today));
  return [nav.element, empty, list];
}

const levelTable = (tracker, heading, rows) =>
  table([heading, ...tracker.options], rows.map(([name, counts]) => [name, ...counts]), 'counts');

function commonBlock(tracker, readings, today) {
  const { thisMonth, lastMonth } = commonLevels(tracker, readings, today);
  const text = (levels) => levels?.join(', ') ?? NOT_ENOUGH;
  return [
    el('h3', {}, 'Most common reading'),
    factList([['This month', text(thisMonth)], ['Last month', text(lastMonth)]]),
    el('p', { className: 'hint' }, `A month needs ${MONTH_MEDIAN_DAYS} logged days.`),
  ];
}

function weekdayBlock(tracker, readings, today) {
  const counts = levelsByWeekday(tracker, readings, today);
  const recent = [...readings.keys()].some((date) => date >= shiftDay(today, -USUAL_WINDOW_DAYS) && date < today);
  let content;
  if (!counts) content = note('This appears after 4 weeks of readings.');
  else if (!recent) content = note('No readings in the last 8 weeks.');
  else content = levelTable(tracker, 'Day', weekOrder().map((day) => [WEEKDAYS[day], counts[day]]));
  return [el('h3', {}, 'By weekday, last 8 weeks'), content];
}

function tagBlock(tracker, readings, tags) {
  const rows = levelsByTag(tracker, readings, tags);
  return [
    el('h3', {}, 'On tagged days'),
    rows.length
      ? levelTable(tracker, 'Tag', rows.map(({ tag, counts }) => [tag, counts]))
      : note('No readings on tagged days yet.'),
  ];
}

function reasonsBlock(tracker, name, days) {
  const levels = reasonsByLevel(tracker, days);
  return [
    el('h3', {}, 'Reasons'),
    el('p', { className: 'hint' }, 'Only days with at least one reason are counted.'),
    ...(levels.length
      ? levels.flatMap(({ level, days: total, reasons }) => [
        el('h4', {}, `${level} ${name.toLowerCase()} days`),
        factList(reasons.map(({ reason, count }) => [reason, `${count} of ${total} days`])),
      ])
      : [note(`A level appears here once it has ${REASON_LEVEL_DAYS} days with reasons.`)]),
  ];
}

function patterns({ trackers, settings, records, today }) {
  const tags = readingsOf(records, DAY_TAG.id, today);
  return trackers.map((tracker) => {
    const name = tracker.label;
    const readings = readingsOf(records, tracker.id, today);
    return el('section', { className: 'feeling' },
      el('h2', {}, name),
      ...commonBlock(tracker, readings, today),
      el('h3', {}, 'Days at each level'),
      table(['Days', 'This month', 'Last month'], optionCounts(tracker, readings, today)
        .map(({ option, thisMonth, lastMonth }) => [option, thisMonth, lastMonth])),
      ...weekdayBlock(tracker, readings, today),
      ...tagBlock(tracker, readings, tags),
      ...reasonsBlock(tracker, name, feelingDays(records, tracker, today)));
  });
}

const view = (render) => () => {
  const element = el('div', {});
  return {
    element,
    show({ settings, records }) {
      const trackers = FEELINGS.filter((tracker) => isOn(tracker, settings));
      element.replaceChildren(...(trackers.length
        ? render({ trackers, settings, records, today: localDate() })
        : [el('p', { className: 'empty' }, 'Mood, Energy and Stress are off. ', el('a', { href: '#/trackers' }, 'Choose trackers'))]));
    },
  };
};

export const FEELING_PAGES = {
  load,
  pages: [
    { path: '', label: 'Overview', view: view(overview) },
    { path: 'history', label: 'History', view: view(history) },
    { path: 'patterns', label: 'Patterns', view: view(patterns) },
  ],
};
