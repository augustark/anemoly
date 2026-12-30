import { localDate, dayLabel, shiftDay } from './trackers.js';
import { dayAndMonth } from './due.js';
import { readingsOf } from './facts.js';
import { weekAverage } from './daily.js';
import { preferenceOf, inShownUnit, weightUnit } from './units.js';
import {
  MEASUREMENT, MEASURED_PARTS, PARTS, lengthRules, shownLength, chosenParts, planTogglePart, readingsOfPart,
  lastMeasured, parseMeasurements, planMeasure, planEditMeasurement,
} from './measurements.js';
import { el, button, field, say, note, saveWithUndo, saveThenRefresh, isRepeatTap, saving } from './ui.js';
import { openSheet } from './sheet.js';
import { dateSheet } from './pickers.js';
import { changeTracker, entriesOfTrackers } from './store.js';
import {
  section, small, latestReading, entryRows, mainButton, sheetRow, dotPlot, weightPlot, wholeCardPlot,
} from './trackerparts.js';
import { readingSheet } from './readingsheet.js';

const SAVE_FAILED = "Couldn't save that measurement. Try again.";
const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
const NONE_ENTERED = 'Enter at least one measurement.';
const RANGES = [{ days: 91, name: '3 months' }, { days: 182, name: '6 months' }, { days: 364, name: '1 year' }];
const PART_CHART_DAYS = 364;

const loadMeasurements = () => entriesOfTrackers([MEASUREMENT.id, MEASURED_PARTS.id]);
const lengthText = (value, unit) => `${shownLength(value, unit)} ${unit}`;

const noLengthUnit = () =>
  el('p', { className: 'small-note' }, 'Choose cm or inches in ', el('a', { href: '#/units' }, 'Settings'), ' first.');

export const switchOf = (label, names, chosen, choose) => el('div', { className: 'switch', role: 'group', 'aria-label': label },
  ...names.map((name, index) => button(name, () => choose(index), { 'aria-pressed': String(index === chosen) })));

// Entering one day's tape readings. `records` must hold the measurements, the chosen parts and the units.
export function tapeSheet(records, refresh) {
  const today = localDate();
  const unit = preferenceOf(records).length;
  if (!unit) {
    const unitless = openSheet({ title: 'Measure with the tape', content: [noLengthUnit()], actions: [button('Close', () => unitless.close())] });
    unitless.addEventListener('click', ({ target }) => target.closest('a') && unitless.close());
    return;
  }
  let saved = records;
  let date = today;
  const day = el('div', {});
  const inputs = new Map(PARTS.map(({ key, label }) => {
    const input = el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off' });
    const last = el('span', { className: 'small-note' });
    return [key, { input, last, element: el('div', {}, field(`${label}, ${unit}`, input), last) }];
  }));
  const toggles = PARTS.map(({ key, label }) => button(label, async () => {
    if (isRepeatTap(`measure ${key}`)) return;
    const written = await saveThenRefresh(() => changeTracker(MEASURED_PARTS.id,
      (current) => planTogglePart(current, key, today)), refresh, SAVE_FAILED, LOAD_FAILED);
    if (!written) return;
    saved = await loadMeasurements();
    draw();
  }));
  const chooser = el('details', {}, el('summary', {}, 'Choose what to measure'),
    el('div', { className: 'actions', role: 'group', 'aria-label': 'Parts to measure' }, ...toggles));

  function draw() {
    const parts = chosenParts(saved);
    day.replaceChildren(sheetRow('Day', dayLabel(date, today),
      () => dateSheet({ title: 'Day', start: date, max: today }, (chosen) => {
        if (!chosen) return;
        date = chosen;
        draw();
      })));
    let taken = false;
    for (const [index, { key }] of PARTS.entries()) {
      const { element, last } = inputs.get(key);
      element.hidden = !parts.includes(key);
      toggles[index].setAttribute('aria-pressed', String(parts.includes(key)));
      const readings = readingsOfPart(saved, key, today);
      const earlier = readings.filter((reading) => reading.date < date).at(-1);
      last.textContent = earlier ? `Last: ${lengthText(earlier.value, unit)}, ${dayAndMonth(earlier.date)}` : '';
      taken ||= parts.includes(key) && readings.some((reading) => reading.date === date);
    }
    replaces.hidden = !taken;
    save.disabled = !parts.length;
  }

  const replaces = small('Saving replaces what is already logged for that day, for the parts you fill in.');
  const save = mainButton('Save', async () => {
    const texts = Object.fromEntries(chosenParts(saved).map((key) => [key, inputs.get(key).input.value]));
    const { lengths, error, part } = parseMeasurements(texts, unit);
    if (error) {
      inputs.get(part).input.focus();
      return say(error);
    }
    if (!lengths.length) return say(NONE_ENTERED);
    dialog.close();
    await saveWithUndo('Measurements saved.',
      saving(MEASUREMENT.id, () => planMeasure(date, lengths)), loadMeasurements, refresh);
  });
  const dialog = openSheet({
    title: 'Measure with the tape',
    content: [day, ...[...inputs.values()].map(({ element }) => element), replaces, chooser],
    actions: [save, button('Close', () => dialog.close())],
  });
  draw();
  chooser.open = !chosenParts(saved).length;
}

function editReading(part, record, unit, refresh) {
  const today = localDate();
  const shown = String(shownLength(record.value, unit));
  const remove = () => saveWithUndo(`${part.label} removed.`,
    saving(MEASUREMENT.id, (records) => records
      .filter(({ id, deleted }) => id === record.id && !deleted)
      .map((saved) => ({ ...saved, value: null, deleted: true }))), loadMeasurements, refresh);
  readingSheet({
    title: part.label,
    unit,
    rules: lengthRules(unit),
    hasDetails: false,
    draft: { date: record.date, typed: shown },
    save: async (draft, length) => {
      const fields = { id: record.id, date: draft.date, value: draft.typed === shown ? undefined : { part: part.key, length, unit } };
      let clash = false;
      await saveWithUndo(`${part.label} saved.`, saving(MEASUREMENT.id, (records) => {
        const plan = planEditMeasurement(records, fields);
        clash = plan.clash;
        return plan.writes;
      }), loadMeasurements, refresh);
      if (clash) say(`There is already a ${part.label.toLowerCase()} measurement for ${dayLabel(fields.date, today)}.`);
    },
    remove,
  });
}

function partSheet(part, records, unit, refresh) {
  const today = localDate();
  const readings = readingsOfPart(records, part.key, today);
  const from = shiftDay(today, 1 - PART_CHART_DAYS);
  const points = readings.filter(({ date }) => date >= from)
    .map(({ date, value }) => ({ date, value: shownLength(value, unit) }));
  const dialog = openSheet({
    title: part.label,
    content: [
      ...(points.length > 1
        ? [dotPlot({ label: `${part.label} in ${unit}`, points, from: points[0].date, to: today, lines: [points] })]
        : []),
      entryRows([...readings].reverse().map((record) => ({
        key: record.id,
        name: dayLabel(record.date, today),
        value: lengthText(record.value, unit),
        label: `Edit ${part.label.toLowerCase()}, ${dayLabel(record.date, today)}`,
        onOpen: () => {
          dialog.close();
          editReading(part, record, unit, refresh);
        },
      }))),
    ],
    actions: [button('Close', () => dialog.close())],
  });
}

function changeText(readings, unit) {
  const [before, now] = readings.length > 1 ? readings.slice(-2) : [];
  if (!before) return undefined;
  const change = Math.round((shownLength(now.value, unit) - shownLength(before.value, unit)) * 10) / 10;
  const since = dayAndMonth(before.date);
  if (!change) return `Same as ${since}`;
  return `${Math.abs(change)} ${unit} ${change < 0 ? 'less' : 'more'} than ${since}`;
}

// With `only` it is one of the two, 0 for the weight or 1 for the tape, without the switch between them.
export function measurementsView(refresh, only) {
  const element = el('div', {});
  let tab = only ?? 0;
  let range = 0;
  let records = [];

  function weightPanel() {
    const today = localDate();
    const readings = readingsOf(inShownUnit(records), 'weight', today);
    const unit = weightUnit(records);
    const [date] = [...readings].at(-1) ?? [];
    if (!date) return [note('No weights yet. Tap + to add one.')];
    const average = weekAverage(readings, date);
    const { days } = RANGES[range];
    const then = shiftDay(today, -days);
    const earlier = weekAverage(readings, then);
    const change = average !== null && earlier !== null ? Math.round((average - earlier) * 10) / 10 : null;
    return [
      ...(average === null ? [] : latestReading('7-day average', `${average.toFixed(1)} ${unit}`)),
      switchOf('Range', RANGES.map(({ name }) => name), range, (chosen) => {
        range = chosen;
        draw();
      }),
      ...(change === null ? []
        : [el('p', { className: 'muted' }, `${Math.abs(change)} ${unit} ${change < 0 ? 'lower' : 'higher'} than on ${dayAndMonth(then)}`)]),
      weightPlot(readings, today, days, unit, undefined, wholeCardPlot()),
      small('Line: 7-day average. Dot: today. Shaded: your usual, from the 4 weeks before each week.'),
    ];
  }

  function tapePanel() {
    const today = localDate();
    const unit = preferenceOf(records).length;
    if (!unit) return [noLengthUnit()];
    const measure = el('div', { className: 'actions' }, mainButton('Measure with the tape', () => tapeSheet(records, refresh)));
    const measured = PARTS.map((part) => [part, readingsOfPart(records, part.key, today)]).filter(([, own]) => own.length);
    const last = lastMeasured(records, measured.map(([{ key }]) => key), today);
    if (!last) return [note('No tape readings yet.'), measure];
    return [
      section(dayLabel(last, today), entryRows(measured.map(([part, own]) => ({
        key: part.key,
        name: part.label,
        detail: [own.at(-1).date === last ? '' : dayAndMonth(own.at(-1).date), changeText(own, unit)].filter(Boolean).join('. '),
        value: lengthText(own.at(-1).value, unit),
        onOpen: () => partSheet(part, records, unit, refresh),
      })))),
      measure,
    ];
  }

  function draw() {
    const focused = [...element.querySelectorAll('.switch button')].indexOf(document.activeElement);
    element.replaceChildren(
      ...(only === undefined ? [switchOf('Measurement', ['Weight', 'Tape'], tab, (chosen) => {
        tab = chosen;
        draw();
      })] : []),
      ...(tab ? tapePanel() : weightPanel()));
    element.querySelectorAll('.switch button')[focused]?.focus();
  }

  return {
    element,
    show(saved) {
      records = saved;
      draw();
    },
  };
}
