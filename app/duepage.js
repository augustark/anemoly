import { AMOUNT_RULES, localDate, parseNumber, formatAmount } from './trackers.js';
import {
  REPEATS, DUE_NAME_LIMIT, dueItems, openItems, dueValue, planDone, planUndo, canUndo, isOpen, fullDate,
  pastOccurrences, pastStatement,
} from './due.js';
import { byId, el, button, field, say, saveThenRefresh, reconcile, twoStep, isRepeatTap } from './ui.js';
import { personList, withText } from './people.js';
import { peopleFold, showPeople } from './peoplepicker.js';
import { putEntry, changeLinked } from './store.js';

const SAVE_FAILED = "Couldn't save that. Try again.";
const LOAD_FAILED = "Couldn't open your due dates. Close the app and open it again.";
const EARLIEST_DATE = '1900-01-01';
// Written out, not taken from trackerpage.js, which imports this module through the Money screen.
const BILLS_HASH = '#/tracker/money/bills';

const act = (write, refresh) => saveThenRefresh(write, refresh, SAVE_FAILED, LOAD_FAILED);

const markDone = ({ record, tracker }, outcome) => () =>
  changeLinked(record.id, (current) => planDone(current, tracker, localDate(), crypto.randomUUID(), outcome));

const undo = ({ record }) => () =>
  changeLinked(record.id, (current, next) => planUndo(current, next, localDate()));

const remove = ({ record }) => () =>
  changeLinked(record.id, (current) => (isOpen(current) ? [{ ...current, value: null, deleted: true }] : []));

const doneButton = (item, refresh) => {
  const label = item.tracker.doneLabel ?? 'Done';
  const { name } = item.record.value;
  return button(label, () => {
    // By name: the next occurrence, a new record, can appear under the same finger.
    if (!isRepeatTap(`done due ${name}`)) act(markDone(item), refresh);
  }, { 'aria-label': `${label}: ${name}` });
};

export function dueBlock(trackers) {
  const heading = el('h2', { tabIndex: -1, className: 'visually-hidden' }, 'Due');
  const list = el('ul', { className: 'due-list' });
  const element = el('section', { className: 'due', hidden: true }, heading, list);

  function show(records, refresh) {
    const items = dueItems(records, trackers, localDate()).map((item) => ({
      key: item.record.id,
      signature: JSON.stringify([item.text, item.done, item.undoable]),
      build() {
        const row = el('li', {}, el('span', {}, item.text));
        if (item.undoable) {
          row.append(button('Undo', () => act(undo(item), refresh), { 'aria-label': `Undo: ${item.record.value.name}` }));
        } else if (!item.done && !item.tracker.yearly) {
          row.append(doneButton(item, refresh));
        }
        return row;
      },
    }));
    reconcile(list, items, byId('day-title'));
    element.hidden = !items.length;
  }
  return { element, show };
}

export function dueForm(tracker, { record, save, cancel }) {
  const name = el('input', { type: 'text', maxLength: DUE_NAME_LIMIT, autocomplete: 'off', value: record?.value.name ?? '' });
  // No value unless editing, so that a defaultValue set later still shows.
  const date = el('input', { type: 'date', min: EARLIEST_DATE, max: '9999-12-31', ...(record && { value: record.date }) });
  const repeat = !tracker.yearly && !tracker.noRepeat && el('select', {},
    el('option', { value: '' }, "Doesn't repeat"),
    ...Object.keys(REPEATS).map((key) => el('option', { value: key }, `Every ${key}`)));
  if (repeat) repeat.value = record?.value.repeat ?? '';
  const amount = tracker.hasAmount && el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', value: record?.value.amount ?? '' });

  const people = tracker.hasPeople
    && peopleFold('People', record ? `People for ${record.value.name}` : `People for a new item in ${tracker.label}`);

  const form = el('form', { className: 'due-form', noValidate: true },
    field('Name', name), field(tracker.yearly ? 'Date' : 'Due date', date));
  if (repeat) form.append(field('Repeat', repeat));
  if (amount) form.append(field('Amount (optional)', amount));
  if (people) {
    people.show(record?.value.people);
    form.append(people.element);
  }
  const submit = el('button', { type: 'submit' }, record ? 'Save' : 'Add');
  form.append(el('div', { className: 'actions' }, submit, ...(cancel ? [button('Cancel', cancel)] : [])));

  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const parsed = amount ? parseNumber(amount.value, AMOUNT_RULES) : { value: null };
    const named = tracker.phrase === 'catchUp' ? people.chosenNames().join(', ') : '';
    const chosenName = name.value.trim() || (named.length <= DUE_NAME_LIMIT ? named : '');
    const problem = (!chosenName && 'Enter a name.')
      || (!(date.value >= EARLIEST_DATE) && 'Choose a date.')
      || parsed.error;
    if (problem) return say(`${tracker.label}: ${problem}`);
    saving = true;
    const fields = {
      name: chosenName, repeat: repeat ? repeat.value : '', amount: parsed.value, people: people ? people.chosen() : [],
    };
    if (await save(fields, date.value) && !record) {
      form.reset();
      if (people) people.show([]);
    }
    saving = false;
  };
  return form;
}

function paidForm(item, refresh, cancel) {
  const { record, tracker } = item;
  const { name, amount: usual } = record.value;
  const amount = el('input', {
    type: 'text', inputMode: 'decimal', autocomplete: 'off', placeholder: usual ?? '', 'aria-label': `Amount paid: ${name}`,
  });
  const form = el('form', { className: 'due-form', noValidate: true },
    el('span', { className: 'item-name' }, name),
    field('Amount paid', amount),
    el('div', { className: 'actions' },
      el('button', { type: 'submit', 'aria-label': `Paid: ${name}` }, 'Paid'),
      button('Cancel', cancel, { 'aria-label': `Cancel: ${name}` })));
  form.onsubmit = (event) => {
    event.preventDefault();
    const { value, error } = parseNumber(amount.value, AMOUNT_RULES);
    if (error || value === null) return say(`${tracker.label}: ${error ?? 'Enter the amount paid.'}`);
    act(markDone(item, { paid: value }), refresh);
  };
  return form;
}

function pastFold({ record, past, undoable }, unfolded, undoPast) {
  const { name } = record.value;
  const chain = past.at(-1).id;
  const lines = past.map((previous, index) => el('li', {},
    el('span', {}, pastStatement(previous.value)),
    ...(index === 0 && undoable ? [button('Undo', () => undoPast(previous), { 'aria-label': `Undo: ${name}` })] : [])));
  const fold = el('details', { open: unfolded.has(chain) },
    el('summary', { 'aria-label': `Past payments: ${name}` }, 'Past payments'),
    el('ul', { className: 'past' }, ...lines));
  fold.ontoggle = () => (fold.open ? unfolded.add(chain) : unfolded.delete(chain));
  return fold;
}

const repeatOf = ({ record: { value }, tracker }) => (tracker.noRepeat ? undefined : value.repeat);

const describe = (item) => {
  const { record: { value }, tracker, date, names } = item;
  const repeat = tracker.yearly ? 'year' : repeatOf(item);
  return [value.amount != null && formatAmount(value.amount), fullDate(date), repeat && `every ${repeat}`, names]
    .filter(Boolean).join(', ');
};

function itemRow(item, refresh, unfolded, undoPast) {
  const { record, tracker } = item;
  const { name } = record.value;
  const row = el('li', {});

  const showSummary = () => {
    const edit = button('Edit', showForm, { 'aria-label': `Edit ${name}` });
    const other = tracker.hasAmount && button('Other amount', showPaidForm, { 'aria-label': `Other amount: ${name}` });
    const skip = tracker.hasAmount && record.value.repeat && button('Skip', () => {
      if (!isRepeatTap('skip due')) act(markDone(item, { skipped: true }), refresh);
    }, { 'aria-label': `Skip: ${name}` });
    const actions = el('div', { className: 'actions' },
      ...(tracker.yearly ? [] : [doneButton(item, refresh)]),
      ...[other, skip].filter(Boolean),
      edit,
      twoStep({
        action: `remove due ${record.id}`, trigger: 'Remove', confirm: 'Remove', className: 'remove', 'aria-label': `Remove ${name}`,
        question: repeatOf(item) ? 'Remove this and stop it repeating?' : 'Remove this?',
        run: () => act(remove(item), refresh),
      }));
    row.replaceChildren(el('span', { className: 'item-name' }, name), el('span', { className: 'detail' }, describe(item)), actions);
    if (item.past.length) row.append(pastFold(item, unfolded, undoPast));
    return { edit, other };
  };

  function showPaidForm() {
    const form = paidForm(item, refresh, () => showSummary().other.focus());
    row.replaceChildren(form);
    form.querySelector('input').focus();
  }

  function showForm() {
    const form = dueForm(tracker, {
      record,
      cancel: () => showSummary().edit.focus(),
      save: (fields, date) => act(() => changeLinked(record.id, (current) =>
        (isOpen(current) ? [{ ...current, date, value: dueValue(fields, date, current) }] : [])), refresh),
    });
    row.replaceChildren(form);
    form.querySelector('input').focus();
  }

  showSummary();
  return row;
}

export const addDue = (tracker, id, fields, date, refresh) => act(() =>
  putEntry({ id, trackerId: tracker.id, date, value: dueValue(fields, date) }), refresh);

// The rows of open items in one list, for reconcile.
export function dueRows(list, refresh) {
  const unfolded = new Set();
  const undoPast = async (record) => {
    await act(undo({ record }), refresh);
    [...list.children].find((row) => row.dataset.key === record.id)?.querySelector('button').focus();
  };
  return (records, item) => {
    const past = item.tracker.hasAmount ? pastOccurrences(records, item.record) : [];
    const undoable = canUndo(past[0], item.record, localDate());
    const names = withText(item.record.value.people, personList(records));
    return {
      key: item.record.id,
      signature: JSON.stringify([item.record.editedAt, item.date, names, undoable, past.map(({ id, editedAt }) => [id, editedAt])]),
      build: () => itemRow({ ...item, names, past, undoable }, refresh, unfolded, undoPast),
    };
  };
}

export function dueSection(tracker, refresh, title = tracker.label) {
  const heading = el('h2', { tabIndex: -1 }, title);
  const list = el('ul', { className: 'due-items' });
  const add = dueForm(tracker, {
    save: (fields, date) => addDue(tracker, crypto.randomUUID(), fields, date, refresh),
  });
  const row = dueRows(list, refresh);
  const element = el('section', {}, heading, list, el('details', {}, el('summary', { 'aria-label': `Add to ${tracker.label}` }, 'Add'), add));
  return {
    element,
    show(records) {
      showPeople(element, records);
      reconcile(list, openItems(records, tracker, localDate()).map((item) => row(records, item)), heading);
    },
  };
}

export function allDueSections(trackers, refresh) {
  const billsLink = (tracker) => el('a', { className: 'tracker-link', href: BILLS_HASH }, tracker.label);
  return trackers.map((tracker) =>
    dueSection(tracker, refresh, tracker.id === 'bills' ? billsLink(tracker) : tracker.label));
}
