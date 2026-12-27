import { localDate, dayLabel, parseNumber } from './trackers.js';
import { fullDate } from './due.js';
import { measurementChart } from './charts.js';
import { preferenceOf } from './units.js';
import {
  MEASUREMENT, MEASURED_PARTS, PARTS, lengthRules, shownLength, chosenParts, planTogglePart, readingsOfPart,
  lastMeasured, parseMeasurements, planMeasure, planEditMeasurement,
} from './measurements.js';
import { el, button, field, say, note, reconcile, twoStep, isRepeatTap, saveThenRefresh } from './ui.js';
import { changeTracker } from './store.js';
import { figure, forgetFigures, rangePicker } from './chartspage.js';

const SAVE_FAILED = "Couldn't save that measurement. Try again.";
const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
const EARLIEST_DATE = '2000-01-01';
const NONE_ENTERED = 'Enter at least one measurement.';
const WILL_REPLACE = 'Saving replaces what is already logged for that day, for the parts you fill in.';

const isLoggable = (date) => date >= EARLIEST_DATE && date <= localDate();
const dateInput = (value) => el('input', { type: 'date', min: EARLIEST_DATE, max: localDate(), defaultValue: value });
const numberInput = (properties = {}) =>
  el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', ...properties });

const lengthText = (value, unit) => `${shownLength(value, unit)} ${unit}`;

const write = (tracker, plan, refresh) =>
  saveThenRefresh(() => changeTracker(tracker.id, plan), refresh, SAVE_FAILED, LOAD_FAILED);

function readingForm(part, record, unit, { save, cancel }) {
  const day = dateInput(record.date);
  const length = numberInput({ defaultValue: String(shownLength(record.value, unit)) });
  const form = el('form', { className: 'due-form', noValidate: true },
    field('Date', day), field(`${part.label}, ${unit}`, length),
    el('div', { className: 'actions' }, el('button', { type: 'submit' }, 'Save'), button('Cancel', cancel)));
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!isLoggable(day.value)) return say('Choose a date up to today.');
    let value;
    if (length.value !== length.defaultValue) {
      const parsed = parseNumber(length.value, lengthRules(unit));
      if (parsed.error || parsed.value === null) return say(`${part.label}: ${parsed.error ?? 'Enter a number.'}`);
      value = { part: part.key, length: parsed.value, unit };
    }
    saving = true;
    await save({ id: record.id, date: day.value, value });
    saving = false;
  };
  return form;
}

function readingRow(part, record, unit, { refresh, afterRemove }) {
  const day = dayLabel(record.date, localDate());
  const name = `${part.label.toLowerCase()}, ${day}`;
  const element = el('li', {});

  const showText = () => {
    const edit = button('Edit', showForm, { 'aria-label': `Edit ${name}` });
    element.replaceChildren(
      el('div', { className: 'latest' },
        el('span', { className: 'item-name' }, day), el('span', {}, lengthText(record.value, unit))),
      el('div', { className: 'actions' }, edit, twoStep({
        action: `remove ${record.id}`, trigger: 'Remove', question: 'Remove this measurement?', confirm: 'Remove',
        className: 'remove', 'aria-label': `Remove ${name}`,
        async run() {
          await write(MEASUREMENT, (records) => records
            .filter(({ id, deleted }) => id === record.id && !deleted)
            .map((saved) => ({ ...saved, value: null, deleted: true })), refresh);
          afterRemove();
        },
      })));
    return edit;
  };
  function showForm() {
    const cancel = () => {
      say('');
      showText().focus();
    };
    const save = async (fields) => {
      let plan;
      const saved = await write(MEASUREMENT, (records) => {
        plan = planEditMeasurement(records, fields);
        return plan.writes;
      }, refresh);
      if (!saved) return;
      if (plan.clash) {
        return say(`There is already a ${part.label.toLowerCase()} measurement for ${fullDate(fields.date)}.`);
      }
      // A save that changes nothing shown leaves the row in place, so the form has to close itself.
      if (element.isConnected) cancel();
    };
    element.replaceChildren(readingForm(part, record, unit, { save, cancel }));
    element.querySelector('input').focus();
  }
  showText();
  return element;
}

function partSection(part) {
  const heading = el('h2', { tabIndex: -1 }, part.label);
  const latest = el('p', {});
  const chart = el('div', {});
  const list = el('ul', { className: 'due-items' });
  const fold = el('details', {}, el('summary', { 'aria-label': `Readings: ${part.label}` }, 'Readings'), list);
  return { element: el('section', {}, heading, latest, chart, fold), heading, latest, chart, list };
}

function entryField(part) {
  const lastId = `last-${part.key}`;
  const input = numberInput({ 'aria-describedby': lastId });
  const labelled = field(part.label, input);
  const last = el('span', { className: 'hint', id: lastId });
  return { element: el('div', {}, labelled, last), input, labelled, last };
}

export function measurementsView(refresh) {
  let records = [];
  let unit;
  let parts = [];
  let days;
  let opened = false;

  const lastDate = el('p', {});
  const toggles = PARTS.map(({ key, label }) => button(label, () => {
    if (isRepeatTap(`measure ${key}`)) return;
    write(MEASURED_PARTS, (saved) => planTogglePart(saved, key, localDate()), refresh);
  }, { 'aria-pressed': 'false' }));
  const chooser = el('details', {}, el('summary', {}, 'Choose what to measure'),
    el('div', { className: 'actions', role: 'group', 'aria-label': 'Parts to measure' }, ...toggles));

  const day = dateInput(localDate());
  const fields = new Map(PARTS.map((part) => [part.key, entryField(part)]));
  const replaces = el('p', { className: 'hint' }, WILL_REPLACE);
  const form = el('form', { className: 'due-form', noValidate: true },
    field('Date', day), ...[...fields.values()].map(({ element }) => element), replaces,
    el('div', { className: 'actions' }, el('button', { type: 'submit' }, 'Save')));

  function showForDate() {
    const today = localDate();
    let taken = false;
    for (const part of PARTS) {
      const { element, labelled, last } = fields.get(part.key);
      element.hidden = !parts.includes(part.key);
      labelled.firstChild.data = `${part.label}, ${unit}`;
      const readings = readingsOfPart(records, part.key, today);
      const earlier = readings.filter(({ date }) => date < day.value).at(-1);
      last.textContent = earlier ? `Last: ${lengthText(earlier.value, unit)}, ${fullDate(earlier.date)}` : '';
      taken ||= !element.hidden && readings.some(({ date }) => date === day.value);
    }
    replaces.hidden = !taken;
  }
  day.oninput = showForDate;

  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!isLoggable(day.value)) return say('Choose a date up to today.');
    const texts = Object.fromEntries(parts.map((key) => [key, fields.get(key).input.value]));
    const { lengths, error, part } = parseMeasurements(texts, unit);
    if (error) {
      fields.get(part).input.focus();
      return say(error);
    }
    if (!lengths.length) return say(NONE_ENTERED);
    const date = day.value;
    saving = true;
    if (await write(MEASUREMENT, () => planMeasure(date, lengths), refresh)) {
      form.reset();
      showForDate();
    }
    saving = false;
  };

  const sections = new Map(PARTS.map((part) => [part.key, partSection(part)]));

  function drawCharts() {
    forgetFigures();
    const today = localDate();
    for (const { key, label } of PARTS) {
      const section = sections.get(key);
      if (section.element.hidden) continue;
      const points = readingsOfPart(records, key, today)
        .map(({ date, value }) => ({ date, value: shownLength(value, unit) }));
      const drawn = measurementChart(points, today, days);
      section.chart.replaceChildren(drawn
        ? figure(`${label}, ${unit}`, drawn, { titled: false })
        : note('Nothing to chart in this range yet.'));
    }
  }
  const range = rangePicker((picked) => {
    days = picked;
    drawCharts();
  });

  function showSection(part) {
    const today = localDate();
    const section = sections.get(part.key);
    const readings = readingsOfPart(records, part.key, today);
    section.element.hidden = !parts.includes(part.key) || !readings.length;
    const newest = readings.at(-1);
    section.latest.textContent = newest ? `Latest: ${lengthText(newest.value, unit)}, ${fullDate(newest.date)}` : '';
    const afterRemove = () => {
      if (section.element.hidden) fields.get(part.key).input.focus();
    };
    reconcile(section.list, [...readings].reverse().map((record) => ({
      key: record.id,
      signature: JSON.stringify([today, record.value, unit]),
      build: () => readingRow(part, record, unit, { refresh, afterRemove }),
    })), section.heading);
  }

  const noUnit = el('p', { className: 'hint' }, 'Choose cm or inches in ', el('a', { href: '#/units' }, 'Settings'), ' first.');
  const body = el('div', {}, lastDate, chooser, form, range.element,
    ...[...sections.values()].map(({ element }) => element));

  return {
    element: el('div', {}, noUnit, body),
    show(saved) {
      records = saved;
      unit = preferenceOf(records).length;
      noUnit.hidden = Boolean(unit);
      body.hidden = !unit;
      if (!unit) return;
      const today = localDate();
      parts = chosenParts(records);
      if (!opened) chooser.open = !parts.length;
      opened = true;
      toggles.forEach((node, index) => node.setAttribute('aria-pressed', String(parts.includes(PARTS[index].key))));
      const last = lastMeasured(records, parts, today);
      lastDate.hidden = !last;
      lastDate.textContent = last ? `Last measured ${fullDate(last)}` : '';
      day.max = today;
      form.hidden = !parts.length;
      showForDate();
      for (const part of PARTS) showSection(part);
      range.element.hidden = [...sections.values()].every(({ element }) => element.hidden);
      range.show();
    },
  };
}
