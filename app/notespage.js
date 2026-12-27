import { TRACKERS, localDate, dayLabel } from './trackers.js';
import {
  NOTEBOOK_NAME_LIMIT, looseThoughts, openTodos, doneTodos, dailyTodos, shortened, wishes, pickOne, TODO_SORTS, planAddNote, aboutText,
} from './notes.js';
import { byNotebook, joinedText, noteHash, notebookNames, planOrganize, planRenameNotebook, thoughtsIn } from './notebook.js';
import {
  SAVE_FAILED, act, change, choiceOf, clampedText, loadRowDetails, noteForm, noteRow, showNotebooks, tapDone, wishText,
} from './noterow.js';
import { NOTE_SOURCES, allNotes, notesFrom, sourcesIn } from './allnotes.js';
import { habitList } from './habits.js';
import { habitRecords } from './habitactions.js';
import { DECISION } from './decisions.js';
import { trackerHash } from './trackerpage.js';
import { JOURNAL, entryText } from './journal.js';
import { byId, el, button, field, note, say, enqueue, reconcile, isOn, nameForm } from './ui.js';
import { entriesOfTrackers, getSettings } from './store.js';

const LOAD_FAILED = "Couldn't open your notes. Close the app and open it again.";
const PAGE_SIZE = 100;
const KIND_LABELS = { inbox: 'Thought', todo: 'To-do', note: 'Note', wish: 'Wish' };
const ALL_NOTEBOOKS = 'all';
const NO_NOTEBOOK = 'none';
// Before a name, so that a notebook called "all" is not taken for every notebook.
const NAMED = 'named:';
const TODO_SORT_KEY = 'anemoly.todoSort';

// Set while the Notes page is open, so that a capture shows up without rebuilding half-made edits.
let refreshNotes = async () => {};

const journalRow = ({ date, value }) => el('li', {},
  el('span', { className: 'detail' }, `Journal, ${dayLabel(date, localDate())}`),
  ...(value.question ? [el('span', { className: 'detail' }, value.question)] : []),
  ...clampedText(entryText(value)),
  el('div', { className: 'actions' }, el('a', { href: `#/tracker/${JOURNAL.id}` }, 'Open Journal')));

const linkedRow = ({ source, date, value }) => el('li', {},
  el('span', { className: 'detail' }, `${value.question}, ${dayLabel(date, localDate())}`),
  ...clampedText(value.text),
  el('div', { className: 'actions' }, el('a', {
    href: source === DECISION.id ? '#/decisions' : trackerHash(source), 'aria-label': `Open: ${value.question}`,
  }, 'Open')));

// A row is built once for each version of an entry, so a half-made edit survives being searched out of sight.
function rowItems(refresh, extrasOf) {
  const rows = new Map();
  return (entry, inSearch = false) => {
    const signature = JSON.stringify([localDate(), inSearch, entry.date, entry.value, extrasOf(entry)]);
    const key = `${entry.id} ${signature}`;
    return {
      key: entry.id,
      signature,
      build() {
        if (!rows.has(key)) {
          if (entry.linked) rows.set(key, linkedRow(entry));
          else if (entry.trackerId === JOURNAL.id) rows.set(key, journalRow(entry));
          else rows.set(key, noteRow(entry, refresh, { what: inSearch && KIND_LABELS[entry.value.kind], ...extrasOf(entry) }));
        }
        return rows.get(key);
      },
    };
  };
}

function entryList(pick, emptyText, item, fallback) {
  const list = el('ul', { className: 'due-items' });
  const empty = note(emptyText);
  return {
    nodes: [empty, list],
    show(records) {
      const entries = pick(records);
      empty.hidden = entries.length > 0;
      reconcile(list, entries.map((entry) => item(entry)), fallback);
    },
  };
}

function thoughtsView(refresh, item, fallback) {
  const list = entryList(looseThoughts, 'No thoughts to sort.', item, fallback);
  const organizing = organizer(refresh);
  return {
    element: el('div', {}, organizing.element, ...list.nodes),
    show(records) {
      organizing.show(looseThoughts(records));
      list.show(records);
    },
  };
}

// Two steps: tap the thoughts in order, then edit what they make together.
function organizer(refresh) {
  let thoughts = [];
  let chosen = [];
  const choices = el('div', { className: 'options organizer' });
  const next = button('Next', () => showText());
  const pick = el('div', {}, el('p', { className: 'hint' }, 'Tap the thoughts in the order you want them.'), choices,
    el('div', { className: 'actions' }, next));
  const text = el('div', { hidden: true });
  const summary = el('summary', {}, 'Organize into a note');
  const element = el('details', {}, summary, pick, text);

  function showChoices() {
    choices.replaceChildren(...thoughts.map(({ id, value }) => {
      const place = chosen.indexOf(id) + 1;
      const toggle = button(`${place ? `${place}. ` : ''}${shortened(value.text)}`, () => {
        chosen = place ? chosen.filter((other) => other !== id) : [...chosen, id];
        showChoices();
        choices.querySelector(`[value="${CSS.escape(id)}"]`).focus({ preventScroll: true });
      }, { value: id, 'aria-pressed': String(place > 0) });
      return toggle;
    }));
    next.disabled = !chosen.length;
  }

  function showPick() {
    text.hidden = true;
    pick.hidden = false;
    showChoices();
  }

  function showText() {
    const ids = [...chosen];
    const joined = joinedText(ids.map((id) => thoughts.find((thought) => thought.id === id)));
    const back = button('Back', () => {
      showPick();
      next.focus();
    });
    const form = noteForm({ value: { text: joined } }, 'note', [el('button', { type: 'submit' }, 'Make the note'), back], async (fields) => {
      const id = crypto.randomUUID();
      if (!await act((records) => planOrganize(records, ids, fields, localDate(), id), refresh)) return;
      chosen = [];
      element.open = false;
      showPick();
      location.hash = noteHash(id);
    });
    text.replaceChildren(form);
    pick.hidden = true;
    text.hidden = false;
    form.querySelector('textarea').focus();
  }

  return {
    element,
    show(loose) {
      thoughts = loose;
      chosen = chosen.filter((id) => loose.some((thought) => thought.id === id));
      element.hidden = !loose.length && text.hidden;
      showChoices();
    },
  };
}

function addFold(label, kind, refresh) {
  const add = noteForm(null, kind, [el('button', { type: 'submit' }, 'Add')], async (fields, clear) => {
    const id = crypto.randomUUID();
    if (await act(() => planAddNote({ ...fields, kind }, localDate(), id), refresh)) clear();
  });
  return el('details', {}, el('summary', {}, label), add);
}

function keptView(refresh, item, fallback) {
  let records = [];
  let shown = ALL_NOTEBOOKS;
  const select = el('select', {});
  const selectField = el('div', { className: 'due-form' }, field('Notebook', select));
  const rename = el('div', {});
  const list = el('ul', { className: 'due-items' });
  const empty = note('No notes yet.');
  select.onchange = () => {
    shown = select.value;
    showRename();
    showList();
  };

  function showRename() {
    if ([ALL_NOTEBOOKS, NO_NOTEBOOK].includes(shown)) return rename.replaceChildren();
    const name = shown.slice(NAMED.length);
    const form = nameForm({ limit: NOTEBOOK_NAME_LIMIT, value: name, buttons: [el('button', { type: 'submit' }, 'Save')] }, async (typed) => {
      const before = shown;
      // Set first, because the refresh that follows the save looks for the new name.
      shown = NAMED + typed.trim();
      if (await act((all) => planRenameNotebook(all, name, typed), refresh)) return showRename();
      shown = before;
      show(records);
    });
    rename.replaceChildren(el('details', {}, el('summary', {}, 'Rename this notebook'), form));
  }

  function showList() {
    const groups = byNotebook(records).filter(({ name }) => shown === ALL_NOTEBOOKS || shown === (name ? NAMED + name : NO_NOTEBOOK));
    const hasNames = notebookNames(records).length > 0;
    reconcile(list, groups.flatMap(({ name, notes }) => {
      const title = name || 'No notebook';
      const heading = { key: `head ${name}`, signature: title, build: () => el('li', { className: 'month-head' }, el('h2', {}, title)) };
      return [...(hasNames && shown === ALL_NOTEBOOKS ? [heading] : []), ...notes.map((entry) => item(entry))];
    }), fallback);
    empty.hidden = groups.length > 0;
  }

  function show(all) {
    records = all;
    const groups = byNotebook(records);
    const offered = [[ALL_NOTEBOOKS, 'All notebooks'],
      ...groups.map(({ name, notes }) => [name ? NAMED + name : NO_NOTEBOOK, `${name || 'No notebook'} (${notes.length})`])];
    select.replaceChildren(...offered.map(([value, label]) => el('option', { value }, label)));
    if (!offered.some(([value]) => value === shown)) {
      shown = ALL_NOTEBOOKS;
      showRename();
    }
    select.value = shown;
    selectField.hidden = !notebookNames(records).length;
    showList();
  }

  return { element: el('div', {}, addFold('Add a note', 'note', refresh), selectField, rename, empty, list), show };
}

function todosView(refresh, item, fallback) {
  const saved = localStorage.getItem(TODO_SORT_KEY);
  let records = [];
  const sort = choiceOf(TODO_SORTS, Object.hasOwn(TODO_SORTS, saved) ? saved : 'priority');
  const open = entryList((all) => openTodos(all, sort.value), 'No open to-dos.', item, fallback);
  sort.onchange = () => {
    localStorage.setItem(TODO_SORT_KEY, sort.value);
    open.show(records);
  };
  const sortField = el('div', { className: 'due-form' }, field('Sort by', sort));
  const done = el('ul', { className: 'due-items' });
  const doneFold = el('details', {}, el('summary', {}, 'Done'), done);
  return {
    element: el('div', {}, addFold('Add a to-do', 'todo', refresh), sortField, ...open.nodes, doneFold),
    show(all) {
      records = all;
      open.show(records);
      sortField.hidden = openTodos(records).length < 2;
      const entries = doneTodos(records);
      doneFold.hidden = !entries.length;
      reconcile(done, entries.map((entry) => item(entry)), fallback);
    },
  };
}

function wishlistView(refresh, item, fallback) {
  const list = entryList(wishes, 'Nothing on your wishlist yet.', item, fallback);
  let offered = [];
  let pickedId;
  const picked = el('p', { role: 'status' });
  const pick = button('Pick one', () => {
    const wish = pickOne(offered, pickedId);
    pickedId = wish.id;
    picked.textContent = `${shortened(wish.value.text)} (${wishText(wish.value)})`;
  });
  const picker = el('div', { className: 'actions' }, pick, picked);
  return {
    element: el('div', {}, addFold('Add a wish', 'wish', refresh), picker, ...list.nodes),
    show(records) {
      offered = wishes(records);
      picker.hidden = !offered.length;
      // The words picked may have been changed or removed since.
      picked.textContent = '';
      list.show(records);
    },
  };
}

// Its entries are listed by the page itself, in the same list as a search.
function allView(refresh, item, fallback, onFilter) {
  const select = el('select', { onchange: onFilter });
  const empty = note('No notes yet.');
  return {
    element: el('div', {}, el('div', { className: 'due-form' }, field('From', select)), empty),
    source: () => select.value,
    show(records, entries) {
      const chosen = select.value;
      const offered = sourcesIn(entries);
      select.replaceChildren(el('option', { value: '' }, 'Everything'),
        ...offered.map(([source, label]) => el('option', { value: source }, label)));
      select.value = offered.some(([source]) => source === chosen) ? chosen : '';
      empty.hidden = entries.length > 0;
    },
  };
}

const THOUGHTS_HASH = '#/notes';
const VIEWS = { [THOUGHTS_HASH]: thoughtsView, '#/notes/todos': todosView, '#/notes/kept': keptView, '#/notes/wishlist': wishlistView, '#/notes/all': allView };

export function todosBlock() {
  const list = el('ul', { className: 'due-list' });
  const element = el('section', { className: 'due', hidden: true }, el('h2', {}, 'To-dos'), list);

  function show(records, refresh) {
    const { rows, earlier } = dailyTodos(records, localDate());
    const items = rows.map(({ id, value }) => {
      const text = shortened(value.text);
      const done = Boolean(value.doneOn);
      return {
        key: id,
        signature: JSON.stringify([text, done, value.priority]),
        build: () => el('li', {}, el('span', {}, text,
          ...(value.priority === 'high' ? [el('span', { className: 'detail' }, 'High priority')] : [])), button('Done', () => tapDone(id, !done, refresh),
          { 'aria-pressed': String(done), 'aria-label': `Done: ${text}` })),
      };
    });
    if (earlier) {
      items.push({
        key: 'earlier',
        signature: String(earlier),
        build: () => el('li', {}, el('a', { href: '#/notes/todos' }, `${earlier} to-dos with an earlier date`)),
      });
    }
    reconcile(list, items, byId('today-title'));
    element.hidden = !items.length;
  }
  return { element, show };
}

function notesPage(makeView) {
  let records = [];
  let everything = [];
  let habits = [];
  let limit = PAGE_SIZE;

  const search = el('input', { type: 'search', autocomplete: 'off' });
  const clear = button('Clear', () => {
    search.value = '';
    filter();
    search.focus();
  }, { 'aria-label': 'Clear search' });
  const status = el('p', { className: 'hint', role: 'status' });
  const results = el('ul', { className: 'due-items' });
  const older = button('Show older', () => {
    const before = results.children.length;
    limit += PAGE_SIZE;
    render();
    if (older.hidden) results.children[before]?.querySelector('button, a')?.focus();
  });
  const extrasOf = ({ id, value }) => ({ about: aboutText(value.about, habits), hasThoughts: thoughtsIn(records, id).length > 0 });
  const item = rowItems(refresh, extrasOf);
  const resultItem = rowItems(refresh, extrasOf);
  const view = makeView(refresh, item, search, filter);
  const thoughtsLink = byId('notes').querySelector(`.page-links [href="${THOUGHTS_HASH}"]`);

  function render() {
    const searching = Boolean(search.value.trim());
    // First, because a filter can lose its last entry.
    view.show(records, everything);
    const found = searching || view.source ? notesFrom(everything, view.source?.(), search.value) : [];
    clear.hidden = !search.value;
    view.element.hidden = searching && !view.source;
    if (!searching) status.textContent = '';
    else status.textContent = found.length ? `${found.length} ${found.length === 1 ? 'entry matches' : 'entries match'}.` : 'No entries match.';
    reconcile(results, found.slice(0, limit).map((entry) => resultItem(entry, true)), search);
    older.hidden = found.length <= limit;
    const unsorted = looseThoughts(records).length;
    thoughtsLink.textContent = unsorted ? `Thoughts (${unsorted})` : 'Thoughts';
  }

  function filter() {
    limit = PAGE_SIZE;
    render();
  }
  search.oninput = filter;

  async function refresh() {
    const settings = await getSettings();
    const ofHabits = await habitRecords();
    habits = habitList(ofHabits, settings);
    records = [...await entriesOfTrackers(NOTE_SOURCES), ...ofHabits];
    showNotebooks(records);
    everything = allNotes(records, {
      habits,
      today: localDate(),
      isShown: (source) => isOn(TRACKERS.find(({ id }) => id === source), settings),
    });
    render();
  }

  return {
    element: el('div', {},
      el('div', { className: 'search-row' }, field('Search', search), clear),
      status, view.element, results, older),
    refresh,
  };
}

export function showNotesPage() {
  const makeView = VIEWS[location.hash];
  return enqueue(async () => {
    const host = byId('notes-content');
    host.replaceChildren();
    await loadRowDetails();
    const page = notesPage(makeView);
    await page.refresh();
    host.replaceChildren(page.element);
    refreshNotes = page.refresh;
  }, LOAD_FAILED);
}

export function startCapture() {
  const dialog = byId('capture');
  const form = byId('capture-form');
  const text = byId('capture-text');
  const problem = byId('capture-problem');
  const open = byId('capture-open');
  let saving = false;

  open.onclick = () => {
    say('');
    problem.textContent = '';
    dialog.showModal();
    text.focus();
  };
  byId('capture-close').onclick = () => dialog.close();
  dialog.onclose = () => open.focus();

  // The message line sits behind the modal dialog, so problems are shown inside it.
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    saving = true;
    const sent = text.value;
    await enqueue(async () => {
      try {
        const error = await change(() => planAddNote({ text: sent }, localDate(), crypto.randomUUID()));
        problem.textContent = error ?? '';
        if (error) return;
      } catch (error) {
        console.error(error);
        problem.textContent = SAVE_FAILED;
        return;
      }
      if (text.value === sent) text.value = '';
      dialog.close();
      say('Saved to Thoughts.');
      if (!byId('notes').hidden) await refreshNotes();
    }, LOAD_FAILED);
    saving = false;
  };
}
