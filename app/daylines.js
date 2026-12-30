// Trackers drawn on one line of days, so that what moved together lines up. Only wide windows have the room.
import { shiftDay, localDate, dayLabel, formatNumber } from './trackers.js';
import { dayAndMonth, daysUntil, fullDate } from './due.js';
import { chartFor } from './charts.js';
import { readingsOf } from './facts.js';
import { lengthText } from './sleep.js';
import { withWeightUnit } from './units.js';
import { comparedWords } from './compare.js';
import { trackerName } from './trackerpage.js';
import { USUAL_BAND, showAsUsual } from './chartspage.js';
import { svg, percent } from './trackerparts.js';
import { el, withUnits } from './ui.js';

const LINE_HEIGHT = 64;
const BARS_HEIGHT = 44;
const ROW_HEIGHT = 13;
const EDGE = 6;
const LONGEST_WITH_DOTS = 30;
const DAYS_BETWEEN_NAMES = 4;

const heightOf = ({ form, rows }) => ({ grid: () => rows.length * ROW_HEIGHT + EDGE, bars: () => BARS_HEIGHT, line: () => LINE_HEIGHT })[form]();

const wordsOf = (tracker, text) => (tracker.id === 'sleep' ? lengthText(Math.round(parseFloat(text) * 60)) : text);

const placeOf = (slot, days) => percent((slot + 0.5) / days);

function scaleOf(chart, height, unit) {
  if (chart.form === 'grid') {
    const y = (row) => EDGE / 2 + (row + 0.5) * ROW_HEIGHT;
    const middle = (chart.rows.length - 1) / 2;
    const isNamed = (row) => chart.rows.length > 1 && (row === 0 || row === middle || row === chart.rows.length - 1);
    return { y, names: chart.rows.map((name, row) => [name, y(row)]).filter((_, row) => isNamed(row)), rules: chart.rows.map((_, row) => y(row)) };
  }
  const [low, high] = [chart.ticks[0], chart.ticks.at(-1)];
  const y = (value) => EDGE + (height - 2 * EDGE) * (1 - (value - low) / (high - low));
  return { y, names: [...new Set(chart.ticks.length === 3 ? chart.ticks : [low, high])].map((tick) => [`${formatNumber(tick)}${unit}`, y(tick)]), rules: chart.ticks.map(y) };
}

const rule = (y) => svg('line', { x1: 0, x2: '100%', y1: y, y2: y, class: 'grid' });

// A box for lines, which can't be placed in percentages.
const stretched = (height, days, ...lines) => svg('svg', { viewBox: `0 0 ${days} ${height}`, width: '100%', height, preserveAspectRatio: 'none' }, ...lines);

function marksOf(chart, days, height, y) {
  const width = percent(Math.min(0.62 / days, 0.02));
  const left = (slot) => `calc(${placeOf(slot, days)} - ${width} / 2)`;
  if (chart.form === 'grid') {
    return chart.cells.map(({ slot, row }) => svg('rect', { class: 'mark', y: y(row) - 4, height: 8, rx: 2, style: `x: ${left(slot)}; width: ${width}` }));
  }
  if (chart.form === 'bars') {
    return chart.points.map(({ slot, value }) => svg('rect', { class: 'mark', y: y(value), height: Math.max(1, y(0) - y(value)), rx: 1.5, style: `x: ${left(slot)}; width: ${width}` }));
  }
  const isOutside = (value) => chart.usual && (value < chart.usual.low || value > chart.usual.high);
  const band = chart.usual ? [
    svg('rect', { class: 'usual-area', x: 0, width: '100%', y: y(chart.usual.high), height: y(chart.usual.low) - y(chart.usual.high) }),
    ...[chart.usual.low, chart.usual.high].map((value) => svg('line', { class: 'usual-edge', x1: 0, x2: '100%', y1: y(value), y2: y(value) }))] : [];
  const lines = (chart.average ?? chart.runs).filter((run) => run.length > 1).map((run) =>
    svg('polyline', { class: 'average', points: run.map(({ slot, value }) => `${slot + 0.5},${y(value)}`).join(' ') }));
  const dots = days > LONGEST_WITH_DOTS ? [] : chart.points.map(({ slot, value }) =>
    svg('circle', { class: isOutside(value) ? 'dot outside' : 'dot', cx: placeOf(slot, days), cy: y(value), r: slot === days - 1 ? 4 : 2.75 }));
  return [...band, stretched(height, days, ...lines), ...dots];
}

function readingCell(tracker, chart, today, isRunning) {
  const node = el('div', { className: 'day-reading' });
  const show = (date) => {
    const own = date ? chart.readings.find((reading) => reading.date === fullDate(date)) : chart.readings[0];
    const words = own ? wordsOf(tracker, own.text) : '';
    const latest = shiftDay(today, Math.max(...(chart.points ?? chart.cells).map(({ slot }) => slot)) + 1 - chart.axis.length);
    const when = isRunning && !date ? 'Running now' : dayLabel(date ?? latest, today);
    node.replaceChildren(trackerName(tracker), el('strong', { className: 'value' }, ...withUnits(words)),
      el('span', { className: 'small muted' }, own ? when : 'No reading'));
    return `${tracker.label} ${words || 'no reading'}`;
  };
  show();
  return { node, show };
}

function comparedCell(trackerId, result) {
  const words = result && comparedWords(trackerId, result);
  if (!words) return el('p', { className: 'before-after muted' }, 'Too few days');
  return el('dl', { className: 'before-after' }, el('dt', {}, 'Before'), el('dd', {}, words[0]), el('dt', {}, 'After'), el('dd', { className: 'value' }, words[1]));
}

const dayNames = (today, days) => {
  const every = Math.round(days / DAYS_BETWEEN_NAMES);
  const slots = Array.from({ length: DAYS_BETWEEN_NAMES }, (_, index) => index * every);
  return el('div', { className: 'day-names', 'aria-hidden': 'true' }, ...slots.map((slot) =>
    el('span', { style: `left: ${slot ? placeOf(slot, days) : 0}` }, dayAndMonth(shiftDay(today, slot + 1 - days)))),
  el('span', { style: 'left: 100%' }, 'Today'));
};

// results are those of comparisonSince. onPick(date) is a day chosen to compare before and after. Without it the days can't be chosen.
export function dayLines(trackers, records, { days, since, results = [], onPick, running = () => false, today = localDate() }) {
  const readings = [];
  const rows = trackers.flatMap((own) => {
    const chart = chartFor(own, records, [], today, days);
    if (!chart) return [];
    const tracker = withWeightUnit(own, records);
    if (USUAL_BAND.has(tracker.id)) showAsUsual(chart, readingsOf(records, tracker.id, today), today);
    const height = heightOf(chart);
    const { y, names, rules } = scaleOf(chart, height, tracker.id === 'sleep' ? ' h' : '');
    const reading = readingCell(tracker, chart, today, running(tracker.id));
    readings.push(reading);
    return [
      reading.node,
      el('div', { className: 'scale-names', style: `height: ${height}px`, 'aria-hidden': 'true' }, ...names.map(([name, at]) => el('span', { style: `top: ${at}px` }, name))),
      svg('svg', { class: 'day-line', height, role: 'img', 'aria-label': `${tracker.label}, last ${days} days` },
        ...rules.map(rule), ...marksOf(chart, days, height, y)),
      ...(since ? [comparedCell(tracker.id, results.find(({ id }) => id === tracker.id))] : []),
    ];
  });
  if (!rows.length) return null;

  const pointer = el('i', { hidden: true });
  const slotOfSince = since ? daysUntil(since, shiftDay(today, 1 - days)) : -1;
  const sinceLine = slotOfSince >= 0
    ? [el('i', { className: 'since-line', style: `left: ${placeOf(slotOfSince, days)}` }, el('span', {}, dayAndMonth(since)))] : [];
  const picker = el('div', { className: 'day-picker' }, pointer, ...sinceLine);
  if (onPick) makeSlider(picker, pointer, readings, { today, days, onPick });
  return el('div', { className: `day-lines${since ? ' compared' : ''}` }, ...rows, dayNames(today, days), picker);
}

function makeSlider(picker, pointer, readings, { today, days, onPick }) {
  let slot = null;
  const dateAt = (at) => shiftDay(today, at + 1 - days);
  const point = (next) => {
    if (next === slot) return;
    slot = next;
    pointer.hidden = slot === null;
    const said = readings.map(({ show }) => show(slot === null ? undefined : dateAt(slot)));
    if (slot === null) return;
    pointer.style.left = placeOf(slot, days);
    picker.setAttribute('aria-valuenow', slot);
    picker.setAttribute('aria-valuetext', `${dayLabel(dateAt(slot), today)}: ${said.join(', ')}`);
  };
  const slotUnder = ({ clientX }) => {
    const { left, width } = picker.getBoundingClientRect();
    return Math.min(days - 1, Math.max(0, Math.floor(((clientX - left) / width) * days)));
  };
  const attributes = {
    role: 'slider', tabindex: 0, 'aria-label': 'Day', 'aria-valuemin': 0, 'aria-valuemax': days - 1, 'aria-valuenow': days - 1, 'aria-valuetext': 'Today',
  };
  for (const [name, value] of Object.entries(attributes)) picker.setAttribute(name, value);
  picker.onpointermove = (event) => point(slotUnder(event));
  picker.onpointerleave = () => point(null);
  picker.onblur = () => point(null);
  picker.onclick = (event) => onPick(dateAt(slotUnder(event)));
  picker.onkeydown = ({ key }) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[key];
    if (step) point(slot === null ? days - 1 : Math.min(days - 1, Math.max(0, slot + step)));
    else if (key === 'Enter') onPick(dateAt(slot ?? days - 1));
  };
}
