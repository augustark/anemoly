import { localDate, shiftDay } from './trackers.js';
import { fullDate } from './due.js';
import { CHARTED } from './charts.js';
import { DECISION } from './decisions.js';
import { withHabits } from './habits.js';
import { CAVEAT as SINCE_CAVEAT, trackersToRead, comparisonSince } from './compare.js';
import { resultNodes } from './decisionspage.js';
import { CAVEAT, aboutIds, findingChoices, findingSources, findingsFor } from './findings.js';
import { aboutNotes } from './aboutnotes.js';
import { byId, el, field, note, offNote, lineItem, enqueue, isOn } from './ui.js';
import { getSettings } from './store.js';
import { entriesWithHabits } from './habitactions.js';

const LOAD_FAILED = "Couldn't open your findings. Close the app and open it again.";
const OFF_TEXT = 'Switch on trackers to compare them. ';
const COMPARE_HINT = 'Choose one thing, such as a habit or your sleep, to see what else moved with it.';
const EARLIEST_DATE = '2000-01-01';
const ROLE_GROUPS = [['did', 'What I do'], ['follows', 'What follows']];

let chosen = '';
let changedOn = '';

function frame() {
  const host = byId('insights-content');
  host.replaceChildren();
  return host;
}

const section = (title, ...children) => el('section', {}, el('h2', {}, title), ...children);
const rowList = (rows, textKey = 'text') =>
  el('ul', { className: 'due-items' }, ...rows.map((row) => lineItem(row.label, row[textKey])));

function resultSections({ linked, none, waiting }) {
  return [
    (linked.length || none.length) > 0
      && section('Moved together', linked.length ? rowList(linked) : note('Nothing so far.')),
    none.length > 0 && section('No clear difference', rowList(none)),
    waiting.length > 0 && section('Not enough days yet', rowList(waiting)),
    el('p', { className: 'hint' }, CAVEAT),
  ].filter(Boolean);
}

export function showDaysCompared() {
  const host = frame();
  return enqueue(async () => {
    const data = {
      settings: await getSettings(),
      records: await entriesWithHabits(findingSources()),
      today: localDate(),
    };
    const choices = findingChoices(data);
    if (!choices.length) return host.replaceChildren(offNote(OFF_TEXT));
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

    host.replaceChildren(el('div', { className: 'due-form' }, field('Compare', select)), summary, results, notes);
    await compare();
  }, LOAD_FAILED);
}

function sinceNodes({ results, also }, nameOf) {
  const [waiting, compared] = [true, false].map((isWaiting) =>
    results.filter((result) => Boolean(result.waiting) === isWaiting));
  return [
    el('div', { className: 'comparison' },
      ...compared.flatMap((result) => [el('h3', {}, nameOf(result.id)), ...resultNodes(result)])),
    waiting.length > 0 && section('Not enough readings yet', el('ul', { className: 'due-items' },
      ...waiting.map(({ id, lines }) => lineItem(nameOf(id), ...lines)))),
    also && el('p', {}, also),
    el('p', { className: 'hint' }, SINCE_CAVEAT),
  ].filter(Boolean);
}

export function showSinceDate() {
  const host = frame();
  return enqueue(async () => {
    const settings = await getSettings();
    const switchedOn = CHARTED.filter((tracker) => isOn(tracker, settings));
    const read = await entriesWithHabits(trackersToRead({ value: { trackers: switchedOn.map(({ id }) => id) } }));
    const { trackers: offered, records } = withHabits(switchedOn, read, settings);
    const trackers = offered.filter(({ id }) => records.some(({ trackerId }) => trackerId === id));
    if (!offered.length) return host.replaceChildren(offNote(OFF_TEXT));
    const nameOf = (id) => trackers.find((tracker) => tracker.id === id).label;
    const today = localDate();
    const decisions = read
      .filter(({ trackerId, date }) => trackerId === DECISION.id && date < today)
      .sort((a, b) => b.date.localeCompare(a.date));

    const date = el('input', { type: 'date', min: EARLIEST_DATE, max: shiftDay(today, -1), value: changedOn });
    const select = el('select', {}, el('option', { value: '' }, 'Choose a decision'),
      ...decisions.map((record) =>
        el('option', { value: record.date }, `${record.value.decision}, ${fullDate(record.date)}`)));
    const matchDecision = () => {
      select.value = decisions.some((record) => record.date === changedOn) ? changedOn : '';
    };
    const period = el('p', { role: 'status' });
    const results = el('div', {});
    const notes = el('div', {});

    const notesOn = ({ results: found }) => {
      const compared = found.filter(({ waiting }) => !waiting).map(({ id }) => id);
      if (!compared.length) return [];
      const each = compared.map((id) => ({ label: nameOf(id), about: [id] }));
      const choices = each.length > 1 ? [...each, { label: 'Everything compared', about: compared }] : each;
      return [aboutNotes({ ids: compared, choices, startText: `Since ${fullDate(changedOn)}: ` })];
    };

    const compare = async () => {
      if (!changedOn) return;
      const comparison = comparisonSince(changedOn, trackers.map(({ id }) => id), read, today);
      period.textContent = comparison.periodText;
      results.replaceChildren(...sinceNodes(comparison, nameOf));
      notes.replaceChildren(...await Promise.all(notesOn(comparison)));
    };
    const choose = (next) => enqueue(() => {
      changedOn = next;
      return compare();
    }, LOAD_FAILED);
    date.onchange = () => {
      // Typing a year by hand passes through values such as 0002; wait for a plausible one.
      if (!date.value || date.value < date.min || date.value > date.max) return;
      choose(date.value).then(matchDecision);
    };
    select.onchange = () => {
      if (!select.value) return;
      date.value = select.value;
      choose(select.value);
    };

    matchDecision();
    host.replaceChildren(el('div', { className: 'due-form' }, field('Date I changed something', date),
      ...(decisions.length ? [field('Or start from a decision', select)] : [])), period, results, notes);
    await compare();
  }, LOAD_FAILED);
}
