import { TRACKERS, localDate } from './trackers.js';
import { APPEARANCE, appearanceOf, planAppearance } from './appearance.js';
import { setWeekStart } from './workout.js';
import { byId, el, button, say, enqueue, isOn, saveThenRefresh } from './ui.js';
import { entriesOfTrackers, changeTracker, getSettings, putSetting } from './store.js';

const SETTING_FAILED = "Couldn't save that setting. Try again.";
const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
// A longer name takes both columns, so it is not broken over two lines.
const LONGEST_IN_A_COLUMN = 11;
const SUNDAY_IN_WEEKDAYS = 6;
const NAME_HINTS = { always: 'Each icon has its name under it.', holding: 'Icons only. The name shows when you hold and slide.' };
const WEEK_NAMES = { monday: 'Monday', sunday: 'Sunday' };

const loadRecords = () => entriesOfTrackers([APPEARANCE.id]);

function apply(records) {
  const { weekStart, barNames } = appearanceOf(records);
  setWeekStart(weekStart === 'sunday' ? SUNDAY_IN_WEEKDAYS : 0);
  document.documentElement.dataset.barNames = barNames;
}

export const loadAppearance = async () => apply(await loadRecords());

async function changeSetting(id, change) {
  const settings = await getSettings();
  await putSetting({ ...settings.get(id), id, ...change });
}

const toggleRow = (name, toggle, className = '') => el('label', { className: `switch-row ${className}` }, el('span', {}, name), toggle);

function trackerToggle(tracker, settings, isAlone) {
  const toggle = el('input', { type: 'checkbox', role: 'switch', checked: isOn(tracker, settings) });
  toggle.onchange = () => {
    const on = toggle.checked;
    enqueue(async () => {
      try {
        await changeSetting(tracker.id, { on });
        say('');
      } catch (error) {
        toggle.checked = !on;
        throw error;
      }
    }, SETTING_FAILED);
  };
  return el('li', { className: isAlone ? 'both-columns' : '' }, toggleRow(tracker.label, toggle));
}

const fitsColumn = ({ label }) => label.length <= LONGEST_IN_A_COLUMN;

// Two short names share a row; a longer one, or one left over, has the row to itself.
function trackerItems(trackers, settings) {
  const rows = [];
  for (const tracker of trackers) {
    const last = rows.at(-1);
    if (last?.length === 1 && fitsColumn(last[0]) && fitsColumn(tracker)) last.push(tracker);
    else rows.push([tracker]);
  }
  return rows.flatMap((row) => row.map((tracker) => trackerToggle(tracker, settings, row.length === 1)));
}

export function showTrackersSettings() {
  return enqueue(async () => {
    const settings = await getSettings();
    const domains = Map.groupBy(TRACKERS, (tracker) => tracker.domain);
    byId('tracker-list').replaceChildren(...[...domains].map(([domain, trackers]) =>
      el('section', { className: 'card' }, el('h2', {}, domain), el('ul', {}, ...trackerItems(trackers, settings)))));
  }, LOAD_FAILED);
}

let controls;

function appearanceControls() {
  const save = (change) => saveThenRefresh(
    () => changeTracker(APPEARANCE.id, (records) => planAppearance(records, change, localDate())),
    showAppearanceSettings, SETTING_FAILED, LOAD_FAILED);
  const names = el('input', { type: 'checkbox', role: 'switch' });
  names.onchange = () => save({ barNames: names.checked ? 'always' : 'holding' });
  const nameHint = el('p', { className: 'hint', role: 'status' });
  const days = Object.entries(WEEK_NAMES).map(([day, name]) =>
    button(name, () => save({ weekStart: day }), { value: day, 'aria-pressed': 'false' }));
  return {
    elements: [
      el('section', { className: 'card' }, toggleRow('Names in the bar', names), nameHint),
      el('section', { className: 'card' }, el('h2', {}, 'Week starts on'),
        el('div', { className: 'switch', role: 'group', 'aria-label': 'Week starts on' }, ...days),
        el('p', { className: 'hint' }, 'The Calendar and every chart with weekdays use it.')),
    ],
    show({ weekStart, barNames }) {
      names.checked = barNames === 'always';
      nameHint.textContent = NAME_HINTS[barNames];
      for (const node of days) node.setAttribute('aria-pressed', String(node.value === weekStart));
    },
  };
}

export async function showAppearanceSettings() {
  const records = await loadRecords();
  apply(records);
  if (!controls) {
    controls = appearanceControls();
    byId('appearance').replaceChildren(...controls.elements);
  }
  controls.show(appearanceOf(records));
}
