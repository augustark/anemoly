import { localDate, dayLabel } from './trackers.js';
import { monthName } from './due.js';
import {
  JOURNAL, JOURNAL_LIMIT, EARLIEST_ENTRY, journalEntries, searchEntries, entriesByMonth, planJournalEntry, planRemoveEntry,
  entryText, eventsNear,
} from './journal.js';
import { EVENT } from './events.js';
import { el, button, field, say, reconcile, twoStep, isOn, guarded } from './ui.js';
import { changeTracker, entriesOfTrackers, getSettings } from './store.js';
import { saveChange } from './fastingpage.js';

const PAGE_SIZE = 100;
const SNIPPET_LENGTH = 30;

async function load() {
  const settings = await getSettings();
  return { on: isOn(JOURNAL, settings) ? [JOURNAL.id] : [], records: await entriesOfTrackers([JOURNAL.id]), events: await entriesOfTrackers([EVENT.id]) };
}

// Resolves to why nothing was written, if so.
async function change(plan) {
  let problem;
  await changeTracker(JOURNAL.id, (records) => {
    const planned = plan(records);
    problem = planned.error;
    return planned.writes ?? [];
  });
  return problem;
}

export const saveEntry = (entry, newId) => change((records) => planJournalEntry(records, entry, localDate(), newId));

const removeEntry = (id) => change((records) => planRemoveEntry(records, id));

const eventName = (events, id) => events.find((event) => event.id === id)?.value.name;

function entryForm(entry, events, actions, save) {
  const date = el('input', { type: 'date', min: EARLIEST_ENTRY, max: localDate(), value: entry.date });
  const text = entry.value.question
    ? el('textarea', { rows: 3, maxLength: JOURNAL_LIMIT, value: entryText(entry.value) })
    : el('input', { type: 'text', maxLength: JOURNAL_LIMIT, autocomplete: 'off', value: entryText(entry.value) });
  const eventChoice = el('select', {});
  const eventField = field('Event (optional)', eventChoice);
  const showEvents = (chosen = eventChoice.value) => {
    const near = eventsNear(events(), date.value);
    const name = !near.some(({ id }) => id === chosen) && eventName(events(), chosen);
    eventChoice.replaceChildren(el('option', { value: '' }, 'No event'),
      ...near.map(({ id, name: label, start }) => el('option', { value: id }, `${label}, ${dayLabel(start, localDate())}`)),
      ...(name ? [el('option', { value: chosen }, name)] : []));
    eventChoice.value = [...eventChoice.options].some(({ value }) => value === chosen) ? chosen : '';
    eventField.hidden = eventChoice.options.length < 2;
  };
  date.onchange = () => showEvents();
  showEvents(entry.value.event);
  const form = el('form', { className: 'due-form', noValidate: true },
    field('Date', date), field('Entry', text), eventField, el('div', { className: 'actions' }, ...actions));
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    saving = true;
    await save({ date: date.value, text: text.value, event: eventChoice.value }, { date, text, showEvents });
    saving = false;
  };
  return { form, showEvents };
}

function entryRow(entry, events, refresh) {
  const { id, date, value } = entry;
  const element = el('li', {});
  const label = dayLabel(date, localDate());
  const snippet = `${label}: ${entryText(value).slice(0, SNIPPET_LENGTH)}`;
  const about = eventName(events(), value.event);
  const showText = () => {
    const edit = button('Edit', showForm, { 'aria-label': `Edit ${snippet}` });
    element.replaceChildren(
      el('span', { className: 'item-name' }, label),
      ...(value.question ? [el('span', { className: 'detail' }, value.question)] : []),
      el('span', { className: 'answer' }, entryText(value)),
      ...(about ? [el('span', { className: 'detail' }, `Event: ${about}`)] : []),
      el('div', { className: 'actions' }, edit, twoStep({
        action: `remove entry ${id}`, trigger: 'Remove', confirm: 'Remove', className: 'remove',
        question: 'Remove this entry?', 'aria-label': `Remove ${snippet}`,
        run: () => saveChange(() => removeEntry(id), refresh),
      })));
    return edit;
  };
  function showForm() {
    const cancel = button('Cancel', () => {
      say('');
      showText().focus();
    }, { 'aria-label': `Cancel editing ${snippet}` });
    const submit = el('button', { type: 'submit', 'aria-label': `Save ${snippet}` }, 'Save');
    const { form } = entryForm(entry, events, [submit, cancel], async (next) => {
      if (!await saveChange(() => saveEntry({ id, ...next }), refresh)) return;
      // A changed entry has a new row by now; an unchanged one still shows this form.
      const stayed = element.isConnected;
      const edit = showText();
      if (stayed) edit.focus();
    });
    element.replaceChildren(form);
    form.querySelector('textarea, input[type="text"]').focus();
  }
  showText();
  return element;
}

function journalView(refresh) {
  let records = [];
  let events = [];
  let limit = PAGE_SIZE;
  const places = new Map();
  const rows = new Map();

  const search = el('input', { type: 'search', autocomplete: 'off' });
  const clear = button('Clear', () => {
    search.value = '';
    filter();
    search.focus();
  }, { 'aria-label': 'Clear search' });
  const status = el('p', { className: 'hint', role: 'status' });
  const list = el('ul', { className: 'due-items' });
  const older = button('Show older', () => {
    const before = list.querySelectorAll('li:not(.month-head)').length;
    limit += PAGE_SIZE;
    render();
    if (older.hidden) list.querySelectorAll('li:not(.month-head)')[before]?.querySelector('button').focus();
  });

  const { form: add, showEvents: showAddEvents } = entryForm({ date: localDate(), value: '' }, () => events,
    [el('button', { type: 'submit', 'aria-label': 'Add entry' }, 'Add')],
    async (next, { date, text, showEvents }) => {
      if (!await saveChange(() => saveEntry(next, crypto.randomUUID()), refresh)) return;
      if (text.value === next.text) text.value = '';
      date.value = localDate();
      showEvents('');
    });

  // A row is built once for each version of an entry, so a half-made edit survives being searched out of sight.
  const row = (entry) => {
    const signature = JSON.stringify([entry.date, entry.value, eventName(events, entry.value.event)]);
    const key = `${entry.id} ${signature}`;
    return {
      key: entry.id,
      signature,
      build: () => {
        if (!rows.has(key)) rows.set(key, entryRow(entry, () => events, refresh));
        return rows.get(key);
      },
    };
  };
  const heading = (month) => ({
    key: month,
    signature: month,
    build: () => el('li', { className: 'month-head' }, el('h2', {}, monthName(month))),
  });

  // ponytail: every keystroke sorts and folds every entry; cache the folded text if a journal outgrows a few thousand.
  function render() {
    const entries = journalEntries(records, places);
    const found = searchEntries(entries, search.value);
    const searching = Boolean(search.value.trim());
    clear.hidden = !search.value;
    if (!entries.length) status.textContent = 'No entries yet.';
    else if (!searching) status.textContent = '';
    else status.textContent = found.length ? `${found.length} ${found.length === 1 ? 'entry matches' : 'entries match'}.` : 'No entries match.';
    reconcile(list, entriesByMonth(found.slice(0, limit))
      .flatMap(([month, ofMonth]) => [heading(month), ...ofMonth.map(row)]), search);
    older.hidden = found.length <= limit;
  }

  function filter() {
    limit = PAGE_SIZE;
    render();
  }
  search.oninput = filter;

  return {
    element: el('div', {},
      el('div', { className: 'search-row' }, field('Search', search), clear),
      el('details', {}, el('summary', {}, 'Add an entry'), add),
      status, list, older),
    show(data) {
      ({ records, events } = data);
      add.querySelector('input[type="date"]').max = localDate();
      showAddEvents();
      render();
    },
  };
}

export const JOURNAL_PAGES = {
  load,
  pages: [{ path: '', label: 'Journal', view: (refresh) => guarded(journalView(refresh), 'Journal is off. ') }],
};
