import { TRACKERS, dayLabel } from './trackers.js';
import { monthStart } from './due.js';
import { readingsByDate } from './conditions.js';
import { trackerNotes } from './aboutnotes.js';
import { JOURNAL_PAGES } from './journalpage.js';
import {
  byId, el, enqueue, isOn, keepPlace, replaceHash, monthNav, dayButton, fillMonth, pressDay, wideWindow,
} from './ui.js';
import { getSettings } from './store.js';
import { whole } from './trackerparts.js';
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
  ...smallTrackerPages({ calendar }),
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
    ...peoplePages({ monthCalendar: calendar }),
  },
  journal: { title: 'Journal', trackerIds: ['journal'], ...JOURNAL_PAGES },
  habits: { title: 'Habits', trackerIds: [HABITS.id], ...habitPages() },
  ...Object.fromEntries(TRACKERS.filter(({ id }) => DUE_PAGE_IDS.includes(id))
    .map((tracker) => [tracker.id, { title: tracker.label, trackerIds: [tracker.id], ...dueTrackerPages(tracker) }])),
};
// Their names in the list of trackers on a wide window, where the title is too long or too wide.
const SHORT_NAMES = { feelings: 'Mood', people: 'Time with people', interests: 'Hobbies' };
const FULL_SCREENS = ['night', 'forest'];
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

// The links scroll sideways on a phone, so the page shown could be out of sight.
function centreCurrent(nav) {
  const link = nav.querySelector('[aria-current]');
  if (link) nav.scrollLeft = link.offsetLeft - nav.offsetLeft - (nav.clientWidth - link.offsetWidth) / 2;
}

function frame(tracker, backHash, links = []) {
  // Set before the readings load, so the focused heading is never empty or the last tracker's.
  byId('tracker-title').textContent = tracker.label;
  byId('tracker-actions').replaceChildren();
  byId('tracker').querySelector('.back').setAttribute('href', backHash);
  const nav = byId('tracker-pages');
  nav.hidden = !links.length;
  nav.setAttribute('aria-label', `${tracker.label} pages`);
  nav.replaceChildren(...links);
  centreCurrent(nav);
  const host = byId('tracker-content');
  host.replaceChildren();
  return host;
}

// ---------------------------------------------------------------- On a wide window

// The pages of the trackers switched on, one link each, in the groups of Settings with Body first.
function trackerList(current, settings) {
  const pages = new Map();
  for (const tracker of TRACKERS) {
    const id = pageIdOf(tracker.id);
    if (id && !pages.has(id) && isOn(tracker, settings)) pages.set(id, tracker.domain);
  }
  const groups = [...Map.groupBy(pages.keys(), (id) => pages.get(id))].sort(([a], [b]) => (b === 'Body') - (a === 'Body'));
  return groups.flatMap(([domain, ids]) => [el('p', {}, domain), ...ids.map((id) => {
    const link = el('a', { href: pageHash({ id }, '') }, SHORT_NAMES[id] ?? NAMED_PAGES[id].title);
    if (id === current) link.setAttribute('aria-current', 'page');
    return link;
  })]);
}

// Nodes that stay are not moved, so typing in them goes on.
function placeNodes(host, nodes) {
  for (const node of [...host.children]) if (!nodes.includes(node)) node.remove();
  nodes.forEach((node, index) => {
    if (host.children[index] !== node) host.insertBefore(node, host.children[index] ?? null);
  });
}

// A page without its own wide layout, and a page of one item, take the middle as they are on a phone.
function phoneViewDraw(view) {
  const card = whole(el('section', { className: 'one-page' }, view.element));
  return async (data) => {
    await view.show(data);
    return { main: [card] };
  };
}

// The other trackers, the page as cards, and its history. A tracker with `items` lists them in place of the other trackers.
function showWidePage(tracker, named, page, itemId) {
  const { wide, load, trackerIds, items } = named;
  const isItemPage = itemId !== undefined && !items;
  const tabs = wide || isItemPage ? [] : named.pages.filter(({ view, label }) => view && label);
  const host = frame(tracker, isItemPage ? pageHash(tracker, page.backPath ?? page.path) : tabHash(tracker),
    tabs.length > 1 ? tabs.map((other) => pageLink(tracker, other, page.path)) : []);
  const list = el('nav', { className: 'pane-list', 'aria-label': items ?? 'Trackers' });
  const cards = el('div', { className: items ? 'pane-sheet' : 'cards' });
  const side = el('aside', { className: 'pane-side', hidden: !wide });
  const panes = el('div', { className: `panes${items ? ' item-panes' : ''}` }, list, cards, side);
  host.replaceChildren(panes);
  return enqueue(async () => {
    const drawWide = wide?.(refresh, itemId);
    const drawPage = isItemPage || !wide ? phoneViewDraw(isItemPage ? page.itemView(itemId, refresh) : page.view(refresh)) : drawWide;
    const notes = isItemPage || tracker.id === PAGE_WITHOUT_NOTES ? [] : (await trackerNotes(tracker.label, trackerIds)).map(whole);
    async function refresh() {
      const [data, settings] = [await load(), await getSettings()];
      // The item page last, because it names the page and its + button.
      const history = isItemPage ? drawWide?.(data) : undefined;
      const drawn = await drawPage(data);
      const beside = (history ?? drawn).side ?? [];
      keepPlace(panes, () => {
        placeNodes(list, drawn.list ?? trackerList(tracker.id, settings));
        placeNodes(cards, [...drawn.main, ...notes]);
        side.hidden = !beside.length;
        placeNodes(side, beside);
      });
    }
    await refresh();
    const part = [...cards.querySelectorAll('h2')].find((title) => page.path && title.textContent === page.label);
    part?.scrollIntoView();
  }, LOAD_FAILED);
}

// ---------------------------------------------------------------- Routing

// An item page has no page links: switching from it would leave its list behind it in the history.
function showNamedPage(tracker, { pages, load, trackerIds }, page, itemId) {
  const hasNotes = itemId === undefined && PATHS_WITH_NOTES.includes(page.path) && tracker.id !== PAGE_WITHOUT_NOTES;
  const tabs = pages.filter(({ view, label }) => view && label);
  const links = itemId === undefined && tabs.length > 1 ? tabs.map((other) => pageLink(tracker, other, page.path)) : [];
  const host = frame(tracker, itemId === undefined ? tabHash(tracker) : pageHash(tracker, page.backPath ?? page.path), links);
  const showLinksInUse = (data) => {
    const wasHidden = links.map((link) => link.hidden);
    links.forEach((link, index) => {
      const { inUse } = tabs[index];
      if (!inUse) return;
      link.hidden = !inUse(data.settings);
      linksInUse[link.hidden ? 'delete' : 'add'](link.getAttribute('href'));
    });
    if (links.some((link, index) => link.hidden !== wasHidden[index])) centreCurrent(byId('tracker-pages'));
  };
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
  const show = () => (wideWindow.matches && !FULL_SCREENS.includes(page.full) ? showWidePage : showNamedPage)(screen, named, page, itemId);
  return { id: 'tracker', nav: id, full: page.full, show };
}
