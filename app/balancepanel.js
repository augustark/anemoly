import { localDate, parseNumber, formatAmount } from './trackers.js';
import { monthStart, monthName, comparisonStatement } from './due.js';
import {
  BALANCE, BALANCE_AMOUNT, BALANCE_NAME_LIMIT, amountRecord, balancesOf, latestAmount, totalIn, totalComparison,
  planBalance, planRemoval,
} from './balances.js';
import { el, button, field, say, saveThenRefresh, reconcile, twoStep, monthField } from './ui.js';
import { changeTracker, entriesOfTrackers, saveEntry, saveValue } from './store.js';

const SAVE_FAILED = "Couldn't save that. Try again.";
const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";

// Answers true once saved. A refused name is said after the refresh, which would otherwise clear it.
async function savePlan(tracker, change, refresh) {
  let problem;
  const saved = await saveThenRefresh(async () => {
    const monthly = await entriesOfTrackers([tracker.id]);
    await changeTracker(BALANCE.id, (records) => {
      const planned = planBalance([...records, ...monthly], tracker, change, localDate(), crypto.randomUUID());
      problem = planned.error;
      return planned.writes ?? [];
    });
  }, refresh, SAVE_FAILED, LOAD_FAILED);
  if (problem) say(problem);
  return saved && !problem;
}

const nameInput = (value = '') =>
  el('input', { type: 'text', maxLength: BALANCE_NAME_LIMIT, autocomplete: 'off', value });

function submitting(form, save) {
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    saving = true;
    await save();
    saving = false;
  };
  return form;
}

function balanceRow(tracker, balance, month, refresh) {
  const { key, first } = balance;
  let current = balance;
  const title = el('span', { className: 'item-name' });
  const latest = el('span', { className: 'detail' });
  const change = el('p', { className: 'statement' });
  const amount = monthField('', tracker, (value) => (first
    ? saveValue(tracker, month, value)
    : saveEntry(amountRecord(key, month, value))), refresh);

  const edit = button('Edit', showForm);
  const actions = el('div', { className: 'actions' }, edit);
  let removeButton;
  if (!first) {
    const remove = twoStep({
      action: `remove balance ${key}`, trigger: 'Remove', confirm: 'Remove', className: 'remove',
      question: 'Remove this balance and all its amounts?',
      run: () => saveThenRefresh(() => changeTracker(BALANCE_AMOUNT.id, (records) => planRemoval(current.record, records)),
        refresh, SAVE_FAILED, LOAD_FAILED),
    });
    removeButton = remove.querySelector('button');
    actions.append(remove);
  }

  function showForm() {
    const name = nameInput(current.name);
    const close = () => {
      form.replaceWith(actions);
      edit.focus();
    };
    const form = submitting(el('form', { className: 'due-form', noValidate: true },
      field('Name', name),
      el('div', { className: 'actions' },
        el('button', { type: 'submit', 'aria-label': `Save ${current.name}` }, 'Save'),
        button('Cancel', close, { 'aria-label': `Cancel editing ${current.name}` }))),
    async () => {
      if (await savePlan(tracker, { key, name: name.value }, refresh) && form.isConnected) close();
    });
    actions.replaceWith(form);
    name.focus();
  }

  return {
    element: el('li', {}, title, latest, change, amount.element, actions),
    show(next, alone) {
      current = next;
      // Under a heading with the same words, the name would only repeat it.
      title.hidden = alone && !next.record;
      title.textContent = next.name;
      const found = latestAmount(next, month);
      const from = found && found.date !== month ? ` from ${monthName(found.date)}` : '';
      latest.textContent = found ? `${formatAmount(found.value)}${from}` : 'No amount yet.';
      change.textContent = comparisonStatement(next.amounts, month);
      amount.rename(`${next.name} for ${monthName(month)}`);
      amount.show(next.amounts.find(({ date }) => date === month)?.value);
      edit.setAttribute('aria-label', `Edit ${next.name}`);
      removeButton?.setAttribute('aria-label', `Remove ${next.name}`);
    },
  };
}

function addForm(tracker, month, refresh) {
  const name = nameInput();
  const amount = el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off' });
  const form = submitting(el('form', { className: 'due-form', noValidate: true },
    field('Name', name), field(`Amount for ${monthName(month)} (optional)`, amount),
    el('div', { className: 'actions' }, el('button', { type: 'submit' }, 'Add'))),
  async () => {
    const parsed = parseNumber(amount.value, tracker);
    if (parsed.error) return say(`Amount: ${parsed.error}`);
    if (await savePlan(tracker, { name: name.value, amount: parsed.value }, refresh)) form.reset();
  });
  return el('details', {}, el('summary', { 'aria-label': `Add to ${tracker.label}` }, 'Add'), form);
}

export function balanceSection(tracker, refresh) {
  const month = monthStart(localDate());
  const heading = el('h2', { tabIndex: -1 }, tracker.label);
  const sum = el('span', {});
  const total = el('p', { className: 'latest' }, el('span', { className: 'item-name' }, 'Total'), sum);
  const change = el('p', { className: 'statement' });
  const list = el('ul', { className: 'due-items' });
  const rows = new Map();
  return {
    element: el('section', {}, heading, total, change, list, addForm(tracker, month, refresh)),
    show(records) {
      const balances = balancesOf(records, tracker);
      const several = balances.length > 1;
      total.hidden = !several;
      const amount = totalIn(balances, month);
      sum.textContent = amount === null ? 'No amount yet.' : formatAmount(amount);
      change.textContent = several ? totalComparison(balances, month) : '';
      for (const key of rows.keys()) if (!balances.some((balance) => balance.key === key)) rows.delete(key);
      for (const balance of balances) {
        if (!rows.has(balance.key)) rows.set(balance.key, balanceRow(tracker, balance, month, refresh));
        rows.get(balance.key).show(balance, !several);
      }
      // One signature for all: a row is updated in place, so half-typed amounts survive.
      reconcile(list, balances.map(({ key }) => ({ key, signature: 'kept', build: () => rows.get(key).element })), heading);
    },
  };
}
