import { TRACKERS, localDate, shiftDay, dateLabel } from './trackers.js';
import { fullDate, dayAndMonth, monthName, daysUntil } from './due.js';
import { CHARTED, RANGES } from './charts.js';
import { DECISION } from './decisions.js';
import { withHabits, habitList, habitTrackers } from './habits.js';
import { CAVEAT as SINCE_CAVEAT, loggedDatesOf, trackersToRead, comparisonSince } from './compare.js';
import { CAVEAT, aboutIds, findingChoices, findingSources, findingsFor } from './findings.js';
import { aboutNotes } from './aboutnotes.js';
import { byId, el, button, field, note, offNote, enqueue, isOn, wideWindow } from './ui.js';
import { getSettings } from './store.js';
import { entriesWithHabits } from './habitactions.js';
import { weekStory, usualFacts, loggedByMonth } from './insights.js';
import { sleepDays, readingsOf, usualValue } from './facts.js';
import { FAST_TIMES, FASTING_STARTED_KEY } from './fasting.js';
import { WORKOUT, WEEKDAYS, weekOrder, startOfWeek } from './workout.js';
import { withWeightUnit } from './units.js';
import { lengthText, SLEEP_STARTED_KEY } from './sleep.js';
import { dayLines } from './daylines.js';
import { dateSheet } from './pickers.js';
import { trackerHash } from './trackerpage.js';
import {
  icon, section, small, choiceRow, foldRow, entryRows, comparedWithSleep, findingsSection, resultCard, sheetRow, whole,
} from './trackerparts.js';
import { sleepCycle } from './sleeppage.js';
import { trainingCycle } from './trainingpage.js';
import { fastingCycle } from './fastingpage.js';

const LOAD_FAILED = "Couldn't open your findings. Close the app and open it again.";
const OFF_TEXT = 'Switch on trackers to compare them. ';
const COMPARE_HINT = 'Choose one thing, such as a habit or your sleep, to see what else moved with it.';
const EARLIEST_DATE = '2000-01-01';
const ROLE_GROUPS = [['did', 'What I do'], ['follows', 'What follows']];
const WITH_PATTERNS = new Set(['sleep', 'training', 'fasting']);
const CYCLES = [['sleep', 'Sleep', sleepCycle], ['training', 'Training', trainingCycle], ['fasting', 'Fasting', fastingCycle]];

const DAY_LINES = ['sleep', 'weight', 'mood', 'training', 'fasting', 'spending'];
const RUNNING_KEYS = { sleep: SLEEP_STARTED_KEY, fasting: FASTING_STARTED_KEY };
const STOP = 'stop';

let chosen = '';
let range = RANGES[0];
let changedOn = '';

const tracker = (id) => TRACKERS.find((own) => own.id === id);

function frame() {
  const host = byId('insights-content');
  host.replaceChildren();
  return host;
}

const headed = (title, side, ...children) => el('section', {},
  el('div', { className: 'headed' }, el('h2', {}, title), el('span', { className: 'muted small' }, side)), ...children);

const times = (count) => (count === 1 ? 'once' : `${count} times`);

const fact = (symbol, text) => el('strong', {}, icon(symbol), text);

function storySentence({ sleepMinutes, trained, fasts, weight }, unit) {
  const did = [
    sleepMinutes && ['slept ', fact('moon', lengthText(sleepMinutes)), ' a night'],
    trained && ['trained ', fact('side-training', times(trained))],
    fasts && ['fasted ', fact('hourglass-line', times(fasts))],
  ].filter(Boolean);
  const joined = did.flatMap((words, index) => {
    if (!index) return words;
    return [index === did.length - 1 ? ' and ' : ', ', ...words];
  });
  return [
    ...(did.length ? ['You ', ...joined, '. '] : []),
    ...(weight ? ['Your weight averaged ', fact('scale', `${weight} ${unit}`), '.'] : []),
  ];
}

function yourWeek(records, today, unit) {
  const story = weekStory(records, today);
  const words = storySentence(story, unit);
  return headed('Your week', `${dayAndMonth(story.start)} to ${dayAndMonth(story.end)}`,
    words.length ? el('p', { className: 'week-story' }, ...words) : note('No sleep, training, fasts or weights last week.'));
}

function usualSection(records, today, unit, on) {
  const rows = usualFacts(records, today, unit).filter(({ id }) => on(id)).map(({ id, value, detail }) => ({
    key: id,
    name: tracker(id).label,
    value,
    detail,
    onOpen: () => {
      const page = trackerHash(id);
      location.hash = WITH_PATTERNS.has(id) ? `${page}/patterns` : page;
    },
  }));
  if (!rows.length) return section('What is usual', note('Appears after 4 weeks of readings.'));
  const list = entryRows(rows);
  list.classList.add('one-line');
  return section('What is usual', list);
}

function cycleSection(records, today, on) {
  const offered = CYCLES.filter(([id]) => on(id));
  if (!offered.length) return [];
  const panel = el('div', {});
  const tabs = offered.map(([, name], index) => button(name, () => show(index)));
  function show(shown) {
    tabs.forEach((tab, index) => tab.setAttribute('aria-pressed', String(index === shown)));
    panel.replaceChildren(...offered[shown][2](records, today));
  }
  show(0);
  return [section('Weekly cycle', ...(tabs.length > 1 ? [choiceRow('Tracker', tabs)] : []), panel)];
}

const datesOf = (records, trackerId) => new Set(records.filter((record) => record.trackerId === trackerId).map(({ date }) => date));

function nightsSection(records, today, habits, on) {
  if (!on('sleep') || !sleepDays(records, today).size) return [];
  const choices = [
    ...(on('training') ? [{ name: 'Training', marked: datesOf(records, 'training'), what: 'a workout' }] : []),
    ...habits.map(({ id, label }) => ({ name: label, marked: datesOf(records, id), what: label })),
  ].filter(({ marked }) => marked.size);
  if (!choices.length) return [];
  const usual = usualValue(readingsOf(records, 'sleep', today), today);
  return [section('Compare with Sleep',
    ...comparedWithSleep(records, today, choices, usual === null ? null : Math.round(usual * 60)))];
}

function loggedThisWeek(records, today, habits, on) {
  const start = startOfWeek(today);
  const dates = Array.from({ length: 7 }, (_, day) => shiftDay(start, day));
  const rows = [
    ...TRACKERS.filter(({ id, type }) => type !== 'due' && type !== 'monthly' && id !== 'habits' && on(id))
      .map(({ id, label }) => [label, datesOf(records, id)]),
    ['Habits', new Set(habits.flatMap(({ id }) => [...datesOf(records, id)]))],
  ].filter(([, logged]) => dates.some((date) => logged.has(date)));
  if (!rows.length) return [headed('What you logged', 'This week', note('Nothing logged this week yet.'))];
  const described = rows.map(([name, logged]) => `${name} ${dates.filter((date) => logged.has(date)).length} days`).join(', ');
  return [headed('What you logged', 'This week',
    el('div', { className: 'day-grid', role: 'img', 'aria-label': described },
      el('span', {}), ...weekOrder().map((day) => el('b', {}, WEEKDAYS[day][0])),
      ...rows.flatMap(([name, logged]) => [el('span', {}, name),
        ...dates.map((date) => el('i', { className: date <= today && logged.has(date) ? 'yes' : '' }))])))];
}

function yourYear(records, today) {
  const year = loggedByMonth(loggedDatesOf(records), today);
  if (!year) return [];
  const highest = Math.max(...year.months.map(({ count }) => count));
  const described = year.months.map(({ month, count }) => `${monthName(month)} ${count}`).join(', ');
  return [section('Your year',
    el('p', {}, `You logged on ${year.total} ${year.total === 1 ? 'day' : 'days'} since ${dayAndMonth(year.since)}.`),
    el('div', { className: 'columns months', role: 'img', 'aria-label': `Days logged each month: ${described}` },
      ...year.months.map(({ month, count }, index) => el('span', { className: index === year.months.length - 1 ? 'peak' : '' },
        el('small', {}, String(count)),
        el('i', { style: `height: ${highest ? (count / highest) * 6 : 0}rem` }),
        monthName(month)[0]))),
    small('Each column: days with anything logged. This month is so far.'))];
}

const rowList = (rows) => entryRows(rows.map(({ label, text }) => ({ name: label, detail: text, value: '' })));

function resultSections({ linked, none, waiting }) {
  return [
    (linked.length || none.length) > 0
      && section('Moved together', linked.length ? rowList(linked) : note('Nothing so far.')),
    none.length > 0 && section('No clear difference', rowList(none)),
    waiting.length > 0 && section('Not enough days yet', rowList(waiting.map(({ label, text }) => ({ label, text })))),
    small(CAVEAT),
  ].filter(Boolean);
}

function checkOneThing(data) {
  const choices = findingChoices(data);
  if (!choices.some(({ id }) => id === chosen)) chosen = '';
  const select = el('select', {},
    ...(chosen ? [] : [el('option', { value: '' }, 'Choose one thing')]),
    ...ROLE_GROUPS.map(([role, label]) => el('optgroup', { label },
      ...choices.filter((choice) => choice.role === role).map(({ id, label: name }) => el('option', { value: id }, name))))
      .filter((group) => group.children.length));
  select.value = chosen;
  const summary = el('p', { role: 'status' });
  const results = el('div', {});
  const notes = el('div', {});

  const notesOn = ({ linked }) => {
    const own = aboutIds([chosen]);
    const { label } = choices.find(({ id }) => id === chosen);
    const together = { label: [label, ...linked.map((entry) => entry.label)].join(' and '), about: aboutIds([chosen, ...linked.map(({ id }) => id)]) };
    return aboutNotes({ ids: own, choices: [...(linked.length ? [together] : []), { label, about: own }] });
  };

  const compare = async () => {
    if (!chosen) {
      summary.textContent = '';
      notes.replaceChildren();
      return results.replaceChildren(note(COMPARE_HINT));
    }
    const found = findingsFor(chosen, data);
    summary.textContent = found.noText ? `${found.yesText}, ${found.noText}.` : found.yesText;
    results.replaceChildren(...resultSections(found));
    notes.replaceChildren(await notesOn(found));
  };
  select.onchange = () => enqueue(() => {
    chosen = select.value;
    return compare();
  }, LOAD_FAILED);
  compare();

  const fold = foldRow('Check one thing', field('Compare', select), summary, results, notes);
  fold.open = Boolean(chosen);
  return fold;
}

const decisionsBefore = (records, today) => records
  .filter(({ trackerId, date, deleted }) => trackerId === DECISION.id && !deleted && date < today)
  .sort((a, b) => b.date.localeCompare(a.date));

// Every tracker on one line of days. Choosing a day or a decision compares the days before and after it.
function dayByDay(records, today, on) {
  const trackers = CHARTED.filter(({ id }) => DAY_LINES.includes(id) && on(id)).sort((a, b) => DAY_LINES.indexOf(a.id) - DAY_LINES.indexOf(b.id));
  const decisions = decisionsBefore(records, today);
  const select = el('select', { 'aria-label': 'Before and after' });
  const ranges = RANGES.map((days) => button(`${days} days`, () => {
    range = days;
    show();
  }));
  const body = el('div', {});
  const caption = el('p', { className: 'small-note', role: 'status' });
  const compareFrom = (date) => {
    changedOn = date;
    if (date && daysUntil(today, date) >= range) range = RANGES.at(-1);
    show();
  };
  select.onchange = () => compareFrom(select.value === STOP ? '' : select.value);
  function show() {
    const isDecision = decisions.some(({ date }) => date === changedOn);
    select.replaceChildren(
      ...(changedOn ? [] : [el('option', { value: '' }, 'Pick a decision')]),
      ...(changedOn && !isDecision ? [el('option', { value: changedOn }, dateLabel(changedOn, today))] : []),
      ...decisions.map(({ date, value }) => el('option', { value: date }, `${value.decision}, ${dayAndMonth(date)}`)),
      ...(changedOn ? [el('option', { value: STOP }, 'Stop comparing')] : []));
    select.value = changedOn;
    ranges.forEach((tab, index) => tab.setAttribute('aria-pressed', String(RANGES[index] === range)));
    const compared = changedOn && comparisonSince(changedOn, trackers.map(({ id }) => id), records, today);
    const onSlider = body.contains(document.activeElement);
    const lines = dayLines(trackers, records, {
      today, days: range, since: changedOn, results: compared?.results,
      onPick: (date) => date < today && compareFrom(date),
      running: (id) => Boolean(RUNNING_KEYS[id] && localStorage.getItem(RUNNING_KEYS[id])),
    });
    body.replaceChildren(lines ?? note('Nothing to draw in these days yet.'));
    if (onSlider) body.querySelector('[role="slider"]')?.focus({ preventScroll: true });
    caption.hidden = !lines;
    caption.textContent = compared ? `${compared.periodText} ${SINCE_CAVEAT}`
      : `Line: 7-day average. Shaded: your usual.${range === RANGES[0] ? ' Rings: outside it.' : ''} Click a day to compare before and after it.`;
  }
  show();
  return whole(el('section', {},
    el('div', { className: 'headed' }, el('h2', {}, 'Day by day'),
      el('div', { className: 'chart-choices' }, el('span', { className: 'small muted' }, 'Before and after'), select, choiceRow('Range', ranges))),
    body, caption));
}

// The day the Insights page compares from when it is next opened.
export const setComparedDay = (date) => {
  changedOn = date;
};

export function showFindingsPage() {
  const host = frame();
  return enqueue(async () => {
    const settings = await getSettings();
    const data = {
      settings,
      records: await entriesWithHabits([...new Set([...findingSources(), ...trackersToRead({ value: { trackers: DAY_LINES } }), WORKOUT.id, FAST_TIMES.id])]),
      today: localDate(),
    };
    const { records, today } = data;
    const choices = findingChoices(data);
    if (!choices.length) return host.replaceChildren(offNote(OFF_TEXT));
    const on = (id) => isOn(tracker(id), settings);
    const habits = habitTrackers(habitList(records, settings, [], today).filter(({ away }) => !away));
    const { unit } = withWeightUnit(tracker('weight'), records);
    const findings = () => findingsSection(choices.map(({ id }) => id), '', 'Findings');
    if (wideWindow.matches) {
      return host.replaceChildren(
        el('div', { className: 'main-part cards' },
          whole(yourWeek(records, today, unit)), dayByDay(records, today, on),
          ...cycleSection(records, today, on), ...yourYear(records, today),
          ...nightsSection(records, today, habits, on), ...loggedThisWeek(records, today, habits, on),
          whole(el('section', {}, checkOneThing(data)))),
        el('aside', { className: 'side-part', 'aria-label': 'Findings and what is usual' }, findings(), usualSection(records, today, unit, on)));
    }
    host.replaceChildren(
      yourWeek(records, today, unit),
      usualSection(records, today, unit, on),
      ...cycleSection(records, today, on),
      findings(),
      ...nightsSection(records, today, habits, on),
      ...loggedThisWeek(records, today, habits, on),
      ...yourYear(records, today),
      checkOneThing(data));
  }, LOAD_FAILED);
}

function sinceNodes({ periodText, results, also }, nameOf) {
  const [waiting, compared] = [true, false].map((isWaiting) =>
    results.filter((result) => Boolean(result.waiting) === isWaiting));
  return [
    small(periodText),
    ...compared.map((result) => resultCard(nameOf(result.id), result)),
    waiting.length > 0 && section('Not enough readings yet',
      entryRows(waiting.map(({ id, lines }) => ({ name: nameOf(id), detail: lines.join(' '), value: '' })))),
    also && el('p', {}, also),
    small(SINCE_CAVEAT),
  ].filter(Boolean);
}

export function showSinceDate() {
  const host = frame();
  return enqueue(async () => {
    const settings = await getSettings();
    const switchedOn = CHARTED.filter((own) => isOn(own, settings));
    const read = await entriesWithHabits(trackersToRead({ value: { trackers: switchedOn.map(({ id }) => id) } }));
    const { trackers: offered, records } = withHabits(switchedOn, read, settings);
    const trackers = offered.filter(({ id }) => records.some(({ trackerId }) => trackerId === id));
    if (!offered.length) return host.replaceChildren(offNote(OFF_TEXT));
    const nameOf = (id) => trackers.find((own) => own.id === id).label;
    const today = localDate();
    const decisions = decisionsBefore(read, today);

    const select = el('select', {}, el('option', { value: '' }, 'Choose a decision'),
      ...decisions.map((record) =>
        el('option', { value: record.date }, `${record.value.decision}, ${fullDate(record.date)}`)));
    const picker = el('div', {});
    const results = el('div', {});

    const notesOn = ({ results: found }) => {
      const compared = found.filter(({ waiting }) => !waiting).map(({ id }) => id);
      if (!compared.length) return [];
      const each = compared.map((id) => ({ label: nameOf(id), about: [id] }));
      const choices = each.length > 1 ? [...each, { label: 'Everything compared', about: compared }] : each;
      return [aboutNotes({ ids: compared, choices, startText: `Since ${fullDate(changedOn)}: ` })];
    };

    const pick = () => dateSheet({ title: 'Changed on', start: changedOn, min: EARLIEST_DATE, max: shiftDay(today, -1) },
      (date) => date && choose(date));
    const compare = async () => {
      select.value = decisions.some((record) => record.date === changedOn) ? changedOn : '';
      picker.replaceChildren(sheetRow('Changed on', changedOn ? dateLabel(changedOn, today) : 'Choose a date', pick));
      if (!changedOn) return results.replaceChildren();
      const comparison = comparisonSince(changedOn, trackers.map(({ id }) => id), read, today);
      results.replaceChildren(...sinceNodes(comparison, nameOf), ...await Promise.all(notesOn(comparison)));
    };
    function choose(next) {
      return enqueue(() => {
        changedOn = next;
        return compare();
      }, LOAD_FAILED);
    }
    select.onchange = () => select.value && choose(select.value);

    select.setAttribute('aria-label', 'Or start from a decision');
    const fromDecision = el('div', { className: 'form-row' }, el('span', {}, 'Decision'), select);
    host.replaceChildren(picker, ...(decisions.length ? [fromDecision] : []), results);
    await compare();
  }, LOAD_FAILED);
}
