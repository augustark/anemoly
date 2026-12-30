import { TRACKERS, localDate, dayLabel, shiftDay } from './trackers.js';
import { readingsOf, recentMedian, monthMedians, WEIGHT_MONTH_READINGS, WEIGHT_NORMAL_READINGS } from './facts.js';
import { weekAverage, againstValue, usualBefore } from './daily.js';
import { UNITS, preferenceOf, inShownUnit, savedWeight, planSaveWeight, weightUnit } from './units.js';
import { el, button, note, saveWithUndo, setPageAdd, saving } from './ui.js';
import { openSheet } from './sheet.js';
import { entriesOfTrackers } from './store.js';
import {
  section, small, latestReading, entryRows, historyByWeek, fourWeeks, findingLink, findingsSection, 
  weightPlot, monthWord, usualBand, dayStrip, whole,
} from './trackerparts.js';
import { readingSheet } from './readingsheet.js';
import { timeText } from './pickers.js';
import { MEASUREMENT_IDS, lastMeasured, PART_KEYS } from './measurements.js';
import { measurementsView, tapeSheet } from './measurementspage.js';

const WEIGHT = TRACKERS.find(({ id }) => id === 'weight');
const CHART_DAYS = 30;
const PATTERNS_HASH = '#/tracker/weight/patterns';

// Saved records, so that editing starts from what was logged. Views convert for display.
const load = () => entriesOfTrackers([WEIGHT.id, UNITS.id, ...MEASUREMENT_IDS]);
const loadWeights = () => entriesOfTrackers([WEIGHT.id, UNITS.id]);

const weightsIn = (records) => readingsOf(inShownUnit(records), WEIGHT.id, localDate());

const kilos = (value, unit) => `${Number(value).toFixed(1)} ${unit}`;

const liveOn = (records, date) =>
  records.find((record) => record.trackerId === WEIGHT.id && record.date === date && !record.deleted);

const lastTape = (records) => {
  const date = lastMeasured(records, PART_KEYS, localDate());
  return date ? [small(`Last tape: ${dayLabel(date, localDate())}`)] : [];
};

const clockNow = () => new Date().toTimeString().slice(0, 5);

// The day's weight when `from` is given, or a new one.
function weightSheet(records, refresh, from, day = localDate()) {
  const today = localDate();
  const preference = preferenceOf(records);
  const unit = preference.weight;
  const readings = weightsIn(records);
  const original = from ? liveOn(records, from) : undefined;
  const shown = from ? String(readings.get(from)) : '';
  const latest = [...readings].at(-1);
  const others = (draft) => new Map([...readings].filter(([date]) => date !== from && date !== draft.date));
  readingSheet({
    title: 'Weight',
    unit,
    rules: WEIGHT,
    draft: { date: from ?? day, time: original ? original.time ?? '' : clockNow(), typed: shown, note: original?.note ?? '' },
    remark: (draft, value) => {
      if (value === null) {
        return latest ? `Last: ${kilos(latest[1], unit)}, ${dayLabel(latest[0], today).replace(/^(Today|Yesterday)/, (word) => word.toLowerCase())}.` : '';
      }
      const average = weekAverage(others(draft).set(draft.date, value), draft.date);
      if (average === null) return '';
      return `${againstValue(value, average, unit, 'your 7-day average')}${draft.date === today ? '' : ' that day'}.`;
    },
    replaces: (draft) => (draft.date !== from && readings.has(draft.date)
      ? `Replaces the ${kilos(readings.get(draft.date), unit)} already there.` : ''),
    save: (draft, value) => {
      const fields = {
        date: draft.date, from, time: draft.time, note: draft.note, replace: true,
        value: from && draft.typed === shown ? undefined : savedWeight(value, preference),
      };
      return saveWithUndo(`${kilos(value, unit)} saved.`,
        saving(WEIGHT.id, (current) => planSaveWeight(current, fields).writes), loadWeights, refresh);
    },
    remove: from && (() => saveWithUndo(`${dayLabel(from, today)} removed.`,
      saving(WEIGHT.id, (current) => current
        .filter((record) => record.date === from && !record.deleted)
        .map((record) => ({ ...record, value: null, deleted: true }))), loadWeights, refresh)),
  });
}

// The day's weight if it has one, or a new one for that day.
export async function weighNow(refresh, day = localDate()) {
  const records = await load();
  weightSheet(records, refresh, liveOn(records, day) ? day : undefined, day);
}

async function addSheet(refresh) {
  const records = await load();
  const choose = (open) => () => {
    dialog.close();
    open();
  };
  const dialog = openSheet({
    title: 'Add',
    content: [
      button('Weight', choose(() => weightSheet(records, refresh)), { className: 'main wide-button' }),
      button('Measure with the tape', choose(() => tapeSheet(records, refresh)), { className: 'wide-button' }),
      ...lastTape(records),
    ],
    actions: [button('Close', () => dialog.close())],
  });
}

const withAdd = (view) => (refresh) => {
  setPageAdd('Add a weight or a tape reading', () => addSheet(refresh));
  return view(refresh);
};

function comparedText(readings, date, value, unit) {
  const average = weekAverage(readings, date);
  if (average !== null) return againstValue(value, average, unit, 'your 7-day average');
  const before = [...readings.values()].at(-2);
  return before === undefined ? undefined : againstValue(value, before, unit, 'the reading before');
}

function overview() {
  const element = el('div', {});
  const finding = findingLink([WEIGHT.id], PATTERNS_HASH);
  return {
    element,
    show(records) {
      const today = localDate();
      const readings = weightsIn(records);
      const unit = weightUnit(records);
      const [date, value] = [...readings].at(-1) ?? [];
      if (!date) return element.replaceChildren(note('No weights yet. Tap + to add one.'), ...lastTape(records));
      const range = usualBefore(readings, today);
      const shade = range ? `Shaded: usual for you, ${range.low.toFixed(1)} to ${kilos(range.high, unit)}. ` : '';
      const earliest = shiftDay(today, 1 - 28);
      const weighed = [...readings.keys()].filter((day) => day >= earliest).length;
      element.replaceChildren(
        ...latestReading(dayLabel(date, today), kilos(value, unit), comparedText(readings, date, value, unit)),
        weightPlot(readings, today, CHART_DAYS, unit, range),
        small(`${shade}Line: 7-day average.${range ? ' Rings: outside your usual.' : ''}`),
        fourWeeks(today, (day) => readings.has(day), { label: 'Days you weighed', caption: `Weighed on ${weighed} of 28 days` }),
        ...lastTape(records),
        finding);
    },
  };
}

function historyWeeks(records, refresh) {
  const today = localDate();
  const readings = weightsIn(records);
  const unit = weightUnit(records);
  const preference = preferenceOf(records);
  const items = [...readings].reverse().map(([date, value]) => {
    const record = liveOn(records, date);
    const [before] = inShownUnit([{ ...record, value: record.was ?? record.value }, ...records.filter(({ id }) => id === UNITS.id)]);
    return {
      date, key: date, name: dayLabel(date, today), detail: record.time && timeText(record.time), note: record.note, value: kilos(value, unit),
      was: record.was === undefined || !preference.weight ? undefined : kilos(before.value, unit),
      label: `Edit the weight of ${dayLabel(date, today)}`,
      onOpen: () => weightSheet(records, refresh, date),
    };
  });
  return items.length
    ? historyByWeek(items, (week) => `${week.length} ${week.length === 1 ? 'reading' : 'readings'}`, today)
    : [note('No weights yet.')];
}

function historyView(refresh) {
  const element = el('div', {});
  return { element, show: (records) => element.replaceChildren(...historyWeeks(records, refresh)) };
}

function usualSection(records) {
  const today = localDate();
  const readings = weightsIn(records);
  const unit = weightUnit(records);
  const normal = recentMedian(readings, today, WEIGHT_NORMAL_READINGS);
  const { thisMonth, lastMonth } = monthMedians(readings, today, WEIGHT_MONTH_READINGS);
  const median = (name, value, detail) => ({
    name, detail, value: value === null ? 'Not yet' : kilos(value, unit),
  });
  return section('What is usual', entryRows([
    median('Normal weight', normal, normal === null ? `Needs ${WEIGHT_NORMAL_READINGS} readings in 8 weeks` : 'Middle of the last 8 weeks'),
    median(`Middle of ${monthWord(today)}`, thisMonth, thisMonth === null ? `Needs ${WEIGHT_MONTH_READINGS} readings` : undefined),
    median(`Middle of ${monthWord(shiftDay(`${today.slice(0, 7)}-01`, -1))}`, lastMonth, lastMonth === null ? `Needs ${WEIGHT_MONTH_READINGS} readings` : undefined),
  ]));
}

function patternsView() {
  const element = el('div', {});
  return {
    element,
    show: (records) => element.replaceChildren(usualSection(records), findingsSection([WEIGHT.id], 'Weight')),
  };
}

function widePage(refresh) {
  const findings = findingsSection([WEIGHT.id], 'Weight', 'Finding');
  const chart = measurementsView(refresh, 0);
  const tape = measurementsView(refresh, 1);
  const chartCard = whole(section('Your weight', chart.element));
  const tapeCard = section('Tape', tape.element);
  return (records) => {
    const today = localDate();
    const readings = weightsIn(records);
    const unit = weightUnit(records);
    const [date, value] = [...readings].at(-1) ?? [];
    setPageAdd('Add a weight', () => weightSheet(records, refresh));
    chart.show(records);
    tape.show(records);
    const range = date && usualBefore(readings, today);
    const weighed = [...readings.keys()].filter((day) => day > shiftDay(today, -28)).length;
    return {
      main: [
        el('section', {}, ...(date ? [
          ...latestReading(dayLabel(date, today), kilos(value, unit), comparedText(readings, date, value, unit)),
          ...(range ? [usualBand({
            from: Math.min(range.low, value) - 1, to: Math.max(range.high, value) + 1, low: range.low, high: range.high, now: value,
            text: `Usual for you: ${range.low.toFixed(1)} to ${kilos(range.high, unit)}`,
          })] : []),
          el('h3', {}, 'Last 4 weeks'),
          dayStrip(today, (day) => readings.has(day), 'Days you weighed'),
          small(`Weighed on ${weighed} of 28 days`),
        ] : [note('No weights yet. The + button adds one.')])),
        findings,
        chartCard,
        usualSection(records),
        tapeCard,
      ],
      side: [section('History', ...historyWeeks(records, refresh))],
    };
  };
}

export const WEIGHT_PAGES = {
  load,
  wide: widePage,
  pages: [
    { path: '', label: 'Overview', view: withAdd(overview) },
    { path: 'measurements', label: 'Measurements', view: withAdd(measurementsView) },
    { path: 'history', label: 'History', view: withAdd(historyView) },
    { path: 'patterns', label: 'Patterns', view: withAdd(patternsView) },
  ],
};
