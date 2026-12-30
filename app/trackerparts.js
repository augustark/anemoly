// The parts every tracker page is built from. Sleep's History and Patterns set their layout.
import { localDate, shiftDay, dayLabel, dateLabel } from './trackers.js';
import { addMonths, daysUntil, dayAndMonth, monthName, monthStart } from './due.js';
import { niceTicks } from './charts.js';
import { usualBands, averageRuns } from './daily.js';
import { readingsOf, usualValue, optionCounts } from './facts.js';
import { WEEKDAYS, weekOrder, weekdayOf, startOfWeek } from './workout.js';
import { lengthText, clockTime } from './sleep.js';
import { sleepDays } from './facts.js';
import { findingSources, findingsAbout, aboutIds, CAVEAT, HIDDEN_FINDING, hiddenRecord, visibleFindings } from './findings.js';
import { planAddNote, NOTE_TEXT_LIMIT } from './notes.js';
import { act } from './noterow.js';
import { entriesWithHabits } from './habitactions.js';
import { getSettings, entriesOfTrackers } from './store.js';
import { el, button, note, withUnits, field, say, table, saving, saveWithUndo, wideWindow } from './ui.js';
import { openSheet } from './sheet.js';
import { dateSheet, timeSheet, timeText } from './pickers.js';

const SVG = 'http://www.w3.org/2000/svg';
const FULL_WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WEEKS_SHOWN = 4;
const OLDEST_STRENGTH = 0.6;
const NIGHTS_COMPARED = 14;
const MOST_SWITCH_CHOICES = 4;

export const svg = (tag, attributes = {}, ...children) => {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
};

export const icon = (name, className = 'icon') => svg('svg', { class: className, 'aria-hidden': 'true' }, svg('use', { href: `#${name}` }));

export const section = (title, ...children) => el('section', {}, el('h2', {}, title), ...children);

// On a wide window each block is a card in two columns. A whole one takes both.
export function whole(node) {
  node.classList.add('whole');
  return node;
}

export const small = (text) => el('p', { className: 'small-note' }, text);

export const percent = (fraction) => `${fraction * 100}%`;

export const monthWord = (date) => monthName(date).split(' ')[0];

// A time, with "yesterday" or the day when it isn't today.
export function sinceText(startedAt, today = localDate()) {
  const date = localDate(new Date(startedAt));
  const time = clockTime(startedAt);
  if (date === today) return time;
  return date === shiftDay(today, -1) ? `${time} yesterday` : `${dateLabel(date, today)}, ${time}`;
}

export const actions = (...buttons) => el('div', { className: 'actions' }, ...buttons);

export const mainButton = (text, onclick, properties = {}) => button(text, onclick, { className: 'main', ...properties });

// Flat rows: [name, value, detail].
export function facts(items, { hasSmallUnits = false } = {}) {
  const list = entryRows(items.map(([name, value = '', detail]) => ({ name, value, detail, isWords: !hasSmallUnits })));
  list.classList.add('facts');
  return list;
}

// The large reading with what it counts beside it.
export const inlineReading = (value, detail) => el('p', { className: 'reading' }, ...withUnits(value), ' ', el('small', {}, detail));

export const pageLink = (text, href) => el('a', { className: 'row-link', href }, el('span', {}, text), icon('right'));

export function foldRow(title, ...children) {
  const node = el('details', { className: 'row-fold' }, el('summary', {}, el('span', {}, title), icon('down')), ...children);
  node.dataset.fold = title;
  return node;
}

// The check shows while the button is pressed.
export function doneToggle(node) {
  node.classList.add('done-toggle');
  node.prepend(icon('check'));
  return node;
}

// Sits beside the page title. trackerpage.js empties it for each page.
export const titleAction = (node) => document.getElementById('tracker-actions').replaceChildren(node);

export const olderStrength = (week, weeks) => OLDEST_STRENGTH + (1 - OLDEST_STRENGTH) * (week / (weeks - 1));

// This month and last by option, in a card.
export function monthCountsTable(tracker, readings, today, counts = optionCounts(tracker, readings, today)) {
  return el('div', { className: 'card' }, table(
    ['', monthWord(today), monthWord(addMonths(monthStart(today), -1))],
    counts.map(({ option, thisMonth, lastMonth }) => [option, thisMonth, lastMonth]), 'month-counts'));
}

// The latest reading, large, with its name above and what it says below.
export const latestReading = (label, value, ...lines) => [
  el('p', { className: 'muted reading-label' }, label),
  el('p', { className: 'reading' }, ...withUnits(value)),
  ...lines.filter(Boolean).map((line) => el('p', { className: 'muted' }, line)),
];

// "Edited" until it is tapped, then what it was before the first correction.
export function wasChip(was) {
  const text = el('span', {}, 'Edited');
  const chip = button('', () => {
    const shown = chip.getAttribute('aria-pressed') !== 'true';
    chip.setAttribute('aria-pressed', String(shown));
    text.textContent = shown ? `was ${was}` : 'Edited';
  }, { className: 'was', 'aria-pressed': 'false' });
  chip.append(icon('history'), text);
  return chip;
}

// items: { key, name, detail?, note?, value, was?, onOpen?, label?, onward?, isWords?, isQuiet? }. The whole row opens it.
// isWords keeps a unit as large as its number. isQuiet is a value that isn't a reading.
export function entryRows(items) {
  return el('ul', { className: 'entry-rows' }, ...items.map(({ key, name, detail, note: remark, value, was, onOpen, label, onward, isWords, isQuiet }) => el('li', {},
    el('div', { className: 'what' },
      onOpen ? button(name, onOpen, { className: 'open-row', 'data-key': key ?? name, ...(label && { 'aria-label': label }) })
        : el('span', {}, name),
      ...(detail ? [el('span', { className: 'detail' }, detail)] : []),
      ...(remark ? [el('span', { className: 'detail remark' }, icon('note'), el('span', {}, remark))] : [])),
    onward ? icon('right', 'icon onward')
      : el('span', { className: 'reading-value' }, el(isQuiet ? 'span' : 'strong', { className: isQuiet ? 'muted' : 'value' }, ...(isWords ? [value] : withUnits(value))),
        ...(was ? [wasChip(was)] : [])))));
}

const weekName = (start, today) => {
  const end = shiftDay(start, 6);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  const from = sameMonth ? String(Number(start.slice(8))) : dayAndMonth(start);
  const year = end.slice(0, 4) === today.slice(0, 4) ? '' : ` ${end.slice(0, 4)}`;
  return `${from} to ${dayAndMonth(end)}${year}`;
};

// Newest first. items have a date and what entryRows takes; summaryOf says what a week holds.
export function historyByWeek(items, summaryOf, today = localDate()) {
  // ponytail: every week is drawn at once; draw a few months at a time if years of readings make it slow.
  return [...Map.groupBy(items, ({ date }) => startOfWeek(date))].map(([start, own]) => el('section', {},
    el('div', { className: 'headed' }, el('h2', {}, weekName(start, today)), el('span', { className: 'muted small' }, summaryOf(own))),
    entryRows(own)));
}

// Each column is a weekday. values are Monday first, and words puts a value in text.
export function weeklyCycle({ statement, values, words, peak, caption }) {
  const highest = Math.max(...values);
  const columns = el('div', { className: 'columns', role: 'img', 'aria-label': `${statement} ${weekOrder()
    .map((day) => `${WEEKDAYS[day]} ${words(values[day])}`).join(', ')}` },
  ...weekOrder().map((day) => el('span', { className: values[day] === values[peak] ? 'peak' : '' },
    el('small', {}, values[day] === values[peak] ? words(values[day]) : ''),
    el('i', { style: `height: ${highest ? (values[day] / highest) * 6 : 0}rem` }),
    WEEKDAYS[day])));
  return [el('p', {}, statement), columns, small(caption)];
}

export const weekdayName = (day) => FULL_WEEKDAYS[day];

// stateOn(date) is true, false or 'running'.
export function fourWeeks(today, stateOn, { label, caption, side = '' }) {
  const first = shiftDay(startOfWeek(today), -7 * (WEEKS_SHOWN - 1));
  const rows = Array.from({ length: WEEKS_SHOWN }, (_, week) => {
    const start = shiftDay(first, 7 * week);
    const strength = olderStrength(week, WEEKS_SHOWN);
    const cells = Array.from({ length: 7 }, (_, day) => {
      const date = shiftDay(start, day);
      const state = date > today ? false : stateOn(date);
      const className = state === 'running' ? 'running' : state ? 'yes' : '';
      return el('i', { className, style: className === 'yes' ? `opacity: ${strength}` : '' });
    });
    return [el('span', {}, dayAndMonth(start)), ...cells];
  });
  const count = rows.flat().filter((node) => node.classList.contains('yes')).length;
  return el('section', {},
    el('div', { className: 'headed' }, el('h2', {}, 'Last 4 weeks'), el('span', { className: 'muted small' }, side)),
    el('div', { className: 'day-grid', role: 'img', 'aria-label': `${label}: ${count} of the last ${WEEKS_SHOWN} weeks' days` },
      el('span', {}), ...weekOrder().map((day) => el('b', {}, WEEKDAYS[day][0])), ...rows.flat()),
    small(caption));
}

// The last 4 weeks as one line of squares, for a wide window. stateOn(date) is true, false or 'running'.
export function dayStrip(today, stateOn, label) {
  const dates = Array.from({ length: 7 * WEEKS_SHOWN }, (_, index) => shiftDay(today, index - 7 * WEEKS_SHOWN + 1));
  const states = dates.map(stateOn);
  const count = states.filter((state) => state === true).length;
  return el('div', { className: 'day-strip', role: 'img', 'aria-label': `${label}: ${count} of the last ${dates.length} days` },
    ...states.map((state) => el('i', { className: state === 'running' ? 'running' : state ? 'yes' : '' })));
}

// The usual range on a line, with the latest reading as an upright mark.
export function usualBand({ from = 0, to, low, high, now, text }) {
  const at = (value) => percent(Math.min(1, Math.max(0, (value - from) / (to - from || 1))));
  return el('div', { className: 'band' },
    el('div', { className: 'track', 'aria-hidden': 'true' },
      el('span', { className: 'usual-part', style: `left: ${at(low)}; right: calc(100% - ${at(high)})` }),
      el('span', { className: 'now', style: `left: ${at(now)}` })),
    el('p', {}, text));
}

// ---------------------------------------------------------------- Columns of days, for a wide window

const DAYS_BETWEEN_NAMES = 7;

// days: { date, text, bar: { from, long, className }?, isMarked, onOpen }, places on the chart from 0 at the top to 1.
export function dayColumns({ label, days, ticks, usual, today }) {
  const place = ({ from, long }) => `--from: ${from}; --long: ${long}`;
  return el('div', { className: 'day-columns', role: 'group', 'aria-label': label },
    ...ticks.map(({ at, text }) => el('span', { className: 'hour', style: `--at: ${at}`, 'aria-hidden': 'true' }, text)),
    ...(usual ? [el('span', { className: 'usual-hours', style: place(usual) })] : []),
    ...days.map(({ date, text, bar, isMarked, onOpen }, index) => {
      const column = button('', onOpen, { className: 'day-column', 'aria-label': `${dayLabel(date, today)}: ${text}`, title: `${dayLabel(date, today)}: ${text}`, 'data-key': `column ${date}` });
      column.append(
        ...(bar ? [el('span', { className: `bar ${bar.className ?? ''}`, style: place(bar) })] : []),
        ...(isMarked ? [el('span', { className: 'dot' })] : []),
        el('span', { className: 'date' }, date === today ? 'Today' : index % DAYS_BETWEEN_NAMES ? '' : dayAndMonth(date)));
      return column;
    }));
}

// A switch of trackers above a chart. choices: { name, marked, what }. The choice stays while the page is open.
export function comparedWith() {
  let chosen = 0;
  return (choices, chartFor) => {
    const panel = el('div', {});
    const tabs = [undefined, ...choices].map((choice, index) => button(choice?.name ?? 'Nothing', () => show(index)));
    function show(index) {
      chosen = index;
      tabs.forEach((tab, at) => tab.setAttribute('aria-pressed', String(at === index)));
      const choice = choices[index - 1];
      panel.replaceChildren(...chartFor(choice), ...(choice ? [small(`Dot: ${choice.what}.`)] : []));
    }
    show(Math.min(chosen, choices.length));
    return [el('div', { className: 'chart-choices' }, el('span', { className: 'small muted' }, 'Compare with'), choiceRow('Compare with', tabs)), panel];
  };
}

// A line from `from` to `to`, with the usual range as a box and where I am as a dot.
export function usualRuler({ from = 0, to, low, high, now, ticks, past = [], pastName = '' }) {
  const at = (value) => percent(Math.min(1, Math.max(0, (value - from) / (to - from))));
  // A usual range off the ruler, such as bedtime for a daytime sleep, is left out.
  const hasUsual = low !== undefined && low >= from && low < to;
  return el('div', { className: 'long-ruler' },
    ...(hasUsual ? [el('p', { className: 'usual-name', style: `left: ${at((low + high) / 2)}; translate: -${at((low + high) / 2)}` }, 'Your usual')] : []),
    el('div', { className: 'line', 'aria-hidden': 'true' },
      ...(hasUsual ? [el('span', { className: 'usual-span', style: `left: ${at(low)}; width: calc(${at(high)} - ${at(low)})` })] : []),
      el('span', { className: 'done', style: `width: ${at(now)}` }),
      el('span', { className: 'now', style: `left: ${at(now)}` })),
    el('div', { className: 'ticks', 'aria-hidden': 'true' },
      ...ticks.map(([value, name]) => el('span', { style: `left: ${at(value)}; translate: -${at(value)}` }, name))),
    ...(past.length
      ? [el('div', { className: 'past-marks', 'aria-hidden': 'true' }, ...past.map((value) => el('i', { style: `left: ${at(value)}` }))), small(pastName)]
      : []));
}

// ---------------------------------------------------------------- Dots

const PHONE_PLOT = { width: 343, height: 176 };
const WIDE_PLOT_HEIGHT = 300;
const CARD_PADDING_PX = 40;
const plotOf = ({ width, height }) => ({ left: 34, right: width, top: 8, bottom: height - 24, width, height });

// ponytail: measured when drawn, so its text shrinks or grows with the window until the page is drawn again.
export function wholeCardPlot() {
  const cards = document.querySelector('.cards');
  return cards ? { width: Math.max(PHONE_PLOT.width, cards.clientWidth - CARD_PADDING_PX), height: WIDE_PLOT_HEIGHT } : PHONE_PLOT;
}
const LONGEST_WITH_DAY_LABELS = 100;

// points and each of lines are { date, value }, bands { from, to, low, high }. isRing marks a point as outside usual.
export function dotPlot({ label, points, from, to, lines = [], bands = [], isRing = () => false, integer = false, size = PHONE_PLOT }) {
  const PLOT = plotOf(size);
  const values = [...points, ...lines.flat()].map(({ value }) => value)
    .concat(bands.flatMap(({ low, high }) => [low, high]));
  const ticks = niceTicks(Math.min(...values), Math.max(...values), { integer });
  const [lowest, highest] = [ticks[0], ticks.at(-1)];
  const length = Math.max(1, daysUntil(to, from));
  const x = (date) => PLOT.left + 6 + (daysUntil(date, from) / length) * (PLOT.right - PLOT.left - 14);
  const y = (value) => PLOT.bottom - ((value - lowest) / (highest - lowest)) * (PLOT.bottom - PLOT.top);
  const at = (date, value) => `${x(date)} ${y(value)}`;
  const axisLabel = (date, anchor, text) => svg('text', { x: x(date), y: PLOT.height - 4, 'text-anchor': anchor }, text);
  const every = length > 200 ? 3 : 1;
  const monthStarts = [];
  for (let date = addMonths(monthStart(from), 1); date < to; date = addMonths(date, every)) monthStarts.push(date);
  const dates = length > LONGEST_WITH_DAY_LABELS
    ? monthStarts.filter((date) => daysUntil(to, date) > length * 0.04).map((date) => axisLabel(date, 'middle', monthWord(date).slice(0, 3)))
    : [axisLabel(from, 'start', dayAndMonth(from)), axisLabel(to, 'end', to === localDate() ? 'Today' : dayAndMonth(to))];
  return svg('svg', { class: 'dot-plot', viewBox: `0 0 ${PLOT.width} ${PLOT.height}`, role: 'img', 'aria-label': label },
    ...ticks.flatMap((tick) => [
      svg('path', { d: `M${PLOT.left} ${y(tick)}H${PLOT.right}`, class: 'rule' }),
      svg('text', { x: 0, y: y(tick) + 4 }, tick.toLocaleString('en-US'))]),
    ...bands.flatMap((band) => {
      const box = { x: x(band.from), width: x(band.to) - x(band.from) };
      return [
        svg('rect', { ...box, y: y(band.high), height: y(band.low) - y(band.high), class: 'band' }),
        svg('path', { d: `M${at(band.from, band.high)}H${x(band.to)}M${at(band.from, band.low)}H${x(band.to)}`, class: 'band-edge' })];
    }),
    ...points.map(({ date, value }, index) => svg('circle', {
      cx: x(date), cy: y(value), r: index === points.length - 1 ? 5 : 3, class: isRing(date, value) ? 'dot ring' : 'dot',
    })),
    ...lines.map((run) => svg('polyline', { points: run.map(({ date, value }) => `${x(date)},${y(value)}`).join(' '), class: 'trend' })),
    ...dates);
}

// Weights (a Map of date to number) as dots, with the 7-day average line and the usual range behind.
// With `usual` one range covers the chart; without it each week has the range of the 4 weeks before,
// and only today has a dot: months of daily dots hide the line.
export function weightPlot(readings, today, days, unit, usual, size) {
  const from = shiftDay(today, 1 - days);
  const points = [...readings].filter(([date]) => date >= from && date <= today).map(([date, value]) => ({ date, value }));
  if (!points.length) return note('No weights in this range.');
  const bands = usual === undefined ? usualBands(readings, from, today) : [usual].filter(Boolean).map((range) => ({ from, to: today, ...range }));
  const ring = (date, value) => {
    const band = bands.find((own) => date >= own.from && date <= own.to);
    return Boolean(band) && (value < band.low || value > band.high);
  };
  return dotPlot({
    label: `Weight in ${unit} over the last ${days} days, from ${points[0].value} to ${points.at(-1).value}`,
    points: usual === undefined ? points.filter(({ date }) => date === today) : points,
    from, to: today, bands, isRing: ring, lines: averageRuns(readings, from, today), size,
  });
}

// ---------------------------------------------------------------- Findings

const cache = new Map();
const pause = () => new Promise((resolve) => setTimeout(resolve));

async function loadFindings() {
  const data = { settings: await getSettings(), records: await entriesWithHabits(findingSources()), today: localDate() };
  const latest = data.records.reduce((newest, { editedAt }) => (editedAt > newest ? editedAt : newest), '');
  const signature = JSON.stringify([data.today, data.records.length, latest, [...data.settings.values()]]);
  return { data, signature };
}

// Steps through the findings, leaving the page free between choices. onStep returns true to stop.
async function search(ids, onStep) {
  const { data, signature } = await loadFindings();
  const key = ids.join(' ');
  let entry = cache.get(key);
  if (entry?.signature !== signature) {
    entry = { signature, found: [], compared: false, steps: findingsAbout(ids, data), isDone: false };
    cache.set(key, entry);
  }
  while (!entry.isDone && !onStep(entry)) {
    await pause();
    const { value, done } = entry.steps.next();
    if (done) entry.isDone = true;
    else {
      entry.found.push(...value.found);
      entry.compared ||= value.compared;
    }
  }
  return entry;
}

// One row on an Overview that opens Patterns. Hidden until something has moved together.
export function findingLink(ids, href) {
  const element = el('section', { hidden: true });
  hiddenFindings().then(async (hidden) => {
    const { found } = await search(ids, (entry) => visibleFindings(entry.found, hidden).length > 0);
    const [first] = visibleFindings(found, hidden);
    if (!first) return;
    element.hidden = false;
    element.replaceChildren(el('h2', {}, 'Finding'), el('a', { className: 'finding-link', href },
      icon('finding'), el('span', {}, first.sentence), icon('right', 'icon muted')));
  }).catch(console.error);
  return element;
}

export const comparisonBars = ({ rows, from, to }) => el('ul', { className: 'comparison-bars' }, ...rows.map(({ name, value, text }) =>
  el('li', {}, el('span', { className: 'pair-line' }, el('span', {}, name), el('strong', { className: 'value' }, ...withUnits(text))),
    el('span', { className: 'line', 'aria-hidden': 'true' }, el('i', { style: `left: ${percent((value - from) / (to - from || 1))}` })))));

function findingNote({ key, sentence }) {
  const text = el('textarea', { rows: 3, maxLength: NOTE_TEXT_LIMIT });
  const dialog = openSheet({
    title: 'Add a note',
    content: [el('p', { className: 'muted' }, sentence), field('Text', text)],
    actions: [mainButton('Add', async () => {
      const notes = document.querySelector('main:not([hidden]) [data-about-notes]');
      const note = { text: text.value, kind: 'note', about: aboutIds(key.split(' ')) };
      const saved = await act(() => planAddNote(note, localDate(), crypto.randomUUID()),
        () => notes?.dispatchEvent(new Event('note-added')));
      if (!saved) return;
      dialog.close();
      say('Saved to Notes.');
    }), button('Close', () => dialog.close())],
  });
  text.focus();
}

const hiddenFindings = () => entriesOfTrackers([HIDDEN_FINDING.id]);

const hideFinding = ({ key }, refresh) => saveWithUndo('Hidden.',
  saving(HIDDEN_FINDING.id, () => [hiddenRecord(key, localDate())]), hiddenFindings, refresh);

const findingCard = (finding, refresh) => el('div', { className: 'card finding' },
  el('p', {}, el('strong', {}, finding.sentence)),
  comparisonBars(finding),
  small(`Compared over ${finding.counts}.`),
  small(CAVEAT),
  actions(button('Add a note', () => findingNote(finding), { 'aria-label': `Add a note about: ${finding.sentence}` }),
    button('Not useful', () => hideFinding(finding, refresh), { 'aria-label': `Not useful: ${finding.sentence}` })));

// With a title of its own on a wide window it is one card among others, so only the first finding shows and the rest are in a fold.
export function findingsSection(ids, name, title) {
  const body = el('div', {}, el('p', { className: 'muted', role: 'status' }, 'Looking for findings...'));
  const fill = () => Promise.all([search(ids, () => false), hiddenFindings()]).then(([{ found, compared }, hidden]) => {
    const shown = visibleFindings(found, hidden);
    const cards = shown.map((finding) => findingCard(finding, fill));
    if (title && wideWindow.matches && cards.length > 1) return body.replaceChildren(cards[0], foldRow('More findings', ...cards.slice(1)));
    if (cards.length) return body.replaceChildren(...cards);
    let text = 'Not enough days yet. Findings need about 3 weeks of readings on both sides.';
    if (compared) text = `Nothing has clearly moved${name ? ` with ${name}` : ''} so far.`;
    if (found.length) text = 'The findings here are marked as not useful.';
    body.replaceChildren(note(text));
  }).catch((error) => {
    console.error(error);
    body.replaceChildren(note("Couldn't look for findings."));
  });
  fill();
  return section(title ?? `Findings with ${name}`, body);
}

function resultNodes({ lines, rows }) {
  if (lines) return lines.map((text) => el('p', {}, text));
  return [table(['', 'Before', 'After'], rows, 'month-counts')];
}

// What one tracker did before and after a date: two marks on a line where there is an average, else counts.
export const resultCard = (name, result) => el('div', { className: 'card' }, el('p', {}, el('strong', {}, name)),
  ...(result.bars ? [comparisonBars(result.bars), small(result.lines.at(-1))] : resultNodes(result)));

// ---------------------------------------------------------------- Comparing with nights

const BAND = { from: 360, to: 480 };

// The last nights as short bars, with a dot under a night whose day before is in `marked`.
export function nightsBeside(records, today, { marked, what, usual }) {
  const days = sleepDays(records, today);
  const dates = Array.from({ length: NIGHTS_COMPARED }, (_, index) => shiftDay(today, index - NIGHTS_COMPARED + 1));
  const lengths = dates.map((date) => {
    const day = days.get(date);
    return day?.night?.minutes ?? day?.typedMinutes ?? null;
  });
  const known = lengths.filter(Boolean);
  if (!known.length) return note('No nights in the last two weeks to compare.');
  const from = Math.floor(Math.min(BAND.from, ...known) / 60) * 60;
  const to = Math.ceil(Math.max(BAND.to, ...known) / 60) * 60;
  const y = (length) => 100 - ((length - from) / (to - from)) * 88;
  const middle = (index) => 39 + index * 22.6;
  const plot = svg('svg', { class: 'nights-plot', viewBox: '0 0 343 146', role: 'img', 'aria-label': `Time asleep on the last ${NIGHTS_COMPARED} nights, with a dot for ${what} the day before` },
    ...[from, to].map((value) => svg('text', { x: 0, y: y(value) + 4 }, `${value / 60} h`)),
    ...(usual ? [svg('path', { d: `M28 ${y(usual)}H341`, class: 'usual-line' })] : []),
    ...dates.flatMap((date, index) => [
      ...(lengths[index] ? [svg('rect', { x: middle(index) - 8, y: y(lengths[index]) - 2.5, width: 16, height: 5, rx: 2.5, class: 'night-mark' })] : []),
      ...(marked.has(shiftDay(date, -1)) ? [svg('circle', { cx: middle(index), cy: 117, r: 3.5, class: 'night-mark' })] : []),
      svg('text', { x: middle(index), y: 140, 'text-anchor': 'middle' }, WEEKDAYS[weekdayOf(date)][0]),
    ]));
  return el('div', {}, plot, small(`Each short bar is a night, by the day you woke up.${
    usual ? ` Blue line: your usual, ${lengthText(usual)}.` : ''} Dot: ${what} the day before.`));
}

export const choiceRow = (label, tabs) => el('div',
  { className: tabs.length > MOST_SWITCH_CHOICES ? 'chips' : 'switch', role: 'group', 'aria-label': label }, ...tabs);

// choices: [{ name, marked: Set of dates, what }]. A switch picks one when there is more than one.
const usualNight = (records, today) => {
  const hours = usualValue(readingsOf(records, 'sleep', today), today);
  return hours === null ? null : Math.round(hours * 60);
};

export function comparedWithSleep(records, today, choices, usual = usualNight(records, today)) {
  const panel = el('div', {});
  const tabs = choices.map(({ name }, index) => button(name, () => show(index)));
  function show(chosen) {
    tabs.forEach((tab, index) => tab.setAttribute('aria-pressed', String(index === chosen)));
    panel.replaceChildren(nightsBeside(records, today, { ...choices[chosen], usual }));
  }
  show(0);
  return [
    ...(tabs.length > 1 ? [choiceRow('Tracker to compare', tabs)] : []),
    panel,
  ];
}

// ---------------------------------------------------------------- Sheets

export const sheetRow = (label, text, onclick) => {
  const control = button(text, onclick, { className: 'sheet-picker', 'aria-haspopup': 'dialog', 'aria-label': `${label}: ${text}` });
  return el('div', { className: 'form-row' }, el('span', {}, label), control);
};

// A sheet with date and time rows. fields are drawn again after each change. problem(draft) stops Save, and remark says more.
export function draftSheet({ title, draft, rows, problem, remark = () => '', save, remove, heading = () => '' }) {
  const body = el('div', {});
  const length = el('strong', { className: 'value' });
  const status = el('p', { className: 'small-note', role: 'status' });
  const saveButton = mainButton('Save', async () => {
    saveButton.disabled = true;
    dialog.close();
    await save(draft);
  });
  const buttons = [saveButton, button('Close', () => dialog.close()), ...(remove ? [button('Remove', () => {
    dialog.close();
    remove();
  })] : [])];
  const change = (update) => {
    Object.assign(draft, update);
    draw();
  };
  const pickDay = (label, key, max = localDate()) => sheetRow(label, dayLabel(draft[key], localDate()),
    () => dateSheet({ title: label, start: draft[key], max }, (chosen) => chosen && change({ [key]: chosen })));
  const pickTime = (label, key) => sheetRow(label, draft[key] ? timeText(draft[key]) : 'Not set',
    () => timeSheet({ title: label, start: draft[key] }, (chosen) => chosen && change({ [key]: chosen })));
  // Two times of one sheet, such as falling asleep and waking.
  const pickRange = (label, startKey, endKey, isEnd = false) => {
    const chosen = draft[isEnd ? endKey : startKey];
    return sheetRow(label, chosen ? timeText(chosen) : 'Not set', () => timeSheet(
      { title: 'Asleep and awake', start: draft[startKey], end: draft[endKey], range: true },
      (start, end) => change({ [startKey]: start, [endKey]: end })));
  };
  function draw() {
    const focused = [...body.querySelectorAll('button')].indexOf(document.activeElement);
    body.replaceChildren(...rows({ pickDay, pickTime, pickRange, change, draft }));
    body.querySelectorAll('button')[focused]?.focus();
    const wrong = problem(draft);
    saveButton.disabled = Boolean(wrong);
    status.textContent = wrong || remark(draft);
    length.textContent = heading(draft);
  }
  const dialog = openSheet({
    title,
    content: [el('div', { className: 'sheet-total' }, length), body, status],
    actions: buttons,
  });
  draw();
  return dialog;
}
