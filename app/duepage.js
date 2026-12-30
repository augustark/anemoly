import { AMOUNT_RULES, localDate, nearLabel, parseNumber, formatAmount } from './trackers.js';
import { openSheet } from './sheet.js';
import { inlineReading, section } from './trackerparts.js';
import {
  REPEATS, DUE_NAME_LIMIT, DUE_NOTE_LIMIT, openItems, dueValue, planDone, planUndo, planCorrection, canUndo,
  isOpen, fullDate, pastOccurrences, pastStatement, lastDone, costId,
} from './due.js';
import {
  el, button, field, note, say, saveThenRefresh, reconcile, twoStep, isRepeatTap, isOn, offNote, setPageAdd, keepPlace,
} from './ui.js';
import { CATEGORY, categoryList, categoryName } from './categories.js';
import { personList, withText } from './people.js';
import { peopleFold, showPeople } from './peoplepicker.js';
import { putEntry, changeLinked, entriesOfTrackers, getSettings } from './store.js';
import { accountChoices } from './moneysheet.js';

const SAVE_FAILED = "Couldn't save that. Try again.";
const LOAD_FAILED = "Couldn't open your due dates. Close the app and open it again.";
const EARLIEST_DATE = '1900-01-01';
// Written out, not taken from trackerpage.js, which imports this module through the Money screen.
const BILLS_HASH = '#/tracker/money/bills';
export const DUE_PAGE_IDS = ['checkups', 'cleaning', 'home-maintenance', 'expirations'];

export const act = (write, refresh) => saveThenRefresh(write, refresh, SAVE_FAILED, LOAD_FAILED);

const markDone = ({ record, tracker }, outcome) => () => changeLinked(record.id, (current, next, entry) =>
  planDone(current, tracker, localDate(), crypto.randomUUID(), outcome, entry));

export const undo = ({ record }) => () =>
  changeLinked(record.id, (current, next, entry) => planUndo(current, next, localDate(), entry));

const remove = ({ record }) => () =>
  changeLinked(record.id, (current) => (isOpen(current) ? [{ ...current, value: null, deleted: true }] : []));

export const skipDue = (item, refresh) => {
  if (!isRepeatTap('skip due')) act(markDone(item, { skipped: true }), refresh);
};

export const doneButton = (item, refresh) => {
  const label = item.tracker.doneLabel ?? 'Done';
  const { name } = item.record.value;
  return button(label, () => {
    // By name: the next occurrence, a new record, can appear under the same finger.
    if (!isRepeatTap(`done due ${name}`)) act(markDone(item), refresh);
  }, { 'aria-label': `${label}: ${name}` });
};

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

  const noteInput = tracker.hasNote && el('input', {
    type: 'text', maxLength: DUE_NOTE_LIMIT, autocomplete: 'off', value: record?.value.note ?? '',
  });

  const form = el('form', { className: 'due-form', noValidate: true },
    field('Name', name), field(tracker.yearly ? 'Date' : 'Due date', date));
  if (repeat) form.append(field('Repeat', repeat));
  if (amount) form.append(field('Amount (optional)', amount));
  if (noteInput) form.append(field('Note (optional)', noteInput));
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
      || (!(date.value && date.validity.valid) && 'Choose a date.')
      || parsed.error;
    if (problem) return say(`${tracker.label}: ${problem}`);
    saving = true;
    const fields = {
      name: chosenName, repeat: repeat ? repeat.value : '', amount: parsed.value, people: people ? people.chosen() : [],
      note: noteInput ? noteInput.value.trim() : '',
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
    type: 'text', inputMode: 'decimal', autocomplete: 'off', value: usual ?? '', 'aria-label': `Amount paid: ${name}`,
  });
  const account = item.accounts && el('select', {}, ...item.accounts.map(([key, label]) => el('option', { value: key }, label)));
  const form = el('form', { className: 'due-form', noValidate: true },
    el('span', { className: 'item-name' }, name),
    field('Amount paid', amount),
    ...(account ? [field('Paid from', account)] : []),
    el('div', { className: 'actions' },
      el('button', { type: 'submit', 'aria-label': `Paid: ${name}` }, 'Paid'),
      button('Cancel', cancel, { 'aria-label': `Cancel: ${name}` })));
  form.onsubmit = (event) => {
    event.preventDefault();
    const { value, error } = parseNumber(amount.value, AMOUNT_RULES);
    if (error || value === null) return say(`${tracker.label}: ${error ?? 'Enter the amount paid.'}`);
    act(markDone(item, { paid: value, account: account?.value }), refresh);
  };
  return form;
}

// Note and cost of one done time, either as it is being done or afterwards.
function detailsForm({ tracker, name, saved, spend, categoryLabel, submitLabel, submitName, save, cancel }) {
  const noteInput = el('input', { type: 'text', maxLength: DUE_NOTE_LIMIT, autocomplete: 'off', value: saved.note ?? '' });
  const cost = el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', value: saved.cost ?? '' });
  const tick = el('input', { type: 'checkbox', checked: spend });
  const form = el('form', { className: 'due-form', noValidate: true },
    el('span', { className: 'item-name' }, name),
    field('Note (optional)', noteInput),
    field('Cost (optional)', cost),
    el('label', { className: 'check' }, tick, `Add to Spending, under ${categoryLabel}`),
    el('div', { className: 'actions' },
      el('button', { type: 'submit', 'aria-label': submitName }, submitLabel),
      button('Cancel', cancel, { 'aria-label': `Cancel: ${name}` })));
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const { value, error } = parseNumber(cost.value, AMOUNT_RULES);
    const problem = error || (tick.checked && value === null && 'Enter a cost to add it to Spending.');
    if (problem) return say(`${tracker.label}: ${problem}`);
    saving = true;
    await save({ note: noteInput.value.trim(), cost: value, spend: tick.checked });
    saving = false;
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

function itemRow(item, refresh, unfolded, undoPast, startsPaying) {
  const { record, tracker } = item;
  const { name } = record.value;
  const row = el('li', {});

  const showSummary = () => {
    const edit = button('Edit', showForm, { 'aria-label': `Edit ${name}` });
    const other = tracker.hasAmount && button('Other amount', showPaidForm, { 'aria-label': `Other amount: ${name}` });
    const details = tracker.hasCost
      && button('Done with details', showDetailsForm, { 'aria-label': `Done with details: ${name}` });
    const skip = tracker.hasAmount && record.value.repeat && button('Skip', () => skipDue(item, refresh), { 'aria-label': `Skip: ${name}` });
    const actions = el('div', { className: 'actions' },
      ...(tracker.yearly ? [] : [doneButton(item, refresh)]),
      ...[details, other, skip].filter(Boolean),
      edit,
      twoStep({
        action: `remove due ${record.id}`, trigger: 'Remove', confirm: 'Remove', className: 'remove', 'aria-label': `Remove ${name}`,
        question: repeatOf(item) ? 'Remove this and stop it repeating?' : 'Remove this?',
        run: () => act(remove(item), refresh),
      }));
    row.replaceChildren(el('span', { className: 'item-name' }, name), el('span', { className: 'detail' }, describe(item)),
      ...(record.value.note ? [el('span', { className: 'detail' }, record.value.note)] : []), actions);
    if (item.past.length) row.append(pastFold(item, unfolded, undoPast));
    return { edit, other, details };
  };

  function showDetailsForm() {
    const form = detailsForm({
      tracker, name, saved: record.value, spend: false, categoryLabel: item.categoryLabel,
      submitLabel: 'Done', submitName: `Done: ${name}`,
      cancel: () => showSummary().details.focus(),
      save: (fields) => {
        // Armed for the one tap button that can appear under the same finger.
        isRepeatTap(`done due ${name}`);
        return act(markDone(item, fields), refresh);
      },
    });
    row.replaceChildren(form);
    form.querySelector('input').focus();
  }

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

  if (startsPaying) showPaidForm();
  else showSummary();
  return row;
}

export const addDue = (tracker, id, fields, date, refresh) => act(() =>
  putEntry({ id, trackerId: tracker.id, date, value: dueValue(fields, date) }), refresh);

// The rows of open items in one list, for reconcile.
export function dueRows(list, refresh, { startsPaying = false } = {}) {
  const unfolded = new Set();
  const undoPast = async (record) => {
    await act(undo({ record }), refresh);
    [...list.children].find((row) => row.dataset.key === record.id)?.querySelector('button').focus();
  };
  return (records, item) => {
    const past = item.tracker.hasAmount ? pastOccurrences(records, item.record) : [];
    const undoable = canUndo(past[0], item.record, localDate());
    const names = withText(item.record.value.people, personList(records));
    const categoryLabel = item.tracker.hasCost && categoryName(categoryList(records), item.tracker.costCategory);
    return {
      key: item.record.id,
      signature: JSON.stringify([
        item.record.editedAt, item.date, names, undoable, categoryLabel, past.map(({ id, editedAt }) => [id, editedAt]),
      ]),
      build: () => itemRow({ ...item, names, past, undoable, categoryLabel, accounts: item.tracker.id === 'bills' && accountChoices(records) }, refresh, unfolded, undoPast, startsPaying),
    };
  };
}

export function dueSection(tracker, refresh, title = tracker.label, emptyText = '') {
  const heading = el('h2', { tabIndex: -1 }, title);
  const list = el('ul', { className: 'due-items' });
  const add = dueForm(tracker, {
    save: (fields, date) => addDue(tracker, crypto.randomUUID(), fields, date, refresh),
  });
  const row = dueRows(list, refresh);
  const empty = note(emptyText);
  const element = el('section', {}, heading, list, empty, el('details', {}, el('summary', { 'aria-label': `Add to ${tracker.label}` }, 'Add'), add));
  return {
    element,
    show(records) {
      showPeople(element, records);
      const items = openItems(records, tracker, localDate());
      empty.hidden = !emptyText || items.length > 0;
      reconcile(list, items.map((item) => row(records, item)), heading);
    },
  };
}

const chainOf = ({ record, earlier }) => earlier.at(-1)?.id ?? record.id;

// With `only`, the one chain of done times of that id.
function doneSection(tracker, refresh, comingUp, only) {
  // "Last replaced" and the like would be a guess about an expiry.
  const word = tracker.phrase === 'expiry' ? 'Done' : 'Last done';
  const heading = el('h2', { tabIndex: -1 }, word);
  const list = el('ul', { className: 'due-items' });
  const unfolded = new Set();

  async function undoDone(record) {
    await act(undo({ record }), refresh);
    comingUp.querySelector(`[data-key="${CSS.escape(record.id)}"] button`)?.focus();
  }

  function line({ record, entry, categoryLabel, lead, undoable }) {
    const { name, note: text, cost, doneOn } = record.value;
    const host = el('li', {});
    const showLine = () => {
      const edit = tracker.hasCost && button('Edit', showForm, { 'aria-label': `Edit ${name}, done ${fullDate(doneOn)}` });
      const buttons = [
        edit,
        undoable && button('Undo', () => undoDone(record), { 'aria-label': `Undo: ${name}` }),
      ].filter(Boolean);
      host.replaceChildren(el('span', {}, [`${lead}${fullDate(doneOn)}`, cost != null && formatAmount(cost)].filter(Boolean).join(', '),
        ...(text ? [el('span', { className: 'detail' }, text)] : [])),
      ...(buttons.length ? [el('div', { className: 'actions' }, ...buttons)] : []));
      return edit;
    };
    function showForm() {
      const form = detailsForm({
        tracker, name, saved: record.value, spend: Boolean(entry), categoryLabel,
        submitLabel: 'Save', submitName: `Save: ${name}`,
        cancel: () => showLine().focus(),
        save: async (fields) => {
          const saved = await act(() => changeLinked(record.id, (current, next, spent) =>
            planCorrection(current, tracker, fields, spent)), refresh);
          if (saved) list.querySelector(`[aria-label="${CSS.escape(`Edit ${name}, done ${fullDate(doneOn)}`)}"]`)?.focus();
        },
      });
      host.replaceChildren(form);
      form.querySelector('input').focus();
    }
    showLine();
    return host;
  }

  function item(records, { record, earlier }) {
    const byId = new Map(records.map((other) => [other.id, other]));
    const categories = categoryList(records);
    const facts = (done) => {
      const entry = byId.get(costId(done.id));
      const categoryLabel = tracker.hasCost && categoryName(categories, entry?.value.category ?? tracker.costCategory);
      return { record: done, entry, categoryLabel };
    };
    const latest = { ...facts(record), lead: `${word} `, undoable: canUndo(record, byId.get(record.value.nextId), localDate()) };
    const before = earlier.map((done) => ({ ...facts(done), lead: '' }));
    const chain = chainOf({ record, earlier });
    return {
      key: chain,
      signature: JSON.stringify([latest, ...before].map(({ record: { id, editedAt }, entry, categoryLabel, undoable }) =>
        [id, editedAt, entry?.editedAt, categoryLabel, undoable])),
      build() {
        const row = el('li', {}, el('span', { className: 'item-name' }, record.value.name),
          el('ul', { className: 'past' }, line(latest)));
        if (before.length) {
          const fold = el('details', { open: unfolded.has(chain) },
            el('summary', { 'aria-label': `Earlier: ${record.value.name}` }, 'Earlier'),
            el('ul', { className: 'past' }, ...before.map(line)));
          fold.ontoggle = () => (fold.open ? unfolded.add(chain) : unfolded.delete(chain));
          row.append(fold);
        }
        return row;
      },
    };
  }

  const element = el('section', {}, heading, list);
  return {
    element,
    show(records) {
      const items = lastDone(records, tracker).filter((done) => !only || chainOf(done) === only);
      element.hidden = !items.length;
      reconcile(list, items.map((done) => item(records, done)), heading);
    },
  };
}

// The sheets that open one item, one chain of done times or an empty form. `element` holds the page, to find a row after an Undo.
export function dueSheets(tracker, refresh, element) {
  let records = [];
  let shownSheet;

  function open(title, content, show) {
    const dialog = openSheet({ title, content: [content], actions: [button('Close', () => dialog.close())] });
    shownSheet = { dialog, show };
    dialog.addEventListener('close', () => { shownSheet = undefined; });
    show(records);
    return dialog;
  }

  return {
    openItem(id, options) {
      const list = el('ul', { className: 'due-items' });
      const row = dueRows(list, refresh, options);
      open(tracker.label, list, (next) => {
        const items = openItems(next, tracker, localDate()).filter(({ record }) => record.id === id);
        if (!items.length) return shownSheet.dialog.close();
        return reconcile(list, items.map((item) => row(next, item)), list);
      });
    },
    openDone(chain) {
      const done = doneSection(tracker, refresh, element, chain);
      open(tracker.label, done.element, (next) => {
        if (!lastDone(next, tracker).some((one) => chainOf(one) === chain)) return shownSheet.dialog.close();
        return done.show(next);
      });
    },
    add() {
      const form = dueForm(tracker, {
        save: async (fields, date) => {
          const saved = await addDue(tracker, crypto.randomUUID(), fields, date, refresh);
          if (saved) shownSheet?.dialog.close();
          return saved;
        },
      });
      open(`Add to ${tracker.label}`, form, () => {});
    },
    // Draws the open sheet from the readings the page now shows.
    show(next) {
      records = next;
      return shownSheet?.show(records);
    },
  };
}

// The next one first, then one line each for later and done ones. A line opens everything that can be done with it.
function duePageParts(tracker) {
  const word = tracker.phrase === 'expiry' ? 'Done' : 'Last done';
  return (refresh, element) => {
    let records = [];
    const { openItem, openDone, add, show } = dueSheets(tracker, refresh, element);

    const line = (key, name, detail, onOpen, side, sideClass) => el('li', {}, el('div', { className: 'what' },
      button(name, onOpen, { className: 'open-row', 'data-key': key }),
      ...(detail ? [el('span', { className: 'detail' }, detail)] : [])),
    ...(side ? [el('span', { className: sideClass }, side)] : []));

    function draw() {
      const today = localDate();
      const [next, ...later] = openItems(records, tracker, today);
      const done = lastDone(records, tracker);
      const lastOf = (name) => {
        const found = done.find(({ record }) => record.value.name === name);
        if (found) return `${word} ${fullDate(found.record.value.doneOn)}`;
        return tracker.yearly ? '' : 'Never done';
      };
      return {
        next: next ? [
          inlineReading(next.record.value.name, `${next.date < today ? 'since ' : ''}${nearLabel(next.date, today).replace(/^(Today|Tomorrow|Yesterday)$/, (name) => name.toLowerCase())}`),
          el('p', { className: 'muted' }, [lastOf(next.record.value.name), next.record.value.note].filter(Boolean).join('. ')),
          el('div', { className: 'actions' },
            ...(tracker.yearly ? [] : [Object.assign(doneButton(next, refresh), { className: 'main' })]),
            button('Edit', () => openItem(next.record.id), { 'aria-label': `Edit ${next.record.value.name}`, 'data-key': 'next' })),
        ] : [note('Nothing coming up. The + button adds one.')],
        later: later.length ? el('ul', { className: 'entry-rows' }, ...later.map(({ record, date }) =>
          line(record.id, record.value.name, lastOf(record.value.name), () => openItem(record.id), nearLabel(date, today), 'row-side'))) : null,
        done: done.length ? el('ul', { className: 'entry-rows' }, ...done.map((one) => {
          const { name, doneOn, cost, note: text } = one.record.value;
          return line(`done ${chainOf(one)}`, `${name}, ${fullDate(doneOn)}`, text, () => openDone(chainOf(one)), cost != null && formatAmount(cost), 'value');
        })) : null,
      };
    }

    // Gives the page's parts to `place`, then draws the open sheet.
    return (data, place) => {
      records = data.records;
      if (!data.on.length) return place({ next: [offNote(`${tracker.label} is off. `)] });
      setPageAdd(`Add to ${tracker.label}`, add);
      place(draw());
      return show(records);
    };
  };
}

const duePageView = (tracker) => (refresh) => {
  const element = el('div', {});
  const show = duePageParts(tracker)(refresh, element);
  return {
    element,
    show: (data) => show(data, ({ next, later, done }) => keepPlace(element, () => element.replaceChildren(
      ...next,
      ...(later ? [el('h2', {}, 'Later'), later] : []),
      ...(done ? [el('h2', {}, 'Done'), done] : [])))),
  };
};

const widePage = (tracker) => (refresh) => {
  const show = duePageParts(tracker)(refresh, document.getElementById('tracker-content'));
  return (data) => {
    let drawn;
    show(data, ({ next, later, done }) => {
      drawn = {
        main: [section('Next', ...next), ...(data.on.length ? [section('Later', later ?? note('Nothing after that.'))] : [])],
        side: data.on.length ? [section('History', done ?? note('Nothing done yet.'))] : [],
      };
    });
    return drawn;
  };
};

export function dueTrackerPages(tracker) {
  const load = async () => ({
    records: await entriesOfTrackers([tracker.id, CATEGORY.id, 'spending']),
    on: isOn(tracker, await getSettings()) ? [tracker] : [],
  });
  return { load, wide: widePage(tracker), pages: [{ path: '', label: tracker.label, view: duePageView(tracker) }] };
}

export function allDueSections(trackers, refresh) {
  const pageLink = (tracker, href) => el('a', { className: 'tracker-link', href }, tracker.label);
  const title = (tracker) => {
    if (tracker.id === 'bills') return pageLink(tracker, BILLS_HASH);
    return DUE_PAGE_IDS.includes(tracker.id) ? pageLink(tracker, `#/tracker/${tracker.id}`) : tracker.label;
  };
  return trackers.map((tracker) => dueSection(tracker, refresh, title(tracker)));
}
