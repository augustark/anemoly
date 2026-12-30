import { addMonths, monthStart, monthName } from './due.js';
import { parseNumber } from './trackers.js';
import { changeTracker } from './store.js';
import { monthDates } from './facts.js';
import { WEEKDAYS, weekOrder, columnOf } from './workout.js';

export const byId = (id) => document.getElementById(id);

export function el(tag, properties = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(properties)) {
    if (name in node) node[name] = value;
    else node.setAttribute(name, value);
  }
  node.append(...children);
  return node;
}

export const button = (text, onclick, properties = {}) => el('button', { type: 'button', onclick, ...properties }, text);

// Stands in for a link where Back must not return to the page being left.
export function replaceHash(hash) {
  history.replaceState(history.state, '', hash);
  dispatchEvent(new HashChangeEvent('hashchange'));
}

export const say = (text) => {
  byId('message').textContent = text;
};

const TOAST_MS = 6000;
let toastTimer;

// A short message with Undo, for a change that was saved at once.
export function undoToast(message, undo) {
  document.querySelector('.toast')?.remove();
  clearTimeout(toastTimer);
  const toast = el('div', { className: 'toast' }, el('span', { role: 'status' }, message), button('Undo', () => {
    toast.remove();
    undo();
  }));
  document.body.append(toast);
  toastTimer = setTimeout(() => toast.remove(), TOAST_MS);
}

// One task at a time: quick taps cannot read stale values and renders cannot overtake writes.
let queue = Promise.resolve();
export function enqueue(task, failure) {
  queue = queue.then(task).catch((error) => {
    console.error(error);
    say(failure);
  });
  return queue;
}

export const field = (label, control) => el('label', { className: 'field' }, label, control);

export const factList = (facts) => el('ul', { className: 'due-items' }, ...facts.map(([name, value]) =>
  el('li', { className: 'latest' }, el('span', { className: 'item-name' }, name), el('span', {}, value))));

const UNIT_WORDS = /(?<=\d)( (?:h|min|kg|lb|cm|in|reps|hours|days|left))\b/;

// The unit after a number is smaller and lighter than the number, in every reading.
export const withUnits = (text) => String(text).split(UNIT_WORDS)
  .map((part, index) => (index % 2 ? el('span', { className: 'unit' }, part) : part));

export const note = (text) => el('p', { className: 'empty' }, text);

export function table(head, rows, className = '') {
  const row = (cell, values) => el('tr', {}, ...values.map((value) => el(cell, {}, String(value))));
  return el('table', { className }, el('thead', {}, row('th', head)), el('tbody', {}, ...rows.map((values) => row('td', values))));
}

export function dayButton(date, today, mark, onclick, properties) {
  const node = button('', onclick, { value: date, ...properties });
  if (date === today) node.setAttribute('aria-current', 'date');
  node.append(el('span', {}, String(Number(date.slice(8)))), el('span', { className: 'day-mark' }, mark));
  return node;
}

export function fillMonth(grid, month, buildDay) {
  const dates = monthDates(month);
  grid.replaceChildren(
    ...weekOrder().map((day) => el('span', { className: 'weekday', 'aria-hidden': 'true' }, WEEKDAYS[day])),
    ...Array.from({ length: columnOf(dates[0]) }, () => el('span', {})),
    ...dates.map(buildDay));
}

export function pressDay(grid, date) {
  for (const node of grid.querySelectorAll('button:enabled')) node.setAttribute('aria-pressed', String(node.value === date));
}

export function monthNav(today, onShow, { future = false } = {}) {
  const currentMonth = monthStart(today);
  let month = currentMonth;
  const title = el('h2', { 'aria-live': 'polite' });
  const show = (shown) => {
    month = shown;
    title.textContent = monthName(month);
    next.setAttribute('aria-disabled', String(!future && month >= currentMonth));
    onShow(month);
  };
  const previous = button('‹', () => show(addMonths(month, -1)), { 'aria-label': 'Previous month' });
  const next = button('›', () => {
    if (future || month < currentMonth) show(addMonths(month, 1));
  }, { 'aria-label': 'Next month' });
  return { element: el('div', { className: 'day-nav' }, previous, title, next), show };
}

export function saveThenRefresh(write, refresh, saveFailed, loadFailed) {
  return enqueue(async () => {
    let saved = true;
    try {
      await write();
      say('');
    } catch (error) {
      console.error(error);
      say(saveFailed);
      saved = false;
    }
    await refresh();
    return saved;
  }, loadFailed);
}

// For writes that resolve to why nothing was written, if so.
export async function saveChange(write, refresh) {
  let problem;
  const saved = await saveThenRefresh(async () => {
    problem = await write();
  }, refresh, "Couldn't save that reading. Try again.", "Couldn't open your readings. Close the app and open it again.");
  if (problem) say(problem);
  return Boolean(saved) && !problem;
}

// A write for saveChange and saveWithUndo: what was written is not a problem to show.
export const saving = (trackerId, plan) => async () => {
  await changeTracker(trackerId, plan);
};

// A refresh that draws whichever page is open, for a change whose page is left behind, such as a removal.
export const redrawPage = async () => replaceHash(location.hash);

// Saves, then offers to put every record the write touched back as it was. load reads the records it can touch,
// and also undoes what was kept outside them, such as a timer's start.
export async function saveWithUndo(message, write, load, refresh, also) {
  const before = new Map((await load()).map((record) => [record.id, record]));
  if (!await saveChange(write, refresh)) return false;
  const after = new Map((await load()).map((record) => [record.id, record]));
  const restored = [...new Set([...before.keys(), ...after.keys()])]
    .filter((id) => before.get(id)?.editedAt !== after.get(id)?.editedAt)
    .map((id) => before.get(id) ?? { ...after.get(id), value: null, deleted: true });
  if (restored.length || also) {
    undoToast(message, () => saveChange(async () => {
      if (restored.length) await changeTracker(restored[0].trackerId, () => restored);
      also?.();
    }, refresh));
  }
  return true;
}

// A field for one amount of one month, saved on change. Built once and kept, so typing survives other saves.
export function monthField(label, tracker, save, refresh) {
  const input = el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off' });
  const labelled = field(label, input);
  let name = tracker.label;
  input.onchange = () => {
    const text = input.value;
    const { value, error } = parseNumber(text, tracker);
    if (error) return say(`${name}: ${error}`);
    saveThenRefresh(async () => {
      await save(value);
      input.defaultValue = text;
    }, refresh, "Couldn't save that reading. Try again.", "Couldn't open your readings. Close the app and open it again.");
  };
  return {
    input,
    element: el('div', { className: 'due-form' }, labelled),
    rename(next) {
      labelled.firstChild.data = next;
      name = next;
    },
    show(amount) {
      const saved = String(amount ?? '');
      // Text typed and not yet saved is left alone.
      const untouched = input.value === input.defaultValue;
      input.defaultValue = saved;
      if (untouched) input.value = saved;
    },
  };
}

export const isOn = (tracker, settings) => settings.get(tracker.id)?.on ?? Boolean(tracker.defaultOn);

// Rows whose signature is unchanged are left in place, so focus and half-made edits survive.
export function reconcile(list, items, fallback) {
  // Month headings hold nothing to focus, so they are not counted.
  const focusable = () => [...list.children].filter((row) => !row.classList.contains('month-head'));
  const focusedRow = focusable().find((row) => row.contains(document.activeElement));
  const focusedIndex = focusable().indexOf(focusedRow);
  const wanted = new Map(items.map((item) => [item.key, item]));
  for (const row of [...list.children]) {
    if (wanted.get(row.dataset.key)?.signature !== row.dataset.signature) row.remove();
  }
  const kept = new Map([...list.children].map((row) => [row.dataset.key, row]));
  items.forEach(({ key, signature, build }, index) => {
    let row = kept.get(key);
    if (!row) {
      row = build();
      Object.assign(row.dataset, { key, signature });
    }
    if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
  });
  if (!focusedRow || list.contains(document.activeElement)) return;
  const successor = focusable().find((row) => row.dataset.key === focusedRow.dataset.key)
    ?? focusable()[Math.min(focusedIndex, focusable().length - 1)];
  (successor?.querySelector('button') ?? fallback).focus({ preventScroll: true });
}

const REPEAT_TAP_MS = 500;

const lastTaps = new Map();

// A double tap can outlast the save, and would then land on the refreshed screen as a new action.
export function isRepeatTap(action) {
  const now = performance.now();
  const repeated = now - (lastTaps.get(action) ?? -Infinity) < REPEAT_TAP_MS;
  lastTaps.set(action, now);
  return repeated;
}

export const lineItem = (name, ...details) => el('li', {}, name,
  ...details.filter(Boolean).map((detail) => el('span', { className: 'detail' }, detail)));

export const offNote = (text) => el('p', { className: 'empty' }, text, el('a', { href: '#/trackers' }, 'Choose trackers'));

// A view of several trackers, replaced by the note while data.on is empty.
export function guarded(view, offText) {
  const off = offNote(offText);
  const element = el('div', {}, off, view.element);
  return {
    element,
    show(data) {
      off.hidden = data.on.length > 0;
      view.element.hidden = !data.on.length;
      return data.on.length ? view.show(data) : undefined;
    },
  };
}

export function nameForm({ limit, value = '', fields = [], buttons }, save) {
  const name = el('input', { type: 'text', maxLength: limit, autocomplete: 'off', value });
  const form = el('form', { className: 'due-form', noValidate: true },
    field('Name', name), ...fields, el('div', { className: 'actions' }, ...buttons));
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    saving = true;
    await save(name.value, form);
    saving = false;
  };
  return form;
}

export function twoStep({ action, trigger, question, confirm, run, ...properties }) {
  const host = el('div', { className: 'actions' });
  const ask = button(trigger, () => {
    if (isRepeatTap(action)) return;
    const keep = button('Keep', () => {
      host.replaceChildren(ask);
      ask.focus();
    });
    host.replaceChildren(el('p', {}, question), button(confirm, () => {
      if (!isRepeatTap(action)) run();
    }), keep);
    keep.focus();
  }, properties);
  host.append(ask);
  return host;
}

// What the + button adds on the page shown. Without it, + captures a thought.
export const pageAdd = { run: null };

export function setPageAdd(label, run) {
  pageAdd.run = run ?? null;
  const control = byId('capture-open');
  control.setAttribute('aria-label', label ?? 'Capture a note');
  control.querySelector('.wide-only').textContent = label ?? 'Capture';
}

// Matches the breakpoint in style.css.
export const wideWindow = matchMedia('(min-width: 60rem)');

const newPanes = (label) => el('div', { className: 'panes item-panes' }, el('nav', { className: 'pane-list', 'aria-label': label }),
  el('div', { className: 'pane-sheet' }), el('aside', { className: 'pane-side' }));

// On a wide window: a list, the open one of it, and what goes with it.
export function showItemPanes(host, label, { list, main, side = [] }) {
  if (!host.firstElementChild?.classList.contains('item-panes')) host.replaceChildren(newPanes(label));
  const panes = host.firstElementChild;
  const [listPane, sheet, sidePane] = panes.children;
  keepPlace(panes, () => {
    listPane.replaceChildren(...list);
    sheet.replaceChildren(...main);
    sidePane.replaceChildren(...side);
    sidePane.hidden = !side.length;
  });
}

export function paneLink(href, name, details, isOpen) {
  const link = el('a', { href }, el('span', {}, name), ...details.filter(Boolean).map((detail) => el('span', { className: 'detail' }, detail)));
  if (isOpen) link.setAttribute('aria-current', 'page');
  return link;
}

// Draws a part of the page again with its folds open and the focus where they were. fallback takes the focus of a row that is gone.
export function keepPlace(host, draw, fallback) {
  const active = host.contains(document.activeElement) ? document.activeElement : null;
  const nameOf = (node) => node.getAttribute('aria-label') ?? node.textContent;
  const controls = () => [...host.querySelectorAll('button, a, input, select, textarea, summary')];
  const index = active ? [...host.querySelectorAll('li')].indexOf(active.closest('li')) : -1;
  const [name, key] = active ? [nameOf(active), active.dataset.key] : [];
  const openFolds = [...host.querySelectorAll('details[open]')].map(({ dataset }) => dataset.fold);
  draw();
  for (const fold of host.querySelectorAll('details[data-fold]')) if (openFolds.includes(fold.dataset.fold)) fold.open = true;
  if (!active || (host.contains(active) && active === document.activeElement)) return;
  const same = host.contains(active) ? active
    : controls().find((node) => key && node.dataset.key === key) ?? controls().find((node) => name && nameOf(node) === name);
  const target = same ?? host.querySelectorAll('li')[Math.max(0, index)]?.querySelector('button, a') ?? fallback;
  target?.focus({ preventScroll: true });
}
