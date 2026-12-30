import { localDate, dayLabel } from './trackers.js';
import { shortMonthAndYear } from './due.js';
import {
  JOURNAL, JOURNAL_LIMIT, EARLIEST_ENTRY, journalEntries, searchEntries, entriesByMonth, planJournalEntry, planRemoveEntry,
  entryText, eventsNear,
} from './journal.js';
import { EVENT } from './events.js';
import {
  el, button, field, isOn, guarded, saveChange, saveWithUndo, setPageAdd, replaceHash, redrawPage,
} from './ui.js';
import { moreButton } from './habitparts.js';
import { section, entryRows, titleAction } from './trackerparts.js';
import { changeTracker, entriesOfTrackers, getSettings } from './store.js';

const PAGE_SIZE = 100;
const PAGE_HASH = '#/tracker/journal';
const OFF = 'Journal is off. ';

export const entryHash = (id) => `${PAGE_HASH}/entry/${encodeURIComponent(id)}`;
const offersEntry = () => setPageAdd('Write an entry', () => { location.hash = entryHash('new'); });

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

function journalView() {
  let records = [];
  let limit = PAGE_SIZE;
  const places = new Map();
  const search = el('input', { type: 'search', autocomplete: 'off', className: 'boxed' });
  const status = el('p', { className: 'hint', role: 'status' });
  const list = el('div', {});
  const older = button('Show older', () => {
    limit += PAGE_SIZE;
    render();
  });

  const row = ({ id, date, value }) => ({
    key: id,
    name: entryText(value),
    detail: [dayLabel(date, localDate()), value.question].filter(Boolean).join(', '),
    onward: true,
    onOpen: () => { location.hash = entryHash(id); },
  });

  // ponytail: every keystroke sorts and folds every entry; cache the folded text if a journal outgrows a few thousand.
  function render() {
    const entries = journalEntries(records, places);
    const found = searchEntries(entries, search.value);
    if (!entries.length) status.textContent = 'No entries yet. The + button writes one.';
    else if (!search.value.trim()) status.textContent = '';
    else status.textContent = found.length ? `${found.length} ${found.length === 1 ? 'entry matches' : 'entries match'}.` : 'No entries match.';
    list.replaceChildren(...entriesByMonth(found.slice(0, limit))
      .map(([month, ofMonth]) => section(shortMonthAndYear(month), entryRows(ofMonth.map(row)))));
    older.hidden = found.length <= limit;
  }

  search.oninput = () => {
    limit = PAGE_SIZE;
    render();
  };

  return {
    element: el('div', {}, field('Search', search), status, list, older),
    show(data) {
      offersEntry();
      ({ records } = data);
      render();
    },
  };
}

// Saves as it is changed. A new entry is kept once something is written.
function entryView(itemId, refresh) {
  let id = itemId === 'new' ? null : decodeURIComponent(itemId);
  let events = [];
  let filled = false;
  const question = el('p', { className: 'muted' });
  const text = el('textarea', { rows: 5, maxLength: JOURNAL_LIMIT, placeholder: 'What happened?', 'aria-label': 'Entry' });
  const date = el('input', { type: 'date', min: EARLIEST_ENTRY, max: localDate(), value: localDate() });
  const eventChoice = el('select', {});
  const eventField = field('Event (optional)', eventChoice);
  let more;
  const dateField = field('Date', date);
  dateField.classList.add('beside');
  eventField.classList.add('beside');
  const element = el('div', {}, question, text, el('div', { className: 'card' }, el('h2', {}, 'About'), dateField, eventField));

  function showEvents(chosen = eventChoice.value) {
    const near = eventsNear(events, date.value);
    const gone = !near.some((event) => event.id === chosen) && eventName(events, chosen);
    eventChoice.replaceChildren(el('option', { value: '' }, 'No event'),
      ...near.map((event) => el('option', { value: event.id }, `${event.name}, ${dayLabel(event.start, localDate())}`)),
      ...(gone ? [el('option', { value: chosen }, gone)] : []));
    eventChoice.value = [...eventChoice.options].some(({ value }) => value === chosen) ? chosen : '';
    eventField.hidden = eventChoice.options.length < 2;
  }

  async function persist() {
    if (!id && !text.value.trim()) return;
    const newId = id ?? crypto.randomUUID();
    const next = { ...(id && { id }), date: date.value, text: text.value, event: eventChoice.value };
    await saveChange(() => saveEntry(next, newId), async () => {
      // A refused entry leaves nothing under the new id.
      if (!id && (await entriesOfTrackers([JOURNAL.id])).some((record) => record.id === newId)) id = newId;
      await refresh();
    });
  }
  text.onchange = persist;
  eventChoice.onchange = persist;
  date.onchange = () => {
    showEvents();
    persist();
  };

  const groups = () => [[{
    name: 'Remove',
    isDanger: true,
    run: () => saveWithUndo('Removed.', () => removeEntry(id), () => entriesOfTrackers([JOURNAL.id]), redrawPage),
  }]];

  return {
    element,
    show(data) {
      offersEntry();
      ({ events } = data);
      const entry = data.records.find((record) => record.id === id && !record.deleted);
      if (!entry && id) return replaceHash(PAGE_HASH);
      document.getElementById('tracker-title').textContent = entry ? 'Journal entry' : 'Write an entry';
      date.max = localDate();
      question.hidden = !entry?.value.question;
      question.textContent = entry?.value.question ?? '';
      // Filled once, so text typed and not yet saved is left alone.
      if (entry && !filled) {
        text.value = entryText(entry.value);
        date.value = entry.date;
      }
      showEvents(filled ? eventChoice.value : entry?.value.event ?? '');
      filled = Boolean(entry);
      if (entry) more ??= titleAction(moreButton('this entry', groups)) ?? true;
      return undefined;
    },
  };
}

export const JOURNAL_PAGES = {
  load,
  pages: [
    { path: '', label: 'Journal', view: () => guarded(journalView(), OFF) },
    { path: 'entry', backPath: '', itemView: (itemId, refresh) => guarded(entryView(itemId, refresh), OFF) },
  ],
};
