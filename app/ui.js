import { addMonths, monthStart, monthName } from './due.js';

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

export const note = (text) => el('p', { className: 'empty' }, text);

export function table(head, rows, className = '') {
  const row = (cell, values) => el('tr', {}, ...values.map((value) => el(cell, {}, String(value))));
  return el('table', { className }, el('thead', {}, row('th', head)), el('tbody', {}, ...rows.map((values) => row('td', values))));
}

export function monthNav(today, onShow) {
  const currentMonth = monthStart(today);
  let month = currentMonth;
  const title = el('h2', { 'aria-live': 'polite' });
  const show = (shown) => {
    month = shown;
    title.textContent = monthName(month);
    next.setAttribute('aria-disabled', String(month >= currentMonth));
    onShow(month);
  };
  const previous = button('‹', () => show(addMonths(month, -1)), { 'aria-label': 'Previous month' });
  const next = button('›', () => {
    if (month < currentMonth) show(addMonths(month, 1));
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

export const labelOf = (tracker, settings) => settings.get(tracker.id)?.name || tracker.label;

export const isOn = (tracker, settings) => settings.get(tracker.id)?.on ?? Boolean(tracker.defaultOn);

// Rows whose signature is unchanged are left in place, so focus and half-made edits survive.
export function reconcile(list, items, fallback) {
  const focusedRow = list.contains(document.activeElement) ? document.activeElement.closest('li') : null;
  const focusedIndex = [...list.children].indexOf(focusedRow);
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
  const successor = [...list.children].find((row) => row.dataset.key === focusedRow.dataset.key)
    ?? list.children[Math.min(focusedIndex, list.children.length - 1)];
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
