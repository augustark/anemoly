import { localDate, dateLabel } from './trackers.js';
import { fullDate } from './due.js';
import { CHARTED } from './charts.js';
import {
  DECISION, TEXT_LIMIT, ANSWER_NOTE_LIMIT, WATCH_LIMIT, CHOICES, defaultRevisit, answersOf, canEdit, isOpenDecision,
  decisionProblem, decisionValue, planAnswer, planChange, planEdit, planRemove,
  openDecisions, closedDecisions, dueForRevisit,
} from './decisions.js';
import { CAVEAT, trackersToRead, comparisonOf } from './compare.js';
import { byId, el, button, field, note, say, enqueue, isOn, saveChange, saveWithUndo, redrawPage, replaceHash, setPageAdd } from './ui.js';
import {
  HABITS, FIRST_HABIT_ID, habitList, habitName, habitTrackers, isHabitWatch, REMOVED_HABIT,
} from './habits.js';
import { habitRecords, removedFirstHabit } from './habitactions.js';
import { putEntry, changeLinked, entriesOfTrackers, entriesWithTotals, getSettings } from './store.js';
import { openSheet } from './sheet.js';
import { dateSheet } from './pickers.js';
import { moreButton } from './habitparts.js';
import { actions, mainButton, section, small, entryRows, foldRow, facts, resultCard, sheetRow } from './trackerparts.js';

const LOAD_FAILED = "Couldn't open your decisions. Close the app and open it again.";
export const DECISIONS_HASH = '#/decisions';
const decisionHash = (id) => `${DECISIONS_HASH}/${encodeURIComponent(id)}`;

const load = () => entriesOfTrackers([DECISION.id]);

const textInput = (maxLength, value = '') => el('input', { type: 'text', maxLength, autocomplete: 'off', value, className: 'boxed' });

function watchPicker(offered, linked, onChange = () => {}) {
  const boxes = offered.map(({ id, label }) => ({
    label,
    box: el('input', { type: 'checkbox', value: id, defaultChecked: linked.includes(id) }),
  }));
  const chosen = () => boxes.filter(({ box }) => box.checked).map(({ box }) => box.value);
  const limit = () => {
    const full = chosen().length >= WATCH_LIMIT;
    for (const { box } of boxes) box.disabled = full && !box.checked;
  };
  const element = el('fieldset', {
    className: 'watch-picker',
    onchange: () => {
      limit();
      onChange();
    },
  }, el('legend', {}, `Trackers to watch (up to ${WATCH_LIMIT})`),
  el('div', { className: 'small-boxes' }, ...boxes.map(({ box, label }) => el('label', {}, box, label))));
  limit();
  return { element, chosen };
}

// The decision, its regret, revisit date and watched trackers. onSave runs after each finished change.
function decisionFields(value, offered, onSave = () => {}) {
  let revisit = value.revisit;
  const text = el('textarea', {
    className: 'boxed', rows: 2, maxLength: TEXT_LIMIT, value: value.decision ?? '',
    placeholder: 'What did you decide?', 'aria-label': 'Decision', onchange: () => onSave(),
  });
  const regret = textInput(TEXT_LIMIT, value.regret);
  regret.onchange = () => onSave();
  const dateRow = el('div', {});
  const showDate = () => dateRow.replaceChildren(sheetRow('Revisit date', dateLabel(revisit, localDate()), () =>
    dateSheet({ title: 'Revisit date', start: revisit }, (chosen) => {
      if (!chosen) return;
      revisit = chosen;
      showDate();
      dateRow.querySelector('button').focus();
      onSave();
    })));
  showDate();
  const watch = watchPicker(offered, value.trackers ?? [], () => onSave());
  return {
    nodes: [
      text,
      el('div', { className: 'card' }, el('h2', {}, 'The trade'), field("Regret I'm accepting", regret), dateRow),
      el('div', { className: 'card' }, watch.element),
    ],
    read: () => ({ decision: text.value, regret: regret.value, revisit, trackers: watch.chosen() }),
  };
}

async function context() {
  const settings = await getSettings();
  const habitData = await habitRecords();
  const choices = (linked) => {
    const habits = habitTrackers(habitList(habitData, settings, linked));
    const offered = CHARTED
      .flatMap((tracker) => (tracker.id === HABITS.id ? habits : [tracker]))
      .filter((tracker) => linked.includes(tracker.id)
        || (!tracker.away && isOn({ ...tracker, id: tracker.switchId ?? tracker.id }, settings)))
      .map(({ id, label }) => ({ id, label }));
    // A watched habit since removed stays ticked, so that editing does not drop it unasked.
    const gone = linked.filter((id) => (id === FIRST_HABIT_ID || isHabitWatch(id))
      && !offered.some((choice) => choice.id === id));
    return [...offered, ...gone.map((id) => ({ id, label: REMOVED_HABIT }))];
  };
  const nameOf = (id) => {
    if (id === FIRST_HABIT_ID || isHabitWatch(id)) return habitName(habitData, settings, id);
    return CHARTED.find((candidate) => candidate.id === id)?.label ?? id;
  };
  return { choices, nameOf };
}

function addSheet(offered, refresh) {
  const fields = decisionFields({ revisit: defaultRevisit(localDate()) }, offered);
  const dialog = openSheet({
    title: 'New decision',
    content: fields.nodes,
    actions: [mainButton('Add', async () => {
      const read = fields.read();
      const problem = decisionProblem(read, localDate());
      if (problem) return say(problem);
      dialog.close();
      await saveChange(async () => {
        await putEntry({ id: crypto.randomUUID(), trackerId: DECISION.id, date: localDate(), value: decisionValue(read) });
      }, refresh);
    }), button('Close', () => dialog.close())],
  });
}

const lastAnswer = (record) => answersOf(record).at(-1);
const answeredText = ({ on, choice }) => `${CHOICES[choice][0].toUpperCase()}${CHOICES[choice].slice(1)} ${fullDate(on)}`;

const rowsOf = (records, detailOf) => entryRows(records.map((record) => ({
  key: record.id,
  name: record.value.decision,
  detail: detailOf(record),
  onOpen: () => { location.hash = decisionHash(record.id); },
  onward: true,
})));

const headed = (title, records, detailOf) => el('section', {},
  el('div', { className: 'headed' }, el('h2', {}, title), el('span', { className: 'count' }, String(records.length))),
  rowsOf(records, detailOf));

export function showDecisionsPage() {
  return enqueue(async () => {
    const host = byId('decisions-content');
    const page = byId('decisions');
    page.querySelector('h1').textContent = 'Decisions';
    page.querySelector('.back').setAttribute('href', '#/');
    byId('decisions-actions').replaceChildren();
    const { choices } = await context();
    setPageAdd('Add a decision', () => addSheet(choices([]), redrawPage));
    const records = await load();
    const today = localDate();
    const due = dueForRevisit(records, today);
    const open = openDecisions(records).filter((record) => !due.includes(record));
    const closed = closedDecisions(records);
    host.replaceChildren(...[
      due.length > 0 && headed('To revisit', due, ({ value }) => `Regret: ${value.regret}`),
      open.length > 0 && headed('Open', open, ({ value }) => `Revisit ${fullDate(value.revisit)}`),
      closed.length > 0 && foldRow('Closed', rowsOf(closed, (record) => answeredText(lastAnswer(record)))),
      !records.length && note('No decisions yet.'),
    ].filter(Boolean));
  }, LOAD_FAILED);
}

function beforeAndAfter(record, nameOf) {
  const body = el('div', {});
  const fold = foldRow('Before and after', body);
  fold.ontoggle = () => {
    if (!fold.open) return;
    enqueue(async () => {
      const records = [...await entriesWithTotals(trackersToRead(record)), ...await removedFirstHabit()];
      const { periodText, results, also } = comparisonOf(record, records, localDate());
      body.replaceChildren(
        small(periodText),
        ...results.map((result) => resultCard(nameOf(result.id), result)),
        ...(also ? [el('p', {}, also)] : []),
        small(CAVEAT));
    }, LOAD_FAILED);
  };
  return fold;
}

function answerCard(record, due) {
  const seen = answersOf(record).length;
  const remark = textInput(ANSWER_NOTE_LIMIT);
  const today = localDate();
  const answer = (message, plan) => saveWithUndo(message,
    async () => { await changeLinked(record.id, plan); }, load, redrawPage);
  const answered = (choice) => () => {
    const revisit = choice === 'keep' ? defaultRevisit(today) : undefined;
    const message = choice === 'keep' ? `Kept. Back ${fullDate(revisit)}.` : 'Dropped.';
    answer(message, (current) => planAnswer(current, { choice, note: remark.value.trim(), revisit }, seen, today));
  };
  const change = async () => {
    const newId = crypto.randomUUID();
    const { decision, regret, trackers = [] } = record.value;
    const fields = { decision, regret, trackers, revisit: defaultRevisit(today) };
    const saved = await answer('Changed. Edit the new decision here.',
      (current) => planChange(current, { note: remark.value.trim(), fields, newId }, seen, today));
    if (saved) location.hash = decisionHash(newId);
  };
  return el('div', { className: 'card' },
    el('h2', {}, due ? 'Time to revisit' : 'Still right?'),
    field('Note (optional)', remark),
    actions(button('Keep', answered('keep')), button('Change', change), button('Drop', answered('drop'))));
}

function onePage(record, records, { choices, nameOf }) {
  const { id, value } = record;
  const today = localDate();
  const due = dueForRevisit(records, today).some((own) => own.id === id);
  const previous = records.find((own) => own.id === value.previousId);
  const answer = isOpenDecision(record) && record.date < today && answerCard(record, due);
  let main;
  if (canEdit(record)) {
    const fields = decisionFields(value, choices(value.trackers ?? []), () => {
      const read = fields.read();
      const problem = decisionProblem(read);
      if (problem) return say(problem);
      saveChange(async () => { await changeLinked(id, (current) => planEdit(current, read)); }, async () => {});
    });
    main = fields.nodes;
  } else {
    main = [
      el('h2', { className: 'decision-text' }, value.decision),
      facts([
        ['Regret', value.regret],
        ...(isOpenDecision(record) ? [['Revisit', fullDate(value.revisit)]] : []),
        ...(value.trackers?.length ? [['Watching', value.trackers.map(nameOf).join(', ')]] : []),
      ]),
    ];
  }
  const [decision, ...rest] = main;
  return [
    decision,
    ...(due && answer ? [answer] : []),
    ...rest,
    small(`Made ${fullDate(record.date)}`),
    ...(previous ? [rowsOf([previous], () => 'Changed from this')] : []),
    ...(answersOf(record).length ? [section('Past answers', facts(answersOf(record).map((given) =>
      [answeredText(given), '', given.note])))] : []),
    ...(value.trackers?.length ? [beforeAndAfter(record, nameOf)] : []),
    ...(!due && answer ? [answer] : []),
  ];
}

function showDecision(hash) {
  return enqueue(async () => {
    const host = byId('decisions-content');
    const page = byId('decisions');
    page.querySelector('h1').textContent = 'Decision';
    page.querySelector('.back').setAttribute('href', DECISIONS_HASH);
    const records = await load();
    const record = records.find((own) => decisionHash(own.id) === hash);
    if (!record) return replaceHash(DECISIONS_HASH);
    byId('decisions-actions').replaceChildren(moreButton('this decision', () => [[{
      name: 'Remove',
      symbol: 'trash',
      isDanger: true,
      run: () => saveWithUndo('Removed.', async () => { await changeLinked(record.id, planRemove); }, load, redrawPage),
    }]]));
    host.replaceChildren(...onePage(record, records, await context()));
  }, LOAD_FAILED);
}

export const decisionPageFor = (hash) => (hash.startsWith(`${DECISIONS_HASH}/`)
  ? { id: 'decisions', show: () => showDecision(hash) }
  : undefined);
