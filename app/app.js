import { onUpgradeBlocked, removePhotosOfRemovedNotes } from './store.js';
import { byId, say, replaceHash, setPageAdd, wideWindow } from './ui.js';
import { startDropdowns } from './menu.js';
import { startPickers } from './pickers.js';
import { closesOutside, makeSheet } from './sheet.js';
import { showCalendarPage } from './calendarpage.js';
import { startTabBar } from './tabbar.js';
import { showDecisionsPage, decisionPageFor, DECISIONS_HASH } from './decisionspage.js';
import { showChartsPage } from './chartspage.js';
import { showFindingsPage, showSinceDate } from './findingspage.js';
import { showNotesPage, NOTES_HASHES } from './notespage.js';
import { notePageFor, leaveNotePage, recoverUnsaved } from './notepage.js';
import { startCapture, photoPageFor, stopCamera } from './capture.js';
import { showProjectsPage, projectPageFor } from './projectspage.js';
import { PROJECTS_HASH } from './projects.js';
import { showConditionsPage } from './conditionspage.js';
import { showWorkoutPage } from './workoutpage.js';
import { trackerPageFor, isSideTracker } from './trackerpage.js';
import { useStepControls } from './routinepage.js';
import { WORKOUT_HASH } from './workoutactions.js';
import { loadCurrency, showUnitsSettings } from './unitspanel.js';
import { loadAppearance, showTrackersSettings, showAppearanceSettings } from './settingspanel.js';
import { showDay, startDaily, routineControl } from './logpage.js';
import { showLastBackup, leaveBackupPage, startBackupPanel } from './backuppanel.js';

const LOG_HASH = '#/log';
const TRACKERS_HASH = '#/trackers';
const BACKUP_HASH = '#/backup';
const UNITS_HASH = '#/units';
const APPEARANCE_HASH = '#/appearance';
const CALENDAR_HASH = '#/calendar';
const ADD_DATE_HASH = '#/calendar/add';
const CHARTS_HASH = '#/charts';
const CONDITIONS_HASH = '#/conditions';
const FINDINGS_HASH = '#/findings';
const SINCE_HASH = '#/findings/since';
const THEME_KEY = 'anemoly.theme';
const UPGRADE_BLOCKED = 'Close other Anemoly tabs to finish updating.';
const PAGES_WITHOUT_PHONE_BAR = ['workout'];

const bar = byId('bar');
const sideMenu = byId('drawer');
const pageColumn = byId('page');

const tabBar = startTabBar(bar, wideWindow);

const settingsPage = (part, show) => ({
  id: 'settings',
  show() {
    for (const id of ['trackers', 'units', 'backup', 'appearance']) byId(id).hidden = id !== part;
    return show();
  },
});

function calendarDatePageFor(hash) {
  const [, id, date] = hash.match(/^#\/calendar\/date\/([^/]+)\/(\d{4}-\d{2}-\d{2})$/) ?? [];
  return id && { id: 'calendar', show: () => showCalendarPage({ date: { id: decodeURIComponent(id), date } }) };
}

const pages = {
  [TRACKERS_HASH]: settingsPage('trackers', showTrackersSettings),
  [BACKUP_HASH]: settingsPage('backup', showLastBackup),
  [UNITS_HASH]: settingsPage('units', () => showUnitsSettings(byId('units'))),
  [APPEARANCE_HASH]: settingsPage('appearance', showAppearanceSettings),
  [CALENDAR_HASH]: { id: 'calendar', show: () => showCalendarPage() },
  [ADD_DATE_HASH]: { id: 'calendar', show: () => showCalendarPage({ adding: true }) },
  [DECISIONS_HASH]: { id: 'decisions', show: showDecisionsPage },
  [PROJECTS_HASH]: { id: 'projects', show: showProjectsPage },
  [CHARTS_HASH]: { id: 'insights', show: showChartsPage },
  [CONDITIONS_HASH]: { id: 'insights', show: showConditionsPage },
  [FINDINGS_HASH]: { id: 'insights', show: showFindingsPage },
  [SINCE_HASH]: { id: 'insights', show: showSinceDate },
  ...Object.fromEntries(NOTES_HASHES.map((hash) => [hash, { id: 'notes', show: showNotesPage }])),
  [WORKOUT_HASH]: { id: 'workout', full: 'forest', show: showWorkoutPage },
};

const dailyView = () => (location.hash === LOG_HASH ? 'log' : 'today');

function markBar(current) {
  for (const item of [...bar.children, ...sideMenu.querySelectorAll('a')]) {
    if (item.dataset.pages.split(' ').includes(current)) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
}

const pageFor = (hash) => pages[hash] ?? notePageFor(hash) ?? photoPageFor(hash) ?? projectPageFor(hash) ?? decisionPageFor(hash) ?? trackerPageFor(hash)
  ?? calendarDatePageFor(hash);

function route() {
  const page = pageFor(location.hash);
  leaveBackupPage();
  leaveNotePage();
  stopCamera();
  const own = page?.nav ?? page?.id ?? dailyView();
  // Tracker pages open from Log, so they mark its tab.
  const current = page?.id === 'tracker' && !isSideTracker(own) ? 'log' : own;
  byId('daily').dataset.view = dailyView();
  byId('daily').hidden = Boolean(page);
  // Sleep and Fasting fill the whole screen while running.
  const full = page?.full ?? '';
  document.documentElement.dataset.full = full;
  bar.classList.toggle('off-on-phone', Boolean(full) || PAGES_WITHOUT_PHONE_BAR.includes(current));
  byId('capture-open').classList.toggle('narrow-hidden', current === 'training');
  setPageAdd();
  sideMenu.close();
  tabBar.reset();
  markBar(current);
  for (const tab of document.querySelectorAll('[data-tabs] a')) {
    if (tab.getAttribute('href') === location.hash) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  for (const { id } of [...Object.values(pages), { id: 'tracker' }]) byId(id).hidden = id !== page?.id;
  say('');
  window.scrollTo(0, 0);
  return (page?.show ?? showDay)();
}

function showRoutedPage() {
  route();
  // The daily screen has two headings, and a phone shows one of them.
  [...document.querySelectorAll('main:not([hidden]) h1')].find((heading) => heading.checkVisibility())?.focus({ preventScroll: true });
}

function openSideMenu() {
  const middle = scrollY + innerHeight / 2;
  pageColumn.style.transformOrigin = `50% ${middle}px`;
  pageColumn.style.clipPath = `inset(${scrollY}px 0 ${Math.max(0, pageColumn.offsetHeight - scrollY - innerHeight)}px round 1.25rem)`;
  document.documentElement.classList.add('side-open');
  sideMenu.showModal();
}
for (const opener of document.querySelectorAll('.menu-button')) opener.onclick = openSideMenu;
sideMenu.onclose = () => {
  document.documentElement.classList.remove('side-open');
  pageColumn.style.clipPath = '';
};
// A tap on the page already shown raises no hashchange, which would leave the menu open.
for (const link of sideMenu.querySelectorAll('a')) link.addEventListener('click', () => sideMenu.close());
closesOutside(sideMenu);
makeSheet(byId('capture'));
startDropdowns();
startPickers();
// From an empty hash, "#/" would add a history entry that shows the same page.
bar.querySelector('[data-pages="today"]').onclick = (event) => {
  if (!location.hash) event.preventDefault();
};
for (const tab of document.querySelectorAll('[data-tabs] a')) {
  tab.onclick = (event) => {
    event.preventDefault();
    replaceHash(tab.getAttribute('href'));
  };
}
for (const link of document.querySelectorAll('.back')) {
  link.onclick = (event) => {
    event.preventDefault();
    // The session's Back always leads to Training, wherever it was opened from.
    if (history.state?.fromApp && !('fixed' in link.dataset)) return history.back();
    // Replaced rather than added, so the page left behind cannot come back through the next Back.
    replaceHash(link.getAttribute('href'));
  };
}
// Each history entry records whether the app led to it, so Back never leaves the app.
const markEntry = (fromApp) => {
  if (!history.state) history.replaceState({ fromApp }, '');
};
markEntry(false);

// Something was changed from a sheet, so the page behind it is drawn again where it is.
window.addEventListener('redraw', () => {
  leaveNotePage();
  return (pageFor(location.hash)?.show ?? showDay)();
});

window.addEventListener('hashchange', () => {
  markEntry(true);
  showRoutedPage();
});

// The two layouts are built apart, so the page is drawn again in the other one.
wideWindow.addEventListener('change', () => {
  sideMenu.close();
  window.dispatchEvent(new Event('redraw'));
});

const root = document.documentElement;
const savedTheme = localStorage.getItem(THEME_KEY);
if (savedTheme) root.dataset.theme = savedTheme;
byId('theme').onclick = () => {
  const isDark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = isDark ? 'light' : 'dark';
  localStorage.setItem(THEME_KEY, root.dataset.theme);
};

onUpgradeBlocked((blocked) => say(blocked ? UPGRADE_BLOCKED : ''));
navigator.storage?.persist?.().catch(console.error);
// While developing on localhost a cached copy would hide edits.
if (location.hostname !== 'localhost') navigator.serviceWorker?.register('sw.js').catch(console.error);
startDaily();
startBackupPanel();
useStepControls(routineControl);
startCapture();
// Photos of a removed note are kept while the app is open, so that Undo can bring them back.
removePhotosOfRemovedNotes().catch(console.error);
Promise.all([recoverUnsaved(), loadCurrency(), loadAppearance()]).catch(console.error).finally(route);
