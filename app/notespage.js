// The Notes pages: Thoughts, To-dos, Notebook, Wishlist, All, Search and Organize.
import { TRACKERS, localDate, dayLabel } from './trackers.js';
import {
  NOTEBOOK_NAME_LIMIT, WISH_ENDS, WISH_NOW, REOPENED, TODO_FILTERS, aboutText, askLater, doneTodos, endWish, isOpenWish,
  liveNotes, looseThoughts, notesOfKind, pickOne, planWrite, shortened, todoGroups, wishes, wishesToLookAt, wishKind,
} from './notes.js';
import { byNotebook, noteHash, noteIdIn, notebookNames, planOrganize, planRenameNotebook } from './notebook.js';
import {
  act, actWithUndo, dayInSentence, detailOf, countText, icon, iconButton, loadRowDetails, monthAndYear,
  moreButton, noteRow, openItem, openedLately, priceText, recentList, remember, showNotebooks, tick,
} from './noterow.js';
import { NOTE_SOURCES, SOURCE_LABELS, allNotes, notesFrom, sourcesIn } from './allnotes.js';
import { habitList } from './habits.js';
import { habitRecords } from './habitactions.js';
import { DECISION } from './decisions.js';
import { trackerHash } from './trackerpage.js';
import { JOURNAL, entryText } from './journal.js';
import { openMenu } from './menu.js';
import { openSheet } from './sheet.js';
import {
  byId, el, button, field, enqueue, isOn, isRepeatTap, keepPlace, replaceHash, setPageAdd, wideWindow,
} from './ui.js';
import { entriesOfTrackers, getSettings } from './store.js';

const LOAD_FAILED = "Couldn't open your notes. Close the app and open it again.";
const PAGE_SIZE = 100;
const SEARCHES_KEY = 'anemoly.noteSearches';
const DRAG_STARTS_PX = 6;
const SLIDE_STARTS_PX = 8;

const HASHES = {
  thoughts: '#/notes', todos: '#/notes/todos', kept: '#/notes/kept', wishlist: '#/notes/wishlist', all: '#/notes/all',
  search: '#/notes/search', organize: '#/notes/organize',
};
export const NOTES_HASHES = Object.values(HASHES);

const SWITCHED = [
  { hash: HASHES.thoughts, name: 'Thoughts', symbol: 'thought', count: (records) => looseThoughts(records).length },
  { hash: HASHES.todos, name: 'To-dos', symbol: 'todo', count: (records) => todoGroups(records, localDate()).open },
  { hash: HASHES.kept, name: 'Notebook', symbol: 'note', count: (records) => notesOfKind(records, 'note').length },
  { hash: HASHES.wishlist, name: 'Wishlist', symbol: 'wish', count: (records) => wishes(records).filter(isOpenWish).length },
  { hash: HASHES.all, name: 'All', symbol: 'all' },
];
const ADDS = {
  [HASHES.todos]: ['Add a to-do', 'todo'],
  [HASHES.kept]: ['Write a note', 'note'],
  [HASHES.wishlist]: ['Add a wish', 'wish'],
};

const heading = (title, side) => el('div', { className: 'headed' }, el('h2', {}, title),
  ...(side === undefined ? [] : [el('span', { className: 'count' }, String(side))]));
const muted = (text) => el('p', { className: 'small-muted' }, text);
const rowList = (rows) => el('ul', { className: 'item-list' }, ...rows);
const nothing = (text) => el('p', { className: 'empty' }, text);

const byDay = (entries, rowOf) => [...Map.groupBy(entries, ({ date }) => date)]
  .flatMap(([date, ofDay]) => [el('h2', {}, dayLabel(date, localDate())), rowList(ofDay.map(rowOf))]);

export function switchOf(label, names, chosen, choose) {
  const node = el('div', { className: 'switch', role: 'group', 'aria-label': label });
  node.append(...Object.entries(names).map(([value, name]) => {
    const option = button(name, () => {
      for (const other of node.children) other.setAttribute('aria-pressed', String(other === option));
      choose(value);
    }, { 'aria-pressed': String(value === chosen) });
    return option;
  }));
  return node;
}

export function filterSheet(body, clear) {
  const dialog = openSheet({ title: 'Filter', content: body, actions: [button('Done', () => dialog.close(), { className: 'main' })] });
  const title = dialog.querySelector('h2');
  const head = el('div', { className: 'sheet-head' });
  title.replaceWith(head);
  head.append(title, button('Clear', () => {
    clear();
    dialog.close();
  }));
}

export const filterButton = (isFiltered, onclick) => iconButton('filter', 'Filter', onclick,
  { className: `icon-button${isFiltered ? ' active' : ''}`, 'aria-haspopup': 'dialog' });

const filteredLine = (text, clear) => el('div', { className: 'filtered' },
  el('span', { className: 'small-muted', role: 'status' }, text), button('Clear', clear));

// The redraw of whichever page is open, for actions taken on its rows.
let redrawPage = () => {};
const redraw = () => redrawPage();

const chosen = { notebook: null, wishes: 'all' };
let query = '';

function thoughtsView() {
  return ({ records }) => {
    const thoughts = looseThoughts(records);
    return [
      ...(thoughts.length ? byDay(thoughts, (entry) => noteRow(entry, redraw)) : [nothing('No thoughts to sort.')]),
      ...(thoughts.length ? [el('div', { className: 'actions last-actions' }, el('a', { className: 'button', href: HASHES.organize }, 'Organize into a note'))] : []),
    ];
  };
}

function todosView(setActions) {
  let filter = {};
  const set = (update) => {
    filter = { ...filter, ...update };
    redraw();
  };
  const openFilter = () => filterSheet(Object.entries({ priority: 'Priority', due: 'Date' }).map(([key, title]) =>
    el('section', { className: 'card form-group' }, el('h3', {}, title),
      switchOf(title, { '': 'Any', ...TODO_FILTERS[key] }, filter[key] ?? '', (value) => set({ [key]: value || undefined })))),
  () => set({ priority: undefined, due: undefined }));
  return ({ records }) => {
    const isFiltered = Boolean(filter.priority || filter.due);
    setActions(filterButton(isFiltered, openFilter));
    const { groups, matching, open } = todoGroups(records, localDate(), filter);
    const done = doneTodos(records);
    const summary = [filter.priority && `${TODO_FILTERS.priority[filter.priority]} priority`, filter.due && TODO_FILTERS.due[filter.due]].filter(Boolean).join(', ');
    return [
      ...(isFiltered ? [filteredLine(`${summary}: ${matching} of ${open}`, () => set({ priority: undefined, due: undefined }))] : []),
      ...groups.flatMap(([title, entries]) => [heading(title, entries.length), rowList(entries.map((entry) => noteRow(entry, redraw)))]),
      ...(matching ? [] : [nothing(isFiltered ? 'No to-dos match.' : 'Nothing to do.')]),
      ...(done.length ? [fold('Done', done.map((entry) => el('li', { className: 'item' },
        tick(entry, redraw), openItem(noteHash(entry.id), entry.value.text), el('span', { className: 'small-muted' }, dayLabel(entry.value.doneOn, localDate())),
        moreButton(entry, redraw))))] : []),
    ];
  };
}

function fold(title, rows) {
  const summary = el('summary', {}, el('span', {}, title), icon('down'));
  return el('details', { className: 'fold', 'data-fold': title }, summary, rowList(rows));
}

const notebookLabel = (name) => name || 'No notebook';

function notebookView() {
  const rename = (name) => {
    const input = el('input', { type: 'text', maxLength: NOTEBOOK_NAME_LIMIT, autocomplete: 'off', value: name });
    const save = async () => {
      chosen.notebook = input.value.trim();
      if (await act((all) => planRenameNotebook(all, name, input.value), redraw)) return dialog.close();
      chosen.notebook = name;
    };
    const form = el('form', { noValidate: true }, field('Name', input));
    form.onsubmit = (event) => {
      event.preventDefault();
      save();
    };
    const dialog = openSheet({
      title: 'Rename this notebook', content: [form],
      actions: [button('Save', save, { className: 'main' }), button('Cancel', () => dialog.close())],
    });
    input.focus();
  };

  return ({ records }) => {
    const groups = byNotebook(records);
    if (!groups.length) return [nothing('No notes yet. Tap + to write one.')];
    if (chosen.notebook !== null && !groups.some(({ name }) => name === chosen.notebook)) chosen.notebook = null;
    const rowOf = (entry) => noteRow(entry, redraw,
      { detail: [dayLabel(entry.date, localDate()), countText(entry.id)].filter(Boolean).join(', ') });
    const chip = (name, value) => button(name, () => {
      chosen.notebook = value;
      redraw();
    }, { 'aria-pressed': String(chosen.notebook === value) });
    const shown = groups.filter(({ name }) => chosen.notebook === null || name === chosen.notebook);
    return [
      ...(notebookNames(records).length && !wideWindow.matches
        ? [el('div', { className: 'chips', role: 'group', 'aria-label': 'Notebook' }, chip('All', null), ...groups.map(({ name }) => chip(notebookLabel(name), name)))]
        : []),
      ...shown.flatMap(({ name, notes }) => [
        ...(chosen.notebook === null && notebookNames(records).length ? [heading(notebookLabel(name), notes.length)] : []),
        rowList(notes.map(rowOf))]),
      ...(chosen.notebook ? [el('div', { className: 'actions' }, button('Rename this notebook', () => rename(chosen.notebook)))] : []),
    ];
  };
}

const WISH_VIEWS = { all: 'All', do: 'To do', have: 'To have', dream: 'Dreams' };

function wishlistView() {
  let pickedId;
  const wishRow = (entry) => noteRow(entry, redraw, { value: priceText(entry.value) });
  const change = (message, id, changes) => () => {
    if (!isRepeatTap('answer wish')) actWithUndo(message, (records) => planWrite(records, id, changes, localDate()), redraw);
  };

  function lookAgainCard({ id, date, value }) {
    const later = askLater(value, localDate());
    return el('section', { className: 'card look-again' },
      muted('Is it time?'),
      el('a', { className: 'again-name', href: noteHash(id) }, value.text),
      muted([`You wrote this in ${monthAndYear(date)}.`, value.waitsFor && `It waits for ${value.waitsFor}.`].filter(Boolean).join(' ')),
      el('div', { className: 'again-actions' },
        button('Yes, now', change('Moved to Now.', id, WISH_NOW), { className: 'main' }),
        button('Not yet', change(`You see it again ${dayInSentence(later.lookAgain)}.`, id, later)),
        button('Let it go', change('Let go.', id, endWish('let-go', localDate())))));
  }

  function picker(now) {
    const picked = el('p', { className: 'picked', role: 'status' });
    const pick = button('Pick one for me', () => {
      const wish = pickOne(now, pickedId);
      pickedId = wish.id;
      picked.replaceChildren(el('a', { href: noteHash(wish.id) }, wish.value.text), el('span', { className: 'small-muted' }, detailOf(wish, { withKind: false })));
      pick.textContent = 'Pick another';
    });
    return el('div', {}, picked, el('div', { className: 'actions' }, pick));
  }

  return ({ records }) => {
    const today = localDate();
    const all = wishes(records);
    const [again] = wishesToLookAt(records, today);
    const open = all.filter(isOpenWish).filter((wish) => wish.id !== again?.id
      && (chosen.wishes === 'all' || wishKind(wish.value) === chosen.wishes));
    const now = open.filter(({ value }) => !value.notYet);
    const later = open.filter(({ value }) => value.notYet).sort((a, b) => a.value.lookAgain.localeCompare(b.value.lookAgain));
    const groupOf = (title, entries) => (entries.length ? [heading(title, entries.length), rowList(entries.map(wishRow))] : []);
    const ended = (key) => {
      const entries = all.filter(({ value }) => value.endedAs === key).sort((a, b) => b.value.endedOn.localeCompare(a.value.endedOn));
      return entries.length ? [fold(WISH_ENDS[key], entries.map((entry) => el('li', { className: 'item' },
        openItem(noteHash(entry.id), entry.value.text, dayLabel(entry.value.endedOn, today)),
        button('Undo', change('Back on your wishlist.', entry.id, REOPENED), { 'aria-label': `Undo: ${shortened(entry.value.text)}` }))))] : [];
    };
    if (!all.length) return [nothing('Nothing on your wishlist yet.')];
    return [
      ...(again ? [lookAgainCard(again)] : []),
      switchOf('Show', WISH_VIEWS, chosen.wishes, (value) => {
        chosen.wishes = value;
        redraw();
      }),
      ...groupOf('Now', now),
      ...(chosen.wishes === 'all' && now.length > 1 ? [picker(now)] : []),
      ...groupOf('Not yet', later),
      ...(open.length ? [] : [nothing('Nothing here yet.')]),
      ...ended('came-true'), ...ended('let-go'),
    ];
  };
}

function anyRow(entry, habits) {
  if (!entry.linked && entry.trackerId !== JOURNAL.id) {
    return noteRow(entry, redraw, { detail: detailOf(entry, { withKind: true, about: aboutText(entry.value.about, habits) }) });
  }
  const isJournal = entry.trackerId === JOURNAL.id;
  let href = isJournal ? `#/tracker/${JOURNAL.id}` : trackerHash(entry.source);
  if (entry.source === DECISION.id) href = '#/decisions';
  const text = isJournal ? entryText(entry.value) : entry.value.text;
  const detail = isJournal ? [JOURNAL.label, entry.value.question].filter(Boolean).join(', ') : entry.value.question;
  const open = openItem(href, text, detail);
  open.append(icon('right'));
  return el('li', { className: 'item onward-row' }, open);
}

// Everything written anywhere, or what of it matches a search, a page at a time.
function foundList() {
  let limit = PAGE_SIZE;
  return (entries, habits) => {
    const older = button('Show older', () => {
      limit += PAGE_SIZE;
      redraw();
    });
    return [...byDay(entries.slice(0, limit), (entry) => anyRow(entry, habits)), ...(entries.length > limit ? [older] : [])];
  };
}

function sourceFilter() {
  let source = '';
  const open = (entries) => {
    const select = el('select', { 'aria-label': 'From' }, el('option', { value: '' }, 'Everything'),
      ...sourcesIn(entries).map(([value, label]) => el('option', { value, defaultSelected: value === source }, label)));
    select.onchange = () => {
      source = select.value;
      redraw();
    };
    filterSheet([el('section', { className: 'card form-group' }, el('h3', {}, 'Where it was written'),
      el('label', { className: 'form-row' }, el('span', {}, 'From'), select))], () => {
      source = '';
      redraw();
    });
  };
  return {
    get source() {
      return source;
    },
    button: (entries) => filterButton(Boolean(source), () => open(entries)),
    line: () => (source ? [filteredLine(`Only ${SOURCE_LABELS.get(source)}`, () => {
      source = '';
      redraw();
    })] : []),
  };
}

function allView(setActions) {
  const filter = sourceFilter();
  const list = foundList();
  return ({ everything, habits }) => {
    setActions(filter.button(everything));
    const entries = notesFrom(everything, filter.source, '');
    return [...filter.line(), ...(entries.length ? list(entries, habits) : [nothing('No notes yet.')])];
  };
}

function searchView(setActions) {
  const filter = sourceFilter();
  const list = foundList();
  let data;
  const found = el('div', {});
  const input = el('input', { type: 'search', autocomplete: 'off', placeholder: 'Search notes', 'aria-label': 'Search notes', value: query });
  const bar = el('label', { className: 'search-bar' }, icon('search'), input);
  const keep = () => {
    if (input.value.trim()) remember(SEARCHES_KEY, input.value.trim());
  };

  function recents() {
    const searches = recentList(SEARCHES_KEY);
    const notes = liveNotes(data.records);
    const opened = openedLately().flatMap((id) => notes.find((entry) => entry.id === id) ?? []);
    return [
      ...(searches.length ? [el('div', { className: 'headed' }, el('h2', {}, 'Recent searches'), button('Clear', () => {
        localStorage.removeItem(SEARCHES_KEY);
        show();
      })), rowList(searches.map((words) => {
        const again = button(words, () => {
          input.value = query = words;
          show();
        }, { className: 'open-item recent' });
        again.prepend(icon('history'));
        return el('li', { className: 'item' }, again);
      }))] : []),
      ...(opened.length ? [el('h2', {}, 'Opened lately'), rowList(opened.map((entry) =>
        noteRow(entry, redraw, { detail: detailOf(entry, { withKind: true }) })))] : []),
    ];
  }

  function show() {
    const searching = Boolean(query.trim());
    const entries = searching || filter.source ? notesFrom(data.everything, filter.source, query) : null;
    let status = '';
    if (searching) status = entries.length ? `${entries.length} ${entries.length === 1 ? 'entry matches' : 'entries match'}.` : 'No entries match.';
    found.replaceChildren(...filter.line(),
      ...(searching ? [el('p', { className: 'small-muted', role: 'status' }, status)] : []),
      ...(entries ? list(entries, data.habits) : recents()));
  }

  input.oninput = () => {
    query = input.value;
    show();
  };
  input.onchange = keep;
  found.addEventListener('click', (event) => {
    if (event.target.closest('a')) keep();
  });
  return (loaded) => {
    data = loaded;
    setActions(bar, filter.button(data.everything));
    show();
    return [found];
  };
}

function organizeView() {
  let inNote = [];
  let records = [];
  const zones = {};
  const make = button('Make the note', async () => {
    const ids = [...zones.note.children].map((card) => card.dataset.card);
    if (!ids.length || isRepeatTap('organize')) return;
    const id = crypto.randomUUID();
    const thoughts = looseThoughts(records);
    const text = ids.map((thought) => thoughts.find((entry) => entry.id === thought)?.value.text).filter(Boolean).join('\n\n');
    if (await act((current) => planOrganize(current, ids, { text }, localDate(), id), async () => {})) replaceHash(noteHash(id));
  }, { className: 'main' });

  const remembered = () => {
    inNote = [...zones.note.children].map((card) => card.dataset.card);
    make.disabled = !inNote.length;
  };
  const moveToOther = (card) => {
    zones[card.parentElement === zones.note ? 'rest' : 'note'].append(card);
    remembered();
  };

  function card({ id, value }) {
    const handle = button('', null, { className: 'icon-button handle', 'aria-label': `Move: ${shortened(value.text)}` });
    handle.append(icon('handle'));
    const node = el('li', { className: 'drag-card', 'data-card': id }, el('span', { className: 'clamp' }, value.text), handle);
    handle.addEventListener('keydown', (event) => {
      const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const other = step < 0 ? node.previousElementSibling : node.nextElementSibling;
      if (other) other[step < 0 ? 'before' : 'after'](node);
      else if ((step < 0) === (node.parentElement === zones.rest)) zones[step < 0 ? 'note' : 'rest'][step < 0 ? 'append' : 'prepend'](node);
      handle.focus();
      remembered();
    });
    let moved = false;
    handle.onclick = () => {
      if (!moved) moveToOther(node);
      handle.focus();
    };
    // ponytail: the page doesn't scroll by itself while dragging near its edge. Add that if the list grows past one screen.
    node.addEventListener('pointerdown', (event) => {
      const onHandle = event.target.closest('.handle');
      // By the handle on a phone, so that the page can still be scrolled.
      if (event.button || (event.pointerType !== 'mouse' && !onHandle)) return;
      let from = event.clientY;
      let fromX = event.clientX;
      moved = false;
      const isBeside = wideWindow.matches;
      const move = ({ pointerId, clientX, clientY }) => {
        const far = isBeside ? Math.hypot(clientX - fromX, clientY - from) : Math.abs(clientY - from);
        if (pointerId !== event.pointerId || (!moved && far < DRAG_STARTS_PX)) return;
        moved = true;
        node.classList.add('dragging');
        const isOverNote = isBeside ? clientX > zones.rest.getBoundingClientRect().right
          : clientY < zones.rest.previousElementSibling.getBoundingClientRect().bottom;
        const zone = isOverNote ? zones.note : zones.rest;
        const next = [...zone.children].find((other) => {
          const { top, height } = other.getBoundingClientRect();
          return other !== node && clientY < top + height / 2;
        }) ?? null;
        if (node.parentElement !== zone || node.nextElementSibling !== next) {
          node.style.transform = '';
          const before = node.getBoundingClientRect();
          zone.insertBefore(node, next);
          const after = node.getBoundingClientRect();
          from += after.top - before.top;
          fromX += after.left - before.left;
          remembered();
        }
        node.style.transform = `translate(${isBeside ? clientX - fromX : 0}px, ${clientY - from}px)`;
      };
      const end = ({ pointerId, type, target }) => {
        if (pointerId !== event.pointerId) return;
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', end);
        removeEventListener('pointercancel', end);
        node.classList.remove('dragging');
        node.style.transform = '';
        // A tap on the words moves it too; the handle has its own click.
        if (!moved && type === 'pointerup' && !onHandle && node.contains(target)) moveToOther(node);
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', end);
      addEventListener('pointercancel', end);
    });
    // A tap on a touch screen moves it without dragging.
    node.addEventListener('click', (event) => {
      if (event.pointerType !== 'mouse' && !event.target.closest('.handle')) moveToOther(node);
    });
    return node;
  }

  return (data) => {
    records = data.records;
    const thoughts = looseThoughts(records);
    const taken = inNote.flatMap((id) => thoughts.find((entry) => entry.id === id) ?? []);
    zones.note = el('ol', { className: 'zone', 'data-zone': 'note', 'data-empty': 'Drag thoughts here', 'aria-label': 'The note' }, ...taken.map(card));
    zones.rest = el('ol', { className: 'zone', 'data-zone': 'rest', 'data-empty': thoughts.length ? 'All of them are in the note' : 'No thoughts to sort.', 'aria-label': 'Thoughts' },
      ...thoughts.filter((entry) => !taken.includes(entry)).map(card));
    make.disabled = !taken.length;
    if (wideWindow.matches) {
      return {
        list: [el('h2', {}, 'Thoughts'), zones.rest],
        sheet: [el('h2', {}, 'The note'),
          muted('Drag thoughts into the note and put them in order. Clicking one also moves it, and the up and down arrow keys order it.'),
          zones.note, el('div', { className: 'actions' }, make, el('a', { className: 'button', href: HASHES.thoughts }, 'Cancel'))],
      };
    }
    return [
      muted('Drag thoughts into the note and put them in order. Tapping one also moves it.'),
      el('h2', {}, 'The note'), zones.note, el('h2', {}, 'Thoughts'), zones.rest,
      el('div', { className: 'actions' }, make),
    ];
  };
}

const VIEWS = {
  [HASHES.thoughts]: thoughtsView,
  [HASHES.todos]: todosView,
  [HASHES.kept]: notebookView,
  [HASHES.wishlist]: wishlistView,
  [HASHES.all]: allView,
  [HASHES.search]: searchView,
  [HASHES.organize]: organizeView,
};
const PLAIN_TITLES = { [HASHES.search]: 'Search notes', [HASHES.organize]: 'Organize' };

// Tap the title and then a name, or press, slide to a name and let go.
function titleSwitch(current, records) {
  const view = SWITCHED.find(({ hash }) => hash === current);
  const opener = button(view.name, null, { className: 'title-switch', 'aria-haspopup': 'menu', 'data-page': current });
  opener.append(icon('down'));
  const open = () => openMenu(opener, {
    label: 'Notes pages',
    isChoice: true,
    groups: [SWITCHED.map(({ hash, name, symbol, count }) => ({
      name, symbol, count: count?.(records), isChosen: hash === current, run: () => hash !== current && replaceHash(hash),
    }))],
  });
  opener.addEventListener('pointerdown', (event) => {
    if (event.button) return;
    event.preventDefault();
    opener.releasePointerCapture?.(event.pointerId);
    open();
    let slid = false;
    const move = ({ clientX, clientY }) => {
      slid ||= Math.hypot(clientX - event.clientX, clientY - event.clientY) > SLIDE_STARTS_PX;
    };
    const end = ({ clientX, clientY, type }) => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      if (slid && type === 'pointerup') document.elementFromPoint(clientX, clientY)?.closest('.menu button')?.click();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  });
  // detail is 0 for the keyboard and screen readers, which no pointer press precedes.
  opener.onclick = (event) => {
    if (!event.detail) open();
  };
  return opener;
}

async function load() {
  const settings = await getSettings();
  const ofHabits = await habitRecords();
  const habits = habitList(ofHabits, settings);
  const records = [...await entriesOfTrackers(NOTE_SOURCES), ...ofHabits];
  showNotebooks(records);
  const everything = allNotes(records, {
    habits,
    today: localDate(),
    isShown: (source) => isOn(TRACKERS.find(({ id }) => id === source), settings),
  });
  return { records, habits, everything };
}

// ---------------------------------------------------------------- On a wide window

const LIST_OF_KIND = { inbox: HASHES.thoughts, todo: HASHES.todos, note: HASHES.kept, wish: HASHES.wishlist };
const WIDE_ADDS = { ...ADDS, [HASHES.thoughts]: ['Add a thought', 'inbox'], [HASHES.kept]: ['Add a note', 'note'] };
// The list beside the open note. It keeps its filters while notes are opened from it.
const wideList = { hash: '', panes: null, draw: null };

function pageLinks(records) {
  const current = wideList.hash === HASHES.organize ? HASHES.thoughts : wideList.hash;
  const names = notebookNames(records);
  return SWITCHED.flatMap(({ hash, name, symbol }) => {
    const isKept = hash === HASHES.kept;
    const link = el('a', { href: hash, onclick: () => { if (isKept) chosen.notebook = null; } }, icon(symbol), name);
    if (hash === current && !(isKept && chosen.notebook !== null)) link.setAttribute('aria-current', 'page');
    const notebooks = isKept && names.length ? byNotebook(records).map(({ name: notebook }) => {
      const own = el('a', { href: HASHES.kept, className: 'notebook', onclick: () => {
        chosen.notebook = notebook;
        // From the notebook page itself the address stays the same, so nothing else draws it again.
        if (location.hash === HASHES.kept) redraw();
      } }, notebookLabel(notebook));
      if (hash === current && chosen.notebook === notebook) own.setAttribute('aria-current', 'page');
      return own;
    }) : [];
    if (isKept) link.addEventListener('click', () => { if (location.hash === HASHES.kept) redraw(); });
    return [link, ...notebooks];
  });
}

function newNotePanes() {
  const panes = el('div', { className: 'panes note-panes' },
    el('nav', { className: 'pane-list', 'aria-label': 'Notes pages' }), el('div', { className: 'note-list' }), el('div', { className: 'pane-sheet' }));
  byId('notes-content').replaceChildren(panes);
  return panes;
}

// Shows a list, unless it is there already, and resolves to the pane an item opens in.
async function showWideList(hash) {
  redrawPage = () => window.dispatchEvent(new Event('redraw'));
  const main = byId('notes');
  main.dataset.view = 'list';
  main.classList.remove('writing');
  byId('notes-title').textContent = 'Notes';
  const isSame = wideList.hash === hash && wideList.panes?.isConnected;
  if (!isSame) {
    const own = [];
    const render = VIEWS[hash]((...nodes) => own.splice(0, own.length, ...nodes));
    const panes = wideList.panes?.isConnected ? wideList.panes : newNotePanes();
    const [pages, list, sheet] = panes.children;
    const find = button('Search everything you wrote', () => {
      query = '';
      location.hash = HASHES.search;
    }, { className: 'search-bar' });
    find.prepend(icon('search'));
    const draw = async () => {
      const data = await load();
      const openId = noteIdIn(location.hash);
      if (openId && !liveNotes(data.records).some(({ id }) => id === openId)) return replaceHash(hash);
      const drawn = render(data);
      const isSearch = hash === HASHES.search;
      const actions = byId('notes-actions');
      const wanted = isSearch ? own[0] : find;
      if (actions.firstElementChild !== wanted) actions.replaceChildren(wanted);
      const filters = isSearch ? own.slice(1) : own;
      keepPlace(panes, () => {
        pages.replaceChildren(...pageLinks(data.records));
        list.replaceChildren(...(filters.length ? [el('div', { className: 'list-tools' }, ...filters)] : []), ...(drawn.list ?? drawn));
        if (drawn.sheet) sheet.replaceChildren(...drawn.sheet);
      });
      for (const link of list.querySelectorAll('.open-item')) {
        if (link.getAttribute('href') === location.hash) link.setAttribute('aria-current', 'page');
      }
    };
    Object.assign(wideList, { hash, panes, draw });
  }
  const add = WIDE_ADDS[hash];
  if (add) setPageAdd(add[0], () => { location.hash = `#/notes/new/${add[1]}`; });
  await wideList.draw();
  return wideList.panes.lastElementChild;
}

const showWideNotes = (hash) => enqueue(async () => {
  const sheet = await showWideList(hash);
  if (hash === HASHES.search && !query) byId('notes-actions').querySelector('input').focus();
  if (hash !== HASHES.organize) sheet.replaceChildren(nothing('Open one from the list to read or change it here.'));
}, LOAD_FAILED);

// Where a note opens beside the list it came from, or beside the list of its kind.
export function notePane(kind) {
  const isListed = wideList.panes?.isConnected && wideList.hash !== HASHES.organize;
  return showWideList(isListed ? wideList.hash : LIST_OF_KIND[kind]);
}

export const redrawNotesList = () => wideList.draw();

export function showNotesPage() {
  const hash = location.hash;
  if (wideWindow.matches) return showWideNotes(hash);
  const add = ADDS[hash];
  if (add) setPageAdd(add[0], () => { location.hash = `#/notes/new/${add[1]}`; });
  const main = byId('notes');
  main.dataset.view = hash === HASHES.search || hash === HASHES.organize ? hash.slice(HASHES.thoughts.length + 1) : 'list';
  main.classList.remove('writing');
  return enqueue(async () => {
    const host = byId('notes-content');
    const actions = byId('notes-actions');
    host.replaceChildren();
    actions.replaceChildren();
    await loadRowDetails();
    const own = [];
    const setActions = (...nodes) => {
      own.splice(0, own.length, ...nodes);
    };
    const render = VIEWS[hash](setActions);
    const search = hash === HASHES.organize || hash === HASHES.search ? null
      : iconButton('search', 'Search notes', () => {
        query = '';
        location.hash = HASHES.search;
      });
    const draw = async () => {
      const data = await load();
      const nodes = render(data);
      const title = byId('notes-title');
      if (PLAIN_TITLES[hash]) title.textContent = PLAIN_TITLES[hash];
      else {
        const shown = title.firstElementChild;
        // The button in use stays, so that focus is not lost when the page is drawn again.
        if (shown?.dataset.page !== hash || shown !== document.activeElement) title.replaceChildren(titleSwitch(hash, data.records));
      }
      const wanted = [...own, ...(search ? [search] : [])];
      // The search field stays as it is while its filter button changes.
      if (wanted.some((node, index) => actions.children[index] !== node)) {
        const typing = document.activeElement;
        actions.replaceChildren(...wanted);
        if (actions.contains(typing)) typing.focus();
      }
      keepPlace(host, () => host.replaceChildren(...nodes), byId('notes-title'));
    };
    redrawPage = () => enqueue(draw, LOAD_FAILED);
    await draw();
    if (hash === HASHES.search && !query) actions.querySelector('input').focus();
  }, LOAD_FAILED);
}
