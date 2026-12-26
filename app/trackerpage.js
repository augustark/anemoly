import { TRACKERS, localDate, dayLabel } from './trackers.js';
import { monthStart } from './due.js';
import { WEEKDAYS, weekdaysText } from './workout.js';
import { readingsByDate } from './conditions.js';
import { measured } from './compare.js';
import {
  readingsOf, monthCounts, optionCounts, lastDate, usualWeekdays, usualValue, usualByWeekday, weekTotals,
  recentDates,
} from './facts.js';
import { byId, el, button, enqueue, labelOf, factList, note, replaceHash, table, monthNav, dayButton, fillMonth, pressDay } from './ui.js';
import { entriesOfTrackers, getSettings } from './store.js';
import { TRAINING_PAGES } from './trainingpage.js';
import { SLEEP_PAGES } from './sleeppage.js';
import { FASTING_PAGES } from './fastingpage.js';
import { WEIGHT_PAGES } from './weightpage.js';
import { FEELING_PAGES } from './feelingspage.js';
import { FEELINGS } from './feelings.js';
import { MONEY_PAGES } from './moneypage.js';
import { peoplePages } from './peoplepage.js';
import { PEOPLE_TRACKERS } from './people.js';

const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
const HOURS_PAGE = 'work';
const PAGE_IDS = ['meditation', 'medication', 'spiritual', 'helping', 'food', 'water', 'symptoms', 'leisure', HOURS_PAGE];
const HASH_PREFIX = '#/tracker/';
const MARK = '●';
const NAMED_PAGES = {
  training: { title: 'Training', trackerIds: ['training'], ...TRAINING_PAGES },
  sleep: { title: 'Sleep', trackerIds: ['sleep'], ...SLEEP_PAGES },
  fasting: { title: 'Fasting', trackerIds: ['fasting'], ...FASTING_PAGES },
  weight: { title: 'Weight', trackerIds: ['weight'], ...WEIGHT_PAGES },
  feelings: { title: 'Mood, Energy and Stress', trackerIds: FEELINGS.map(({ id }) => id), ...FEELING_PAGES },
  money: {
    title: 'Money',
    trackerIds: ['spending', 'income', 'budget', 'bills', 'debt', 'savings', 'investments'],
    trackerPaths: { budget: 'budget', bills: 'bills', debt: 'balances', savings: 'balances', investments: 'balances' },
    ...MONEY_PAGES,
  },
  people: {
    title: 'People',
    trackerIds: PEOPLE_TRACKERS.map(({ id }) => id),
    ...peoplePages({ monthCalendar: calendar, optionTable }),
  },
};
// Page links that depend on switches start as they were last seen, so moving between pages does not move them.
const linksInUse = new Set();

const pageIdOf = (trackerId) => (PAGE_IDS.includes(trackerId)
  ? trackerId
  : Object.keys(NAMED_PAGES).find((id) => NAMED_PAGES[id].trackerIds.includes(trackerId)));

export function trackerName({ id, label }) {
  const pageId = pageIdOf(id);
  if (!pageId) return label;
  const path = NAMED_PAGES[pageId]?.trackerPaths?.[id] ?? '';
  return el('a', { className: 'tracker-link', href: pageHash({ id: pageId }, path) }, label);
}

const days = (count) => `${count} ${count === 1 ? 'day' : 'days'}`;

function calendar(tracker, readings, today, detailOn = () => '') {
  const texts = new Map(readingsByDate(tracker, [...readings].map(([date, value]) => ({ date, value })))
    .map(({ date, text }) => [date, [text, detailOn(date)].filter(Boolean).join(': ')]));
  let month = monthStart(today);
  let selected = today;

  const grid = el('div', { className: 'calendar' });
  const reading = el('p', { role: 'status' });

  const select = (date) => {
    selected = date;
    pressDay(grid, date);
    reading.textContent = date.startsWith(month.slice(0, 7))
      ? `${dayLabel(date, today)}: ${texts.get(date) ?? 'no reading'}`
      : '';
  };

  const buildDay = (date) => {
    const mark = !readings.has(date) ? '' : tracker.type === 'number' ? String(readings.get(date)) : MARK;
    return dayButton(date, today, mark, () => select(date), {
      disabled: date > today,
      'aria-label': `${dayLabel(date, today)}, ${texts.get(date) ?? 'no reading'}`,
    });
  };

  const nav = monthNav(today, (shown) => {
    month = shown;
    fillMonth(grid, month, buildDay);
    select(selected);
  });
  nav.show(month);
  return [nav.element, grid, reading];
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
  return table(['Days', 'This month', 'Last month'], optionCounts(tracker, readings, today)
    .map(({ option, thisMonth, lastMonth }) => [option, thisMonth, lastMonth]));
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

function pageLink(tracker, { path, label, inUse }, current) {
  const link = el('a', { href: pageHash(tracker, path) }, label);
  if (path === current) link.setAttribute('aria-current', 'page');
  link.hidden = Boolean(inUse) && !linksInUse.has(link.getAttribute('href'));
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
  const tabs = pages.filter(({ view }) => view);
  const links = itemId === undefined ? tabs.map((other) => pageLink(tracker, other, page.path)) : [];
  const host = frame(tracker, itemId === undefined ? '#/' : pageHash(tracker, page.backPath ?? page.path), links);
  const showLinksInUse = (data) => links.forEach((link, index) => {
    const { inUse } = tabs[index];
    if (!inUse) return;
    link.hidden = !inUse(data.settings);
    linksInUse[link.hidden ? 'delete' : 'add'](link.getAttribute('href'));
  });
  return enqueue(async () => {
    const refresh = async () => {
      const data = await load();
      showLinksInUse(data);
      await view.show(data);
    };
    const view = itemId === undefined ? page.view(refresh) : page.itemView(itemId, refresh);
    await refresh();
    host.replaceChildren(view.element);
  }, LOAD_FAILED);
}

export function trackerPageFor(hash) {
  if (!hash.startsWith(HASH_PREFIX)) return undefined;
  const [id, path = '', itemId, ...rest] = hash.slice(HASH_PREFIX.length).split('/');
  const named = Object.hasOwn(NAMED_PAGES, id) ? NAMED_PAGES[id] : undefined;
  if (!named) {
    const tracker = TRACKERS.find((candidate) => candidate.id === id);
    return PAGE_IDS.includes(id) && hash === pageHash(tracker, '') ? { id: 'tracker', show: () => showTrackerPage(tracker) } : undefined;
  }
  const screen = { id, label: named.title };
  const page = named.pages.find((candidate) => candidate.path === path);
  if (rest.length || !(itemId === undefined ? page?.view : page?.itemView)) return undefined;
  return { id: 'tracker', nav: id, show: () => showNamedPage(screen, named, page, itemId) };
}
