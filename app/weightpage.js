import { TRACKERS, localDate, dayLabel, parseNumber } from './trackers.js';
import { fullDate } from './due.js';
import { weightChart } from './charts.js';
import { latestReading } from './conditions.js';
import { WEIGHT_MONTH_READINGS, WEIGHT_NORMAL_READINGS, readingsOf, recentMedian, monthMedians } from './facts.js';
import { measured } from './compare.js';
import {
  UNITS, preferenceOf, inShownUnit, savedWeight, planSaveWeight, nameWithUnit, weightUnit,
} from './units.js';
import { el, button, field, say, factList, note, reconcile, twoStep, saveThenRefresh } from './ui.js';
import { entriesOfTrackers, changeTracker } from './store.js';
import { figure, forgetFigures, rangePicker } from './chartspage.js';
import { unitsControl } from './unitspanel.js';
import { MEASUREMENT_IDS } from './measurements.js';
import { measurementsView } from './measurementspage.js';

const WEIGHT = TRACKERS.find(({ id }) => id === 'weight');
const SAVE_FAILED = "Couldn't save that reading. Try again.";
const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
const EARLIEST_DATE = '2000-01-01';

// Saved records, so that editing starts from what was logged. Views convert for display.
const load = () => entriesOfTrackers([WEIGHT.id, UNITS.id, ...MEASUREMENT_IDS]);

const weightText = (value, unit) => [value, unit].filter((part) => part !== undefined).join(' ');

function overview(refresh) {
  const latest = el('section', {});
  const chart = el('div', {});
  let shown = [];
  const range = rangePicker((days) => {
    forgetFigures();
    const drawn = weightChart(shown, localDate(), days);
    chart.replaceChildren(drawn
      ? figure(nameWithUnit(WEIGHT.label, weightUnit(shown)), drawn)
      : note('Nothing to chart in this range yet.'));
  });
  const trend = el('div', {}, range.element, chart);
  const units = unitsControl(refresh);
  return {
    element: el('div', {}, latest, trend, units.element),
    show(records) {
      shown = inShownUnit(records);
      const reading = latestReading(WEIGHT, shown, localDate());
      latest.replaceChildren(reading
        ? factList([['Latest', reading.latest], ['Before', reading.previous]]
          .filter(([, entry]) => entry)
          .map(([name, { text, when }]) => [name, `${text}, ${when}`]))
        : note('No weights yet. Add one in History or on the Log.'));
      trend.hidden = !reading;
      if (reading) range.show();
      units.show(records);
    },
  };
}

function weightForm({ date, amount, preference, save, cancel }) {
  const today = localDate();
  const day = el('input', { type: 'date', min: EARLIEST_DATE, max: today, defaultValue: date ?? today });
  const weight = el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', defaultValue: String(amount ?? '') });
  const weightField = field(nameWithUnit('Weight', preference()?.weight), weight);
  const form = el('form', { className: 'due-form', noValidate: true },
    field('Date', day), weightField,
    el('div', { className: 'actions' },
      el('button', { type: 'submit' }, date ? 'Save' : 'Add'),
      ...(cancel ? [button('Cancel', cancel)] : [])));
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!(day.value >= EARLIEST_DATE && day.value <= localDate())) return say('Choose a date up to today.');
    const parsed = parseNumber(weight.value, WEIGHT);
    if (parsed.error || parsed.value === null) return say(`Weight: ${parsed.error ?? 'Enter a number.'}`);
    const untouched = date && weight.value === weight.defaultValue;
    saving = true;
    const saved = await save({
      date: day.value, from: date, value: untouched ? undefined : savedWeight(parsed.value, preference()),
    });
    if (saved && !date) form.reset();
    saving = false;
  };
  return {
    element: form,
    rename: () => {
      weightField.firstChild.data = nameWithUnit('Weight', preference()?.weight);
    },
  };
}

function historyRow({ date, value }, { preference, save, remove }) {
  const today = localDate();
  const day = dayLabel(date, today);
  const unit = preference()?.weight;
  const element = el('li', {});

  const showText = () => {
    const edit = button('Edit', showForm, { 'aria-label': `Edit weight, ${day}` });
    element.replaceChildren(
      el('div', { className: 'latest' }, el('span', { className: 'item-name' }, day), el('span', {}, weightText(value, unit))),
      el('div', { className: 'actions' }, edit, twoStep({
        action: `remove weight ${date}`, trigger: 'Remove', question: 'Remove this weight?', confirm: 'Remove',
        className: 'remove', 'aria-label': `Remove weight, ${day}`,
        run: () => remove(date),
      })));
    return edit;
  };
  function showForm() {
    const cancel = () => {
      say('');
      showText().focus();
    };
    const saveEdit = async (fields) => {
      const written = await save(fields);
      // A save that changes nothing shown leaves the row in place, so the form has to close itself.
      if (written && element.isConnected) cancel();
      return Boolean(written);
    };
    element.replaceChildren(weightForm({ date, amount: value, preference, save: saveEdit, cancel }).element);
    element.querySelector('input').focus();
  }
  showText();
  return element;
}

function historyView(refresh) {
  const heading = el('h2', { tabIndex: -1 }, 'All weights');
  const list = el('ul', { className: 'due-items' });
  const empty = note('No weights yet.');
  let preferred = null;
  const preference = () => preferred;

  // Resolves to the records written, or to nothing when the weight was not saved.
  async function save(fields) {
    let plan;
    const saved = await saveThenRefresh(() => changeTracker(WEIGHT.id, (records) => {
      plan = planSaveWeight(records, fields);
      return plan.writes;
    }), refresh, SAVE_FAILED, LOAD_FAILED);
    if (!saved) return undefined;
    if (plan.clash) return say(`There is already a weight for ${fullDate(fields.date)}.`);
    return plan.writes;
  }

  const remove = (date) => saveThenRefresh(() => changeTracker(WEIGHT.id, (records) => records
    .filter((record) => record.date === date && !record.deleted)
    .map((record) => ({ ...record, value: null, deleted: true }))), refresh, SAVE_FAILED, LOAD_FAILED);

  const add = weightForm({ preference, save: async (fields) => Boolean(await save(fields)) });

  return {
    element: el('div', {},
      el('details', {}, el('summary', {}, 'Add a weight'), add.element), heading, empty, list),
    show(records) {
      const today = localDate();
      preferred = preferenceOf(records);
      add.rename();
      const readings = [...readingsOf(inShownUnit(records), WEIGHT.id, today)].reverse();
      empty.hidden = readings.length > 0;
      reconcile(list, readings.map(([date, value]) => ({
        key: date,
        signature: JSON.stringify([today, value, preferred?.weight]),
        build: () => historyRow({ date, value }, { preference, save, remove }),
      })), heading);
    },
  };
}

function patternsView() {
  const element = el('div', {});
  return {
    element,
    show(records) {
      const today = localDate();
      const shown = inShownUnit(records);
      const unit = weightUnit(records);
      const readings = readingsOf(shown, WEIGHT.id, today);
      const normal = recentMedian(readings, today, WEIGHT_NORMAL_READINGS);
      const { thisMonth, lastMonth } = monthMedians(readings, today, WEIGHT_MONTH_READINGS);
      const month = (value) => (value === null ? `Needs ${WEIGHT_MONTH_READINGS} readings` : measured(value, unit));
      element.replaceChildren(
        factList([
          ['Normal weight', normal === null
            ? `Needs ${WEIGHT_NORMAL_READINGS} readings in the last 8 weeks.`
            : measured(normal, unit)],
          ['This month', month(thisMonth)],
          ['Last month', month(lastMonth)],
        ]),
        el('p', { className: 'hint' }, 'Each is the middle value of those readings.'));
    },
  };
}

export const WEIGHT_PAGES = {
  load,
  pages: [
    { path: '', label: 'Overview', view: overview },
    { path: 'measurements', label: 'Measurements', view: measurementsView },
    { path: 'history', label: 'History', view: historyView },
    { path: 'patterns', label: 'Patterns', view: patternsView },
  ],
};
