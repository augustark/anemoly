import { TRACKERS, AMOUNT_RULES, localDate, parseNumber, formatAmount } from './trackers.js';
import {
  REPEATS, DUE_NAME_LIMIT, dueItems, openItems, dueValue, planDone, planUndo, canUndo, isOpen, fullDate,
  pastOccurrences, pastStatement,
} from './due.js';
import { byId, el, button, field, say, enqueue, saveThenRefresh, isOn, reconcile, twoStep, isRepeatTap } from './ui.js';
import { putEntry, changeLinked, entriesOfTrackers, getSettings } from './store.js';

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

function dueForm(tracker, { record, save, cancel }) {
  const name = el('input', { type: 'text', maxLength: DUE_NAME_LIMIT, autocomplete: 'off', value: record?.value.name ?? '' });
  const date = el('input', { type: 'date', min: EARLIEST_DATE, value: record?.date ?? '' });
  const repeat = !tracker.yearly && el('select', {},
    el('option', { value: '' }, "Doesn't repeat"),
    ...Object.keys(REPEATS).map((key) => el('option', { value: key }, `Every ${key}`)));
  if (repeat) repeat.value = record?.value.repeat ?? '';
  const amount = tracker.hasAmount && el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', value: record?.value.amount ?? '' });

  const form = el('form', { className: 'due-form', noValidate: true },
    field('Name', name), field(tracker.yearly ? 'Date' : 'Due date', date));
  if (repeat) form.append(field('Repeat', repeat));
  if (amount) form.append(field('Amount (optional)', amount));
  const submit = el('button', { type: 'submit' }, record ? 'Save' : 'Add');
  form.append(el('div', { className: 'actions' }, submit, ...(cancel ? [button('Cancel', cancel)] : [])));

  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const parsed = amount ? parseNumber(amount.value, AMOUNT_RULES) : { value: null };
    const problem = (!name.value.trim() && 'Enter a name.')
      || (!(date.value >= EARLIEST_DATE) && 'Choose a date.')
      || parsed.error;
    if (problem) return say(`${tracker.label}: ${problem}`);
    saving = true;
    const fields = { name: name.value.trim(), repeat: repeat ? repeat.value : '', amount: parsed.value };
    if (await save(fields, date.value) && !record) form.reset();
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

const describe = ({ record: { value }, tracker, date }) => {
  const repeat = tracker.yearly ? 'year' : value.repeat;
  return [value.amount != null && formatAmount(value.amount), fullDate(date), repeat && `every ${repeat}`]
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
        question: record.value.repeat ? 'Remove this and stop it repeating?' : 'Remove this?',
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

export function dueSection(tracker, refresh, title = tracker.label) {
  const heading = el('h2', { tabIndex: -1 }, title);
  const list = el('ul', { className: 'due-items' });
  const add = dueForm(tracker, {
    save: (fields, date) => act(() =>
      putEntry({ id: crypto.randomUUID(), trackerId: tracker.id, date, value: dueValue(fields, date) }), refresh),
  });
  const unfolded = new Set();
  const undoPast = async (record) => {
    await act(undo({ record }), refresh);
    [...list.children].find((row) => row.dataset.key === record.id)?.querySelector('button').focus();
  };
  return {
    element: el('section', {}, heading, list, el('details', {}, el('summary', { 'aria-label': `Add to ${tracker.label}` }, 'Add'), add)),
    show(records) {
      const today = localDate();
      reconcile(list, openItems(records, tracker, today).map((item) => {
        const past = tracker.hasAmount ? pastOccurrences(records, item.record) : [];
        const undoable = canUndo(past[0], item.record, today);
        return {
          key: item.record.id,
          signature: JSON.stringify([item.record.editedAt, item.date, undoable, past.map(({ id, editedAt }) => [id, editedAt])]),
          build: () => itemRow({ ...item, past, undoable }, refresh, unfolded, undoPast),
        };
      }), heading);
    },
  };
}

export function showDuePage() {
  return enqueue(async () => {
    const host = byId('due-content');
    host.replaceChildren();
    const settings = await getSettings();
    const trackers = TRACKERS.filter((tracker) => tracker.type === 'due' && isOn(tracker, settings));
    if (!trackers.length) {
      host.append(el('p', { className: 'empty' }, 'No due date trackers are on. ', el('a', { href: '#/trackers' }, 'Choose trackers')));
      return;
    }
    let sections = [];
    const refresh = async () => {
      const records = await entriesOfTrackers(trackers.map(({ id }) => id));
      for (const section of sections) section.show(records);
    };
    const billsLink = (tracker) => el('a', { className: 'tracker-link', href: BILLS_HASH }, tracker.label);
    sections = trackers.map((tracker) =>
      dueSection(tracker, refresh, tracker.id === 'bills' ? billsLink(tracker) : tracker.label));
    await refresh();
    host.replaceChildren(...sections.map(({ element }) => element));
  }, LOAD_FAILED);
}
