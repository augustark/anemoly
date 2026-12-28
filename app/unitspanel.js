import { localDate, setCurrency } from './trackers.js';
import {
  UNITS, WEIGHT_UNITS, LENGTH_UNITS, preferenceOf, currencyOf, planUnit, planLength, planCurrency,
} from './units.js';
import { el, button, saveThenRefresh } from './ui.js';
import { changeTracker, entriesOfTrackers } from './store.js';

const SAVE_FAILED = "Couldn't save that setting. Try again.";
const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
const WEIGHT_HINT = 'Changes how weights are shown. Each one keeps the unit it was logged in.';
const FIRST_LENGTH = 'Choose cm or inches first.';
const LATER_LENGTH = 'Changes how measurements are shown. Each one keeps the unit it was logged in.';
const CURRENCY_HINT = 'Marks money amounts. Nothing is converted.';
const LENGTH_LABELS = { cm: 'cm', in: 'inches' };

const loadRecords = () => entriesOfTrackers([UNITS.id]);

export const loadCurrency = async () => setCurrency(currencyOf(await loadRecords()));

const savePreference = (plan, refresh) =>
  saveThenRefresh(() => changeTracker(UNITS.id, plan), refresh, SAVE_FAILED, LOAD_FAILED);

const section = (title, hint, ...content) => el('section', { className: 'card' }, el('h2', {}, title), ...content, hint);

const choices = (name, ...buttons) => el('div', { className: 'switch', role: 'group', 'aria-label': name }, ...buttons);

const pressUnit = (buttons, units, chosen) =>
  buttons.forEach((node, index) => node.setAttribute('aria-pressed', String(chosen === units[index])));

function weightControl(refresh) {
  const buttons = WEIGHT_UNITS.map((unit) => button(unit,
    () => savePreference((records) => planUnit(records, unit, localDate()), refresh), { 'aria-pressed': 'false' }));
  return {
    element: section('Weight unit', el('p', { className: 'hint' }, WEIGHT_HINT), choices('Weight unit', ...buttons)),
    show: (records) => pressUnit(buttons, WEIGHT_UNITS, preferenceOf(records).weight),
  };
}

function lengthControl(refresh) {
  const hint = el('p', { className: 'hint' });
  const buttons = LENGTH_UNITS.map((unit) => button(LENGTH_LABELS[unit],
    () => savePreference((records) => planLength(records, unit, localDate()), refresh), { 'aria-pressed': 'false' }));
  return {
    element: section('Length unit', hint, choices('Length unit', ...buttons)),
    show(records) {
      const chosen = preferenceOf(records).length;
      hint.textContent = chosen ? LATER_LENGTH : FIRST_LENGTH;
      pressUnit(buttons, LENGTH_UNITS, chosen);
    },
  };
}

function currencyControl() {
  const names = new Intl.DisplayNames(undefined, { type: 'currency' });
  const select = el('select', { 'aria-label': 'Currency' },
    el('option', { value: '' }, 'None'),
    ...Intl.supportedValuesOf('currency').map((code) => el('option', { value: code }, `${code}, ${names.of(code)}`)));
  // Reloaded so that no screen keeps amounts drawn with the old currency.
  select.onchange = () => savePreference((records) => planCurrency(records, select.value, localDate()), () => location.reload());
  return {
    element: section('Currency', el('p', { className: 'hint' }, CURRENCY_HINT), select),
    show(records) {
      select.value = currencyOf(records);
    },
  };
}

let controls;

export async function showUnitsSettings(container) {
  const records = await loadRecords();
  if (!controls) {
    const refresh = () => showUnitsSettings(container);
    controls = [weightControl(refresh), lengthControl(refresh), currencyControl()];
    container.replaceChildren(...controls.map(({ element }) => element));
  }
  controls.forEach((control) => control.show(records));
}
