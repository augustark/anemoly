import { localDate, dayLabel } from './trackers.js';
import {
  NOTE, NOTE_TEXT_LIMIT, notesOfKind, searchEverything, openTodos, doneTodos, dailyTodos, shortened,
  planAddNote, planEditNote, planSetKind, planRemoveNote, planTapDone, planTapMark,
} from './notes.js';
import { JOURNAL, entryText } from './journal.js';
import { byId, el, button, field, note, say, enqueue, reconcile, twoStep, isOn, isRepeatTap, replaceHash, saveThenRefresh } from './ui.js';
import { changeTracker, entriesOfTrackers, getSettings } from './store.js';

const SAVE_FAILED = "Couldn't save that. Try again.";
const LOAD_FAILED = "Couldn't open your notes. Close the app and open it again.";
const PAGE_SIZE = 100;
const SNIPPET_LENGTH = 30;
const KIND_LABELS = { inbox: 'Inbox', todo: 'To-do', note: 'Note' };

// Set while the Notes page is open, so that a capture shows up without rebuilding half-made edits.
let refreshNotes = async () => {};

// Resolves to why nothing was written, if so.
async function change(plan) {
  let problem;
  await changeTracker(NOTE.id, (records) => {
    const planned = plan(records);
    problem = planned.error;
    return planned.writes ?? [];
  });
  return problem;
}

async function act(plan, refresh) {
  let problem;
  const saved = await saveThenRefresh(async () => {
    problem = await change(plan);
  }, refresh, SAVE_FAILED, LOAD_FAILED);
  if (problem) say(problem);
  return Boolean(saved) && !problem;
}

const textArea = (value = '') => el('textarea', { rows: 4, maxLength: NOTE_TEXT_LIMIT, value });

function noteForm(entry, dated, actions, save) {
  const text = textArea(entry?.value.text);
  const due = dated && el('input', { type: 'date', min: '2000-01-01', max: '9999-12-31', value: entry?.value.due ?? '' });
  const form = el('form', { className: 'due-form', noValidate: true },
    field('Text', text), ...(due ? [field('Date (optional)', due)] : []), el('div', { className: 'actions' }, ...actions));
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    // A half-typed date reads as empty, and would be dropped without a word.
    if (due && due.validity.badInput) return say('Finish or clear the date.');
    saving = true;
    await save({ text: text.value, due: due ? due.value : undefined }, () => form.reset());
    saving = false;
  };
  return form;
}

// By action, not by entry: the next row's button can move under the same finger.
function tapDone(id, done, refresh) {
  if (!isRepeatTap('done todo')) act((records) => planTapDone(records, id, done, localDate()), refresh);
}

function clampedText(text) {
  const body = el('span', { className: 'answer clamp' }, text);
  const showAll = button('Show all', () => {
    body.classList.remove('clamp');
    showAll.remove();
  }, { hidden: true });
  // Sizes are only known once the row is on screen.
  new ResizeObserver(() => {
    if (body.classList.contains('clamp') && body.clientHeight) showAll.hidden = body.scrollHeight <= body.clientHeight;
  }).observe(body);
  return [body, showAll];
}

function noteRow(entry, refresh, what) {
  const { id, date, value } = entry;
  const element = el('li', {});
  const day = dayLabel(date, localDate());
  const snippet = value.text.slice(0, SNIPPET_LENGTH);
  const named = (text) => ({ 'aria-label': `${text}: ${snippet}` });
  const sort = (label, kind) => button(label, () => {
    // By action: the next row's button moves under the same finger.
    if (!isRepeatTap('sort note')) act((records) => planSetKind(records, id, kind), refresh);
  }, named(label));

  const todo = value.kind === 'todo';
  const marked = value.markedFor === localDate();

  const actionsWith = (edit) => {
    const remove = twoStep({
      action: `remove note ${id}`, trigger: 'Remove', confirm: 'Remove', className: 'remove', ...named('Remove'),
      question: 'Remove this?', run: () => act((records) => planRemoveNote(records, id), refresh),
    });
    if (value.doneOn) return [button('Undo', () => tapDone(id, false, refresh), named('Undo'))];
    if (todo) {
      const mark = button('Mark for today', () => {
        if (!isRepeatTap(`mark todo ${id}`)) act((records) => planTapMark(records, id, !marked, localDate()), refresh);
      }, { 'aria-pressed': String(marked), ...named('Mark for today') });
      return [button('Done', () => tapDone(id, true, refresh), named('Done')), mark, edit, sort('Make it a note', 'note'), remove];
    }
    const toTodo = sort('Make it a to-do', 'todo');
    return value.kind === 'inbox' ? [sort('Make it a note', 'note'), toTodo, edit, remove] : [edit, remove, toTodo];
  };

  const showText = () => {
    const edit = button('Edit', showForm, named('Edit'));
    const heading = what ? `${what}, ${day}` : !todo && day;
    element.replaceChildren(
      ...(heading ? [el('span', { className: 'detail' }, heading)] : []),
      ...clampedText(value.text),
      ...(value.due ? [el('span', { className: 'detail' }, dayLabel(value.due, localDate()))] : []),
      el('div', { className: 'actions' }, ...actionsWith(edit)));
    return edit;
  };

  function showForm() {
    const cancel = button('Cancel', () => {
      say('');
      showText().focus();
    }, named('Cancel editing'));
    const submit = el('button', { type: 'submit', ...named('Save') }, 'Save');
    const form = noteForm(entry, todo, [submit, cancel], async (fields) => {
      if (!await act((records) => planEditNote(records, id, fields), refresh)) return;
      // A changed entry has a new row by now; an unchanged one still shows this form.
      const stayed = element.isConnected;
      const edit = showText();
      if (stayed) edit.focus();
    });
    element.replaceChildren(form);
    form.querySelector('textarea').focus();
  }

  showText();
  return element;
}

const journalRow = ({ date, value }) => el('li', {},
  el('span', { className: 'detail' }, `Journal, ${dayLabel(date, localDate())}`),
  ...(value.question ? [el('span', { className: 'detail' }, value.question)] : []),
  ...clampedText(entryText(value)),
  el('div', { className: 'actions' }, el('a', { href: `#/tracker/${JOURNAL.id}` }, 'Open Journal')));

// A row is built once for each version of an entry, so a half-made edit survives being searched out of sight.
function rowItems(refresh) {
  const rows = new Map();
  return (entry, inSearch = false) => {
    const signature = JSON.stringify([localDate(), inSearch, entry.date, entry.value]);
    const key = `${entry.id} ${signature}`;
    return {
      key: entry.id,
      signature,
      build() {
        if (!rows.has(key)) {
          rows.set(key, entry.trackerId === JOURNAL.id
            ? journalRow(entry)
            : noteRow(entry, refresh, inSearch && KIND_LABELS[entry.value.kind]));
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

function inboxView(refresh, item, fallback) {
  const list = entryList((records) => notesOfKind(records, 'inbox'), 'Nothing in the Inbox.', item, fallback);
  return { element: el('div', {}, ...list.nodes), show: list.show };
}

function addFold(label, kind, refresh) {
  const add = noteForm(null, kind === 'todo', [el('button', { type: 'submit' }, 'Add')], async (fields, clear) => {
    const id = crypto.randomUUID();
    if (await act(() => planAddNote({ ...fields, kind }, localDate(), id), refresh)) clear();
  });
  return el('details', {}, el('summary', {}, label), add);
}

function keptView(refresh, item, fallback) {
  const list = entryList((records) => notesOfKind(records, 'note'), 'No notes yet.', item, fallback);
  return { element: el('div', {}, addFold('Add a note', 'note', refresh), ...list.nodes), show: list.show };
}

function todosView(refresh, item, fallback) {
  const open = entryList(openTodos, 'No open to-dos.', item, fallback);
  const done = el('ul', { className: 'due-items' });
  const doneFold = el('details', {}, el('summary', {}, 'Done'), done);
  return {
    element: el('div', {}, addFold('Add a to-do', 'todo', refresh), ...open.nodes, doneFold),
    show(records) {
      open.show(records);
      const entries = doneTodos(records);
      doneFold.hidden = !entries.length;
      reconcile(done, entries.map((entry) => item(entry)), fallback);
    },
  };
}

const VIEWS = { '#/notes': inboxView, '#/notes/todos': todosView, '#/notes/kept': keptView };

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
        signature: JSON.stringify([text, done]),
        build: () => el('li', {}, el('span', {}, text), button('Done', () => tapDone(id, !done, refresh),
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
    reconcile(list, items, byId('day-title'));
    element.hidden = !items.length;
  }
  return { element, show };
}

function notesPage(makeView) {
  let records = [];
  let journalOn = false;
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
  const item = rowItems(refresh);
  const resultItem = rowItems(refresh);
  const view = makeView(refresh, item, search);
  const inboxLink = byId('notes').querySelector('.page-links a');

  function render() {
    const searching = Boolean(search.value.trim());
    const found = searching ? searchEverything(records, search.value, journalOn) : [];
    clear.hidden = !search.value;
    view.element.hidden = searching;
    if (!searching) status.textContent = '';
    else status.textContent = found.length ? `${found.length} ${found.length === 1 ? 'entry matches' : 'entries match'}.` : 'No entries match.';
    reconcile(results, found.slice(0, limit).map((entry) => resultItem(entry, true)), search);
    older.hidden = found.length <= limit;
    view.show(records);
    const unsorted = notesOfKind(records, 'inbox').length;
    inboxLink.textContent = unsorted ? `Inbox (${unsorted})` : 'Inbox';
  }

  function filter() {
    limit = PAGE_SIZE;
    render();
  }
  search.oninput = filter;

  async function refresh() {
    journalOn = isOn(JOURNAL, await getSettings());
    records = await entriesOfTrackers([NOTE.id, JOURNAL.id]);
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
  for (const link of byId('notes').querySelectorAll('.page-links a')) {
    if (link.getAttribute('href') === location.hash) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
    link.onclick = (event) => {
      event.preventDefault();
      replaceHash(link.getAttribute('href'));
    };
  }
  const makeView = VIEWS[location.hash];
  return enqueue(async () => {
    const host = byId('notes-content');
    host.replaceChildren();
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
      say('Saved to Inbox.');
      if (!byId('notes').hidden) await refreshNotes();
    }, LOAD_FAILED);
    saving = false;
  };
}
