import { TRACKERS, localDate, dayLabel } from './trackers.js';
import { addMonths, monthStart, monthName } from './due.js';
import { WEEKDAYS, weekdayOf, weekdaysText } from './workout.js';
import { readingsByDate } from './conditions.js';
import { measured } from './compare.js';
import {
  readingsOf, monthDates, monthCounts, optionCounts, lastDate, usualWeekdays, usualValue, usualByWeekday, weekTotals,
  recentDates,
} from './facts.js';
import { byId, el, button, enqueue, labelOf, factList, note, replaceHash } from './ui.js';
import { entriesOfTrackers, getSettings } from './store.js';
import { TRAINING_PAGES } from './trainingpage.js';
import { SLEEP_PAGES } from './sleeppage.js';

const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
const HOURS_PAGE = 'work';
const PAGE_IDS = ['meditation', 'medication', 'spiritual', 'helping', 'food', 'water', 'symptoms', 'leisure', HOURS_PAGE];
const HASH_PREFIX = '#/tracker/';
const MARK = '●';
const NAMED_PAGES = { training: TRAINING_PAGES, sleep: SLEEP_PAGES };

export const trackerName = ({ id, label }) =>
  (PAGE_IDS.includes(id) || id in NAMED_PAGES ? el('a', { className: 'tracker-link', href: `${HASH_PREFIX}${id}` }, label) : label);

const days = (count) => `${count} ${count === 1 ? 'day' : 'days'}`;

function calendar(tracker, readings, today) {
  const texts = new Map(readingsByDate(tracker, [...readings].map(([date, value]) => ({ date, value })))
    .map(({ date, text }) => [date, text]));
  const currentMonth = monthStart(today);
  let month = currentMonth;
  let selected = today;

  const title = el('h2', { 'aria-live': 'polite' });
  const grid = el('div', { className: 'calendar' });
  const reading = el('p', { role: 'status' });

  const select = (date) => {
    selected = date;
    for (const node of grid.querySelectorAll('button:enabled')) node.setAttribute('aria-pressed', String(node.value === date));
    reading.textContent = date.startsWith(month.slice(0, 7))
      ? `${dayLabel(date, today)}: ${texts.get(date) ?? 'no reading'}`
      : '';
  };

  const dayButton = (date) => {
    const mark = !readings.has(date) ? '' : tracker.type === 'number' ? String(readings.get(date)) : MARK;
    const node = button('', () => select(date), {
      value: date,
      disabled: date > today,
      'aria-label': `${dayLabel(date, today)}, ${texts.get(date) ?? 'no reading'}`,
    });
    if (date === today) node.setAttribute('aria-current', 'date');
    node.append(el('span', {}, String(Number(date.slice(8)))), el('span', { className: 'day-mark' }, mark));
    return node;
  };

  const show = (shown) => {
    month = shown;
    title.textContent = monthName(month);
    next.setAttribute('aria-disabled', String(month >= currentMonth));
    const dates = monthDates(month);
    grid.replaceChildren(
      ...WEEKDAYS.map((name) => el('span', { className: 'weekday', 'aria-hidden': 'true' }, name)),
      ...Array.from({ length: weekdayOf(dates[0]) }, () => el('span', {})),
      ...dates.map(dayButton));
    select(selected);
  };

  const previous = button('‹', () => show(addMonths(month, -1)), { 'aria-label': 'Previous month' });
  const next = button('›', () => {
    if (month < currentMonth) show(addMonths(month, 1));
  }, { 'aria-label': 'Next month' });
  show(month);
  return [el('div', { className: 'day-nav' }, previous, title, next), grid, reading];
}

function usualFacts(tracker, readings, today) {
  const weekdays = usualWeekdays(readings, today);
  if (!weekdays) return [['Usual days', 'Usual days appear after 4 weeks of readings.']];
  const facts = [['Usual days', weekdaysText(weekdays) || 'No usual days']];
  const usual = tracker.type === 'number' ? usualValue(readings, today) : null;
  if (usual !== null) facts.push([`Usual ${tracker.unit}`, `${measured(usual, tracker.unit)} on a logged day`]);
  return facts;
}

function optionTable(tracker, readings, today) {
  const row = (cell, values) => el('tr', {}, ...values.map((value) => el(cell, {}, String(value))));
  return el('table', {},
    el('thead', {}, row('th', ['Days', 'This month', 'Last month'])),
    el('tbody', {}, ...optionCounts(tracker, readings, today)
      .map(({ option, thisMonth, lastMonth }) => row('td', [option, thisMonth, lastMonth]))));
}

function simplePage(tracker, readings, today) {
  const { thisMonth, lastMonth } = monthCounts(readings, today);
  const last = lastDate(readings);
  return [
    ...calendar(tracker, readings, today),
    factList([
      ['This month', days(thisMonth)],
      ['Last month', days(lastMonth)],
      ['Last time', last ? dayLabel(last, today) : 'No readings yet'],
      ...usualFacts(tracker, readings, today),
    ]),
    ...(tracker.options ? [el('h2', {}, 'By option'), optionTable(tracker, readings, today)] : []),
  ];
}

function hoursPage(tracker, readings, today) {
  const { thisWeek, lastWeek } = weekTotals(readings, today);
  const hours = (total) => (total === null ? 'No readings' : measured(total, tracker.unit));
  const usual = usualByWeekday(readings, today);
  const recent = recentDates(readings);
  const usualSection = () => {
    if (!usual) return note('Usual hours appear after 4 weeks of readings.');
    if (!usual.length) return note('No usual hours yet.');
    return factList(usual.map(({ day, average }) => [WEEKDAYS[day], measured(average, tracker.unit)]));
  };
  return [
    factList([['This week', hours(thisWeek)], ['Last week', hours(lastWeek)]]),
    el('h2', {}, 'Usual hours by weekday'),
    usualSection(),
    el('h2', {}, 'Recent days'),
    recent.length
      ? factList(recent.map((date) => [dayLabel(date, today), measured(readings.get(date), tracker.unit)]))
      : note('No readings yet.'),
  ];
}

const pageHash = (tracker, path) => `${HASH_PREFIX}${tracker.id}${path && `/${path}`}`;

function pageLink(tracker, { path, label }, current) {
  const link = el('a', { href: pageHash(tracker, path) }, label);
  if (path === current) link.setAttribute('aria-current', 'page');
  link.onclick = (event) => {
    event.preventDefault();
    replaceHash(link.getAttribute('href'));
  };
  return link;
}

function frame(tracker, backHash, links = []) {
  // Set before the readings load, so the focused heading is never empty or the last tracker's.
  byId('tracker-title').textContent = tracker.label;
  byId('tracker').querySelector('.back').setAttribute('href', backHash);
  const nav = byId('tracker-pages');
  nav.hidden = !links.length;
  nav.setAttribute('aria-label', `${tracker.label} pages`);
  nav.replaceChildren(...links);
  const host = byId('tracker-content');
  host.replaceChildren();
  return host;
}

function showTrackerPage(tracker) {
  const host = frame(tracker, '#/');
  return enqueue(async () => {
    const [settings, records] = await Promise.all([getSettings(), entriesOfTrackers([tracker.id])]);
    const today = localDate();
    const page = tracker.id === HOURS_PAGE ? hoursPage : simplePage;
    byId('tracker-title').textContent = labelOf(tracker, settings);
    host.replaceChildren(...page(tracker, readingsOf(records, tracker.id, today), today));
  }, LOAD_FAILED);
}

// An item page has no page links: switching from it would leave its list behind it in the history.
function showNamedPage(tracker, { pages, load }, page, itemId) {
  const host = itemId === undefined
    ? frame(tracker, '#/', pages.map((other) => pageLink(tracker, other, page.path)))
    : frame(tracker, pageHash(tracker, page.path));
  return enqueue(async () => {
    const refresh = async () => view.show(await load());
    const view = itemId === undefined ? page.view(refresh) : page.itemView(itemId);
    await refresh();
    host.replaceChildren(view.element);
  }, LOAD_FAILED);
}

export function trackerPageFor(hash) {
  if (!hash.startsWith(HASH_PREFIX)) return undefined;
  const [id, path = '', itemId, ...rest] = hash.slice(HASH_PREFIX.length).split('/');
  const tracker = TRACKERS.find((candidate) => candidate.id === id);
  if (!tracker) return undefined;
  const named = NAMED_PAGES[id];
  if (!named) {
    return PAGE_IDS.includes(id) && hash === pageHash(tracker, '') ? { id: 'tracker', show: () => showTrackerPage(tracker) } : undefined;
  }
  const page = named.pages.find((candidate) => candidate.path === path);
  if (!page || rest.length || (itemId !== undefined && !page.itemView)) return undefined;
  return { id: 'tracker', nav: id, show: () => showNamedPage(tracker, named, page, itemId) };
}
