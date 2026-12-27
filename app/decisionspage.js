import { localDate } from './trackers.js';
import { fullDate } from './due.js';
import { CHARTED } from './charts.js';
import {
  DECISION, TEXT_LIMIT, ANSWER_NOTE_LIMIT, WATCH_LIMIT, CHOICES, defaultRevisit, answersOf, canEdit, isOpenDecision,
  revisitProblem, decisionProblem, decisionValue, planAnswer, planChange, planEdit, planRemove,
  openDecisions, closedDecisions, dueForRevisit,
} from './decisions.js';
import { CAVEAT, trackersToRead, comparisonOf } from './compare.js';
import { byId, el, button, field, say, enqueue, saveThenRefresh, isOn, reconcile, twoStep } from './ui.js';
import {
  HABITS, FIRST_HABIT_ID, habitList, habitName, habitTrackers, isHabitWatch, REMOVED_HABIT,
} from './habits.js';
import { habitRecords, removedFirstHabit } from './habitactions.js';
import { putEntry, changeLinked, entriesOfTrackers, entriesWithTotals, getSettings } from './store.js';

const SAVE_FAILED = "Couldn't save that. Try again.";
const LOAD_FAILED = "Couldn't open your decisions. Close the app and open it again.";

const act = (write, refresh) => saveThenRefresh(write, refresh, SAVE_FAILED, LOAD_FAILED);

export function revisitBlock() {
  const list = el('ul', { className: 'due-list' });
  const element = el('section', { className: 'due', hidden: true }, el('h2', {}, 'Revisit'), list);

  function show(records) {
    const due = dueForRevisit(records.filter(({ trackerId }) => trackerId === DECISION.id), localDate());
    const single = ({ id, value }) => ({
      key: id,
      signature: JSON.stringify([value.decision, value.regret]),
      build: () => el('li', {},
        el('span', {}, value.decision, el('span', { className: 'detail' }, `Regret accepted: ${value.regret}`)),
        el('a', { href: '#/decisions', 'aria-label': `Revisit: ${value.decision}` }, 'Revisit')),
    });
    // Unanswered revisits must not pile up and push the day's readings off the screen.
    const folded = {
      key: 'folded',
      signature: String(due.length),
      build: () => el('li', {},
        el('span', {}, `${due.length} decisions to revisit`),
        el('a', { href: '#/decisions', 'aria-label': `Revisit ${due.length} decisions` }, 'Revisit')),
    };
    const items = due.length > 1 ? [folded] : due.map(single);
    reconcile(list, items, byId('today-title'));
    element.hidden = !items.length;
  }
  return { element, show };
}

const textInput = (maxLength, value = '') => el('input', { type: 'text', maxLength, autocomplete: 'off', value });

const dateInput = (date) => el('input', { type: 'date', defaultValue: date, max: '9999-12-31' });

function watchPicker(choices, linked) {
  const boxes = choices.map(({ id, label }) => ({
    label,
    box: el('input', { type: 'checkbox', value: id, defaultChecked: linked.includes(id) }),
  }));
  const chosen = () => boxes.filter(({ box }) => box.checked).map(({ box }) => box.value);
  const limit = () => {
    const full = chosen().length >= WATCH_LIMIT;
    for (const { box } of boxes) box.disabled = full && !box.checked;
  };
  const element = el('fieldset', { className: 'watch-picker', onchange: limit },
    el('legend', {}, 'Trackers to watch (up to three)'),
    ...boxes.map(({ box, label }) => el('label', {}, box, label)));
  limit();
  return { element, chosen, limit };
}

function submittingForm(nodes, { submitLabel, cancel, read, save, clear }) {
  const submit = el('button', { type: 'submit' }, submitLabel);
  const form = el('form', { className: 'due-form', noValidate: true }, ...nodes,
    el('div', { className: 'actions' }, submit, ...(cancel ? [button('Cancel', cancel)] : [])));
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const { fields, problem } = read();
    if (problem) return say(problem);
    saving = true;
    if (await save(fields)) clear?.(form);
    saving = false;
  };
  return form;
}

function decisionForm({ value, revisit, choices, adding, leading = [], clearAfterSave, ...actions }) {
  const decision = textInput(TEXT_LIMIT, value?.decision);
  const regret = textInput(TEXT_LIMIT, value?.regret);
  const date = dateInput(revisit);
  const watch = watchPicker(choices(value?.trackers ?? []), value?.trackers ?? []);
  return submittingForm(
    [...leading, field('Decision', decision), field("Regret I'm accepting", regret), field('Revisit date', date), watch.element],
    {
      ...actions,
      read() {
        const fields = { decision: decision.value, regret: regret.value, revisit: date.value, trackers: watch.chosen() };
        return { fields, problem: decisionProblem(fields, adding ? localDate() : undefined) };
      },
      clear: clearAfterSave ? (form) => {
        form.reset();
        watch.limit();
      } : undefined,
    });
}

function answerForm(record, choice, { cancel, choices, refresh }) {
  const seen = answersOf(record).length;
  const note = textInput(ANSWER_NOTE_LIMIT);
  const noteField = field('Note (optional)', note);
  const answer = (plan) => act(() => changeLinked(record.id, plan), refresh);

  if (choice === 'change') {
    const newId = crypto.randomUUID();
    return decisionForm({
      value: record.value, revisit: defaultRevisit(localDate()), choices, adding: true, leading: [noteField],
      submitLabel: 'Save change', cancel,
      save: (fields) => answer((current) =>
        planChange(current, { note: note.value.trim(), fields, newId }, seen, localDate())),
    });
  }
  const next = choice === 'keep' && dateInput(defaultRevisit(localDate()));
  return submittingForm([noteField, ...(next ? [field('Next revisit date', next)] : [])], {
    submitLabel: choice === 'keep' ? 'Save keep' : 'Save drop',
    cancel,
    read: () => ({ fields: next?.value, problem: next ? revisitProblem(next.value, localDate()) : undefined }),
    save: (revisit) => answer((current) =>
      planAnswer(current, { choice, note: note.value.trim(), revisit }, seen, localDate())),
  });
}

export function resultNodes({ lines, rows }) {
  if (lines) return lines.map((text) => el('p', {}, text));
  const headings = ['', 'Before', 'After'].map((text) => el(text ? 'th' : 'td', {}, text));
  return [el('table', {}, el('tr', {}, ...headings),
    ...rows.map(([option, ...counts]) => el('tr', {}, ...[option, ...counts].map((text) => el('td', {}, text)))))];
}

function beforeAndAfter(record, nameOf) {
  const body = el('div', {});
  const details = el('details', { className: 'comparison' }, el('summary', {}, 'Before and after'), body);
  details.ontoggle = () => {
    if (!details.open) return;
    enqueue(async () => {
      const records = [...await entriesWithTotals(trackersToRead(record)), ...await removedFirstHabit()];
      const { periodText, results, also } = comparisonOf(record, records, localDate());
      body.replaceChildren(
        el('p', {}, periodText),
        ...results.flatMap((result) => [el('h3', {}, nameOf(result.id)), ...resultNodes(result)]),
        ...(also ? [el('p', {}, also)] : []),
        el('p', { className: 'detail' }, CAVEAT));
    }, LOAD_FAILED);
  };
  return details;
}

function decisionRow(record, lines, context) {
  const { id, value } = record;
  const { refresh, choices, nameOf } = context;
  const open = isOpenDecision(record);
  const row = el('li', {});
  const panel = el('div', {});
  const past = el('ul', { className: 'answers' }, ...answersOf(record).map(({ on, choice, note }) =>
    el('li', {}, `${fullDate(on)}: ${CHOICES[choice]}.${note ? ` ${note}` : ''}`)));

  const named = (text, onclick, properties) =>
    button(text, onclick, { 'aria-label': `${text}: ${value.decision}`, ...properties });
  const swap = (content) => {
    panel.replaceChildren(content);
    content.querySelector('input, button').focus();
  };

  const showActions = (focused) => {
    const revisit = open && named('Revisit', showChoices);
    const edit = canEdit(record) && named('Edit', showEdit);
    const remove = twoStep({
      action: `remove decision ${id}`, trigger: 'Remove', confirm: 'Remove', className: 'remove',
      'aria-label': `Remove: ${value.decision}`, question: 'Remove this decision and its answers?',
      run: () => act(() => changeLinked(id, planRemove), refresh),
    });
    panel.replaceChildren(el('div', { className: 'actions' }, ...[revisit, edit, remove].filter(Boolean)));
    ({ revisit, edit })[focused]?.focus();
  };

  function showChoices() {
    const choose = (choice) => () => swap(answerForm(record, choice, { ...context, cancel: () => showActions('revisit') }));
    swap(el('div', { className: 'actions' },
      named('Keep', choose('keep')), named('Change', choose('change')), named('Drop', choose('drop')),
      button('Cancel', () => showActions('revisit'))));
  }

  function showEdit() {
    swap(decisionForm({
      value, revisit: value.revisit, choices, submitLabel: 'Save', cancel: () => showActions('edit'),
      save: (fields) => act(() => changeLinked(id, (current) => planEdit(current, fields)), refresh),
    }));
  }

  row.append(...lines.map((text, index) => el('span', { className: index ? 'detail' : 'item-name' }, text)), past, ...(value.trackers?.length ? [beforeAndAfter(record, nameOf)] : []), panel);
  showActions();
  return row;
}

export function showDecisionsPage() {
  return enqueue(async () => {
    const host = byId('decisions-content');
    host.replaceChildren();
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
    const heading = byId('decisions').querySelector('h1');
    const groups = [['Open', openDecisions], ['Closed', closedDecisions]].map(([title, pick]) => {
      const list = el('ul', { className: 'due-items' });
      return { pick, list, element: el('section', { hidden: true }, el('h2', {}, title), list) };
    });

    const refresh = async () => {
      const records = await entriesOfTrackers([DECISION.id]);
      const byRecordId = new Map(records.map((record) => [record.id, record]));
      for (const { pick, list, element } of groups) {
        const items = pick(records).map((record) => {
          const { decision, regret, revisit, trackers, previousId } = record.value;
          const previous = byRecordId.get(previousId);
          const lines = [
            decision,
            `Regret: ${regret}`,
            `Made ${fullDate(record.date)}`,
            isOpenDecision(record) && `Revisit ${fullDate(revisit)}`,
            trackers?.length && `Watching: ${trackers.map(nameOf).join(', ')}`,
            previous && `Changed from: ${previous.value.decision}`,
          ].filter(Boolean);
          return {
            key: record.id,
            signature: JSON.stringify([record.editedAt, lines]),
            build: () => decisionRow(record, lines, { refresh, choices, nameOf }),
          };
        });
        reconcile(list, items, heading);
        element.hidden = !items.length;
      }
    };

    const add = decisionForm({
      revisit: defaultRevisit(localDate()), choices, adding: true, clearAfterSave: true, submitLabel: 'Add',
      save: (fields) => act(() => putEntry({
        id: crypto.randomUUID(), trackerId: DECISION.id, date: localDate(), value: decisionValue(fields),
      }), refresh),
    });
    await refresh();
    host.append(el('details', {}, el('summary', {}, 'Add a decision'), add), ...groups.map(({ element }) => element));
  }, LOAD_FAILED);
}
