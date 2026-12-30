import { TRACKERS, DAY_DETAILS, localDate, dayLabel } from './trackers.js';
import { monthStart } from './due.js';
import { WEEKDAYS, weekdaysText, inWeekOrder } from './workout.js';
import { readingsByDate } from './conditions.js';
import { measured } from './compare.js';
import {
  readingsOf, monthCounts, optionCounts, lastDate, usualWeekdays, usualValue, usualByWeekday, weekTotals,
  recentDates,
} from './facts.js';
import { NOTED, detailsOn, minuteSums } from './daydetails.js';
import { detailFields, saveDayDetails } from './daypanel.js';
import { trackerNotes } from './aboutnotes.js';
import { JOURNAL_PAGES } from './journalpage.js';
import {
  byId, el, enqueue, factList, note, replaceHash, table, monthNav, dayButton, fillMonth, pressDay, saveChange,
} from './ui.js';
import { entriesOfTrackers } from './store.js';
import { TRAINING_PAGES } from './trainingpage.js';
import { SLEEP_PAGES } from './sleeppage.js';
import { FASTING_PAGES } from './fastingpage.js';
import { INTEREST_PAGES } from './interestpage.js';
import { INTEREST_IDS } from './interests.js';
import { WEIGHT_PAGES } from './weightpage.js';
import { FEELING_PAGES } from './feelingspage.js';
import { FEELINGS } from './feelings.js';
import { MONEY_PAGES } from './moneypage.js';
import { peoplePages } from './peoplepage.js';
import { habitPages } from './habitpage.js';
import { DUE_PAGE_IDS, dueTrackerPages } from './duepage.js';
import { HABITS } from './habits.js';
import { PEOPLE_TRACKERS } from './people.js';

const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
const HOURS_PAGE = 'work';
const PAGE_IDS = ['meditation', 'medication', 'spiritual', 'helping', 'food', 'water', 'symptoms', 'leisure', HOURS_PAGE];
const HASH_PREFIX = '#/tracker/';
const MARK = '●';
const EARLIEST_DATE = '2000-01-01';
const PATHS_WITH_NOTES = ['', 'patterns'];
// Journal is writing already.
const PAGE_WITHOUT_NOTES = 'journal';
const NAMED_PAGES = {
  training: { title: 'Training', trackerIds: ['training'], ...TRAINING_PAGES },
  sleep: { title: 'Sleep', trackerIds: ['sleep'], ...SLEEP_PAGES },
  fasting: { title: 'Fasting', trackerIds: ['fasting'], ...FASTING_PAGES },
  interests: { title: 'Hobbies and Interests', trackerIds: INTEREST_IDS, ...INTEREST_PAGES },
  weight: { title: 'Weight', trackerIds: ['weight'], ...WEIGHT_PAGES },
  feelings: { title: 'Mood, Energy and Stress', trackerIds: FEELINGS.map(({ id }) => id), ...FEELING_PAGES },
  money: {
    title: 'Money',
    trackerIds: ['spending', 'income', 'budget', 'bills', 'debt', 'savings', 'investments'],
    trackerPaths: { budget: 'budget', bills: 'bills', debt: 'accounts', savings: 'accounts', investments: 'investments' },
    ...MONEY_PAGES,
  },
  people: {
    title: 'People',
    trackerIds: PEOPLE_TRACKERS.map(({ id }) => id),
    ...peoplePages({ monthCalendar: calendar, optionTable }),
  },
  journal: { title: 'Journal', trackerIds: ['journal'], ...JOURNAL_PAGES },
  habits: { title: 'Habits', trackerIds: [HABITS.id], ...habitPages({ monthCalendar: calendar, dateFacts }) },
  ...Object.fromEntries(TRACKERS.filter(({ id }) => DUE_PAGE_IDS.includes(id))
    .map((tracker) => [tracker.id, { title: tracker.label, trackerIds: [tracker.id], ...dueTrackerPages(tracker) }])),
};
// Page links that depend on switches start as they were last seen, so moving between pages does not move them.
const linksInUse = new Set();

const pageIdOf = (trackerId) => (PAGE_IDS.includes(trackerId)
  ? trackerId
  : Object.keys(NAMED_PAGES).find((id) => NAMED_PAGES[id].trackerIds.includes(trackerId)));

export function trackerHash(trackerId) {
  const pageId = pageIdOf(trackerId);
  return pageId && pageHash({ id: pageId }, NAMED_PAGES[pageId]?.trackerPaths?.[trackerId] ?? '');
}

export function trackerName({ id, switchId = id, label }) {
  const href = trackerHash(switchId);
  return href ? el('a', { className: 'tracker-link', href }, label) : label;
}

const days = (count) => `${count} ${count === 1 ? 'day' : 'days'}`;

// With onSelect the days can be changed, so the readings are read afresh and redraw() shows them.
function calendar(tracker, readings, today, detailOn = () => '', onSelect = undefined) {
  const textOn = (date) => (readings.has(date)
    ? [readingsByDate(tracker, [{ date, value: readings.get(date) }])[0].text, detailOn(date)].filter(Boolean).join(': ')
    : 'no reading');
  let month = monthStart(today);
  let selected = today;

  const grid = el('div', { className: 'calendar' });
  const reading = el('p', { role: 'status' });

  const select = (date) => {
    selected = date;
    pressDay(grid, date);
    const shown = date.startsWith(month.slice(0, 7));
    reading.textContent = shown ? `${dayLabel(date, today)}: ${textOn(date)}` : '';
    onSelect?.(shown ? date : null);
  };

  const buildDay = (date) => {
    const mark = !readings.has(date) ? '' : tracker.type === 'number' ? String(readings.get(date)) : MARK;
    return dayButton(date, today, mark, () => select(date), {
      disabled: date > today || Boolean(onSelect && date < EARLIEST_DATE),
      'aria-label': `${dayLabel(date, today)}, ${textOn(date)}`,
    });
  };

  const redraw = () => {
    fillMonth(grid, month, buildDay);
    select(selected);
  };
  const nav = monthNav(today, (shown) => {
    month = shown;
    redraw();
  });
  nav.show(month);
  return Object.assign([nav.element, grid, reading], { redraw });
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

function dateFacts(tracker, readings, today) {
  const { thisMonth, lastMonth } = monthCounts(readings, today);
  const last = lastDate(readings);
  return [
    ['This month', days(thisMonth)],
    ['Last month', days(lastMonth)],
    ['Last time', last ? dayLabel(last, today) : 'No readings yet'],
    ...usualFacts(tracker, readings, today),
  ];
}

function simplePage(tracker, readings, today) {
  return [
    ...calendar(tracker, readings, today),
    factList(dateFacts(tracker, readings, today)),
    ...(tracker.options ? [el('h2', {}, 'By option'), optionTable(tracker, readings, today)] : []),
  ];
}

// A simple page whose picked day also shows, and takes, its minutes and note.
async function notedPage(tracker, host) {
  const load = () => entriesOfTrackers([tracker.id, DAY_DETAILS.id]);
  let records = await load();
  const today = localDate();
  const readings = readingsOf(records, tracker.id, today);
  const editor = el('div', {});
  const facts = el('div', {});
  let shown = null;
  let editorDate;
  let fields;

  function showDay() {
    if (!shown || !readings.has(shown)) {
      editorDate = undefined;
      return editor.replaceChildren();
    }
    if (shown !== editorDate) {
      const date = shown;
      editorDate = date;
      fields = detailFields({ of: tracker.id, name: tracker.label },
        (patch) => saveChange(() => saveDayDetails(tracker.id, date, patch), refresh));
      editor.replaceChildren(fields.element);
    }
    fields.show(detailsOn(records, shown, tracker.id) ?? {});
  }

  function showFacts() {
    const sums = minuteSums(records, tracker.id, readings, today);
    facts.replaceChildren(factList([
      ...dateFacts(tracker, readings, today),
      ...(sums ? [['Minutes this month', `${sums.thisMonth} min`], ['Minutes last month', `${sums.lastMonth} min`]] : []),
    ]));
  }

  async function refresh() {
    records = await load();
    showDay();
    showFacts();
  }

  const days = calendar(tracker, readings, today, undefined, (date) => {
    shown = date;
    showDay();
  });
  showFacts();
  host.replaceChildren(...days, editor, facts);
}

function hoursPage(tracker, readings, today) {
  const { thisWeek, lastWeek } = weekTotals(readings, today);
  const hours = (total) => (total === null ? 'No readings' : measured(total, tracker.unit));
  const usual = usualByWeekday(readings, today);
  const recent = recentDates(readings);
  const usualSection = () => {
    if (!usual) return note('Usual hours appear after 4 weeks of readings.');
    if (!usual.length) return note('No usual hours yet.');
    return factList(inWeekOrder(usual.map(({ day }) => day)).map((day) =>
      [WEEKDAYS[day], measured(usual.find((row) => row.day === day).average, tracker.unit)]));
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

// Training and People are reached from the side menu; the other trackers from Log.
export const isSideTracker = (id) => ['training', 'people'].includes(id);
const tabHash = ({ id }) => (isSideTracker(id) ? '#/' : '#/log');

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
  const host = frame(tracker, tabHash(tracker));
  return enqueue(async () => {
    byId('tracker-title').textContent = tracker.label;
    const notes = await trackerNotes(tracker.label, [tracker.id]);
    if (NOTED.includes(tracker.id)) {
      await notedPage(tracker, host);
      return host.append(...notes);
    }
    const records = await entriesOfTrackers([tracker.id]);
    const today = localDate();
    const page = tracker.id === HOURS_PAGE ? hoursPage : simplePage;
    host.replaceChildren(...page(tracker, readingsOf(records, tracker.id, today), today), ...notes);
  }, LOAD_FAILED);
}

// An item page has no page links: switching from it would leave its list behind it in the history.
function showNamedPage(tracker, { pages, load, trackerIds }, page, itemId) {
  const hasNotes = itemId === undefined && PATHS_WITH_NOTES.includes(page.path) && tracker.id !== PAGE_WITHOUT_NOTES;
  const tabs = pages.filter(({ view, label }) => view && label);
  const links = itemId === undefined && tabs.length > 1 ? tabs.map((other) => pageLink(tracker, other, page.path)) : [];
  const host = frame(tracker, itemId === undefined ? tabHash(tracker) : pageHash(tracker, page.backPath ?? page.path), links);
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
    host.replaceChildren(view.element, ...(hasNotes ? await trackerNotes(tracker.label, trackerIds) : []));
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
  return { id: 'tracker', nav: id, full: page.full, show: () => showNamedPage(screen, named, page, itemId) };
}
