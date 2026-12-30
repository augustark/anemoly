import { TRACKERS, dayLabel } from './trackers.js';
import { monthStart } from './due.js';
import { readingsByDate } from './conditions.js';
import { optionCounts } from './facts.js';
import { trackerNotes } from './aboutnotes.js';
import { JOURNAL_PAGES } from './journalpage.js';
import { byId, el, enqueue, replaceHash, table, monthNav, dayButton, fillMonth, pressDay } from './ui.js';
import { smallTrackerPages } from './smallpages.js';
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
const HASH_PREFIX = '#/tracker/';
const MARK = '●';
const EARLIEST_DATE = '2000-01-01';
const PATHS_WITH_NOTES = ['', 'patterns'];
// Journal is writing already.
const PAGE_WITHOUT_NOTES = 'journal';
const NAMED_PAGES = {
  ...smallTrackerPages({ calendar, optionTable }),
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
  habits: { title: 'Habits', trackerIds: [HABITS.id], ...habitPages() },
  ...Object.fromEntries(TRACKERS.filter(({ id }) => DUE_PAGE_IDS.includes(id))
    .map((tracker) => [tracker.id, { title: tracker.label, trackerIds: [tracker.id], ...dueTrackerPages(tracker) }])),
};
// Page links that depend on switches start as they were last seen, so moving between pages does not move them.
const linksInUse = new Set();

const pageIdOf = (trackerId) => Object.keys(NAMED_PAGES).find((id) => NAMED_PAGES[id].trackerIds.includes(trackerId));

export function trackerHash(trackerId) {
  const pageId = pageIdOf(trackerId);
  return pageId && pageHash({ id: pageId }, NAMED_PAGES[pageId]?.trackerPaths?.[trackerId] ?? '');
}

export function trackerName({ id, switchId = id, label }) {
  const href = trackerHash(switchId);
  return href ? el('a', { className: 'tracker-link', href }, label) : label;
}

// With onSelect the days can be changed, so the readings are read afresh and redraw() shows them.
function calendar(tracker, readings, today, detailOn = () => '', onSelect = undefined, onTap = undefined) {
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
    return dayButton(date, today, mark, () => {
      select(date);
      onTap?.(date);
    }, {
      disabled: date > today || Boolean((onSelect || onTap) && date < EARLIEST_DATE),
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

function optionTable(tracker, readings, today) {
  return table(['Days', 'This month', 'Last month'], optionCounts(tracker, readings, today)
    .map(({ option, thisMonth, lastMonth }) => [option, thisMonth, lastMonth]));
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
  if (!named) return undefined;
  const screen = { id, label: named.title };
  const page = named.pages.find((candidate) => candidate.path === path);
  if (rest.length || !(itemId === undefined ? page?.view : page?.itemView)) return undefined;
  return { id: 'tracker', nav: id, full: page.full, show: () => showNamedPage(screen, named, page, itemId) };
}
