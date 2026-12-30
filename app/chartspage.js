import { DAY_TAG, localDate, shiftDay, formatNumber } from './trackers.js';
import { dayAndMonth, shortMonthAndYear, daysUntil } from './due.js';
import { CHARTED, RANGES, MONTHS_SHOWN, chartFor } from './charts.js';
import { DECISION } from './decisions.js';
import { withWeightUnit, nameWithUnit } from './units.js';
import { byId, el, button, enqueue, isOn } from './ui.js';
import { readingsOf } from './facts.js';
import { usualBefore, averageRuns } from './daily.js';
import { icon } from './trackerparts.js';
import { getSettings } from './store.js';
import { withHabits } from './habits.js';
import { entriesWithHabits } from './habitactions.js';

const LOAD_FAILED = "Couldn't open your charts. Close the app and open it again.";
const NAMESPACE = 'http://www.w3.org/2000/svg';
const TOP = 10;
const RIGHT = 4;
const PLOT_HEIGHT = 120;
const ROW_HEIGHT = 22;
const AXIS_HEIGHT = 22;
const CHARACTER_WIDTH = 7;
const LONGEST_ROW_LABEL = 16;
const DATE_LABEL_SPACING = 90;
const MOST_DATE_LABELS = 4;
const WIDEST_BAR = 24;
export const USUAL_BAND = new Set(['sleep', 'weight']);

let range = RANGES[0];

function svg(tag, attributes, ...children) {
  const node = document.createElementNS(NAMESPACE, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

const line = (className, x1, y1, x2, y2) => svg('line', { class: className, x1, y1, x2, y2 });

const label = (text, x, y, anchor) => svg('text', { x, y, 'text-anchor': anchor }, text);

const plotHeight = (chart) => (chart.form === 'grid' ? chart.rows.length * ROW_HEIGHT : PLOT_HEIGHT);

const shortened = (text) => (text.length > LONGEST_ROW_LABEL ? `${text.slice(0, LONGEST_ROW_LABEL - 1)}…` : text);

const sideLabels = (chart) => (chart.form === 'grid' ? chart.rows.map(shortened) : chart.ticks.map(formatNumber));

function dateLabels({ axis, monthly }, left, width, baseline) {
  const room = Math.floor((width - left) / DATE_LABEL_SPACING) + 1;
  const count = Math.min(MOST_DATE_LABELS, Math.max(2, room));
  const format = monthly ? shortMonthAndYear : dayAndMonth;
  const slotWidth = (width - left - RIGHT) / axis.length;
  return Array.from({ length: count }, (_, index) => {
    const slot = Math.round((index * (axis.length - 1)) / (count - 1));
    const text = format(axis.dateAt(slot));
    if (index === 0) return label(text, left, baseline, 'start');
    if (index === count - 1) return label(text, width - RIGHT, baseline, 'end');
    return label(text, left + (slot + 0.5) * slotWidth, baseline, 'middle');
  });
}

function gridMarks(chart, { left, width, x, slotWidth }) {
  const cellWidth = Math.max(2, Math.min(14, slotWidth - 1.5));
  const rows = chart.rows.flatMap((name, row) => {
    const middle = TOP + (row + 0.5) * ROW_HEIGHT;
    return [line('rule', left, middle, width - RIGHT, middle), label(shortened(name), left - 8, middle + 4, 'end')];
  });
  const cells = chart.cells.map(({ slot, row }) => svg('rect', {
    class: 'mark', x: x(slot) - cellWidth / 2, y: TOP + row * ROW_HEIGHT + 4,
    width: cellWidth, height: ROW_HEIGHT - 8, rx: Math.min(3, cellWidth / 2),
  }));
  return [...rows, ...cells];
}

function scaled(chart, { left, width }) {
  const [lowest, highest] = [chart.ticks[0], chart.ticks.at(-1)];
  const y = (value) => TOP + PLOT_HEIGHT * (1 - (value - lowest) / (highest - lowest));
  const rules = chart.ticks.flatMap((tick) =>
    [line('rule', left, y(tick), width - RIGHT, y(tick)), label(formatNumber(tick), left - 8, y(tick) + 4, 'end')]);
  return { y, rules };
}

function barMarks(chart, frame) {
  const { y, rules } = scaled(chart, frame);
  const barWidth = Math.max(2, Math.min(WIDEST_BAR, frame.slotWidth - 2));
  const bars = chart.points.map(({ slot, value }) => {
    const [from, to, base, top] = [frame.x(slot) - barWidth / 2, frame.x(slot) + barWidth / 2, y(0), y(value)];
    const radius = Math.min(4, barWidth / 2, base - top);
    const path = `M${from} ${base}V${top + radius}Q${from} ${top} ${from + radius} ${top}`
      + `H${to - radius}Q${to} ${top} ${to} ${top + radius}V${base}Z`;
    return svg('path', { class: 'mark', d: path });
  });
  return [...rules, ...bars];
}

function lineMarks(chart, frame) {
  const { y, rules } = scaled(chart, frame);
  const { x, left, width } = frame;
  const band = chart.usual ? [svg('rect', {
    class: 'band', x: left, width: width - RIGHT - left, y: y(chart.usual.high), height: y(chart.usual.low) - y(chart.usual.high),
  })] : [];
  const normal = chart.normal === null || chart.usual ? [] : [line('normal', left, y(chart.normal), width - RIGHT, y(chart.normal))];
  const joins = chart.runs.filter((run) => run.length > 1).map((run) =>
    svg('polyline', { class: 'join', points: run.map(({ slot, value }) => `${x(slot)},${y(value)}`).join(' ') }));
  const radius = Math.max(2.5, Math.min(4, frame.slotWidth / 2 + 1));
  const averages = (chart.average ?? []).map((run) =>
    svg('polyline', { class: 'average', points: run.map(({ slot, value }) => `${x(slot)},${y(value)}`).join(' ') }));
  const isOutside = (value) => chart.usual && (value < chart.usual.low || value > chart.usual.high);
  const dots = chart.points.map(({ slot, value }) =>
    svg('circle', { class: isOutside(value) ? 'dot ring' : 'dot', cx: x(slot), cy: y(value), r: radius }));
  return [...rules, ...band, ...normal, ...joins, ...averages, ...dots];
}

const MARKS = { grid: gridMarks, bars: barMarks, line: lineMarks };

function draw(chart, width) {
  const longest = Math.max(...sideLabels(chart).map((text) => text.length));
  const left = longest * CHARACTER_WIDTH + 10;
  const height = TOP + plotHeight(chart);
  const slotWidth = (width - left - RIGHT) / chart.axis.length;
  const x = (slot) => left + (slot + 0.5) * slotWidth;
  const watched = chart.markers.flatMap(({ slot }) => [
    line('watch', x(slot), TOP - 4, x(slot), height),
    svg('path', { class: 'watch-head', d: `M${x(slot) - 4} 0h8l-4 7Z` }),
  ]);
  return svg('svg', { width, height: height + AXIS_HEIGHT, 'aria-hidden': 'true' },
    ...MARKS[chart.form](chart, { left, width, x, slotWidth }),
    ...watched,
    ...dateLabels(chart, left, width, height + 16));
}

// Drawn at the real width, so text is never scaled below its set size.
const observer = new ResizeObserver((observed) => {
  for (const { target, contentRect } of observed) {
    const width = Math.floor(contentRect.width);
    if (!width || width === target.drawnWidth) continue;
    target.drawnWidth = width;
    target.replaceChildren(draw(target.chart, width));
  }
});

const SHAPE_NAMES = { grid: 'marks by day', bars: 'daily totals as bars', line: 'dots' };

// Dots over the usual range, with the 7-day average as the only line.
export function showAsUsual(chart, readings, today) {
  const from = shiftDay(today, 1 - chart.axis.length);
  chart.usual = usualBefore(readings, shiftDay(today, 1));
  chart.average = averageRuns(readings, from, today)
    .map((run) => run.map(({ date, value }) => ({ slot: daysUntil(date, from), value })));
  chart.averageText = chart.average.length ? 'Line: 7-day average.' : null;
  chart.runs = [];
}

export const forgetFigures = () => observer.disconnect();

export function figure(name, chart, { titled = true } = {}) {
  const span = chart.monthly ? `last ${MONTHS_SHOWN} months` : `last ${chart.axis.length} days`;
  const plot = el('div', { className: 'plot', role: 'img', 'aria-label': `${name}, ${SHAPE_NAMES[chart.form]}, ${span}` });
  plot.style.height = `${TOP + plotHeight(chart) + AXIS_HEIGHT}px`;
  plot.chart = chart;
  observer.observe(plot);

  const notes = [
    chart.monthly && `Last ${MONTHS_SHOWN} months.`,
    chart.usual ? 'Shaded: your usual.' : chart.normalText,
    chart.averageText,
    ...chart.markers.map(({ date, text }) => `Line on ${dayAndMonth(date)}: ${text}`),
  ].filter(Boolean);
  const table = chart.readings && el('table', {},
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Date'), el('th', { scope: 'col' }, 'Value'))),
    el('tbody', {}, ...chart.readings.map(({ date, text }) => el('tr', {}, el('td', {}, date), el('td', {}, text)))));
  return el('figure', {},
    ...(titled ? [el('h2', {}, name)] : []),
    plot,
    el('figcaption', {}, ...notes.map((note) => el('p', { className: 'hint' }, note))),
    ...(table ? [el('details', { className: 'row-fold' },
      el('summary', { 'aria-label': `Readings: ${name}` }, el('span', {}, 'Readings'), icon('down')), table)] : []));
}

export function rangePicker(show) {
  const pick = (days) => {
    range = days;
    for (const node of buttons) node.setAttribute('aria-pressed', String(node.value === String(days)));
    show(days);
  };
  const buttons = RANGES.map((days) => button(`${days} days`, () => pick(days), { value: String(days) }));
  return {
    element: el('div', { className: 'switch', role: 'group', 'aria-label': 'Range' }, ...buttons),
    show: () => pick(range),
  };
}

export function showChartsPage() {
  return enqueue(async () => {
    const host = byId('insights-content');
    observer.disconnect();
    host.replaceChildren();
    const settings = await getSettings();
    const switchedOn = [...CHARTED.filter((tracker) => isOn(tracker, settings)), DAY_TAG];
    const { trackers, records } = withHabits(switchedOn,
      await entriesWithHabits([...switchedOn.map(({ id }) => id), DECISION.id]), settings);
    const decisions = records.filter(({ trackerId }) => trackerId === DECISION.id);
    const figures = el('div', {});

    const picker = rangePicker((days) => {
      observer.disconnect();
      const today = localDate();
      const drawn = trackers.flatMap((tracker) => {
        const chart = chartFor(tracker, records, decisions, today, days);
        const { unit } = withWeightUnit(tracker, records);
        const name = tracker.label;
        if (chart && USUAL_BAND.has(tracker.id)) {
          showAsUsual(chart, readingsOf(records, tracker.id, today), today);
        }
        return chart ? [figure(tracker.id === 'weight' ? nameWithUnit(name, unit) : name, chart)] : [];
      });
      figures.replaceChildren(...(drawn.length
        ? drawn
        : [el('p', { className: 'empty' }, 'Nothing to chart in this range yet.')]));
    });

    host.append(picker.element, figures);
    picker.show();
  }, LOAD_FAILED);
}
