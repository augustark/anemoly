import { TRACKERS, localDate, parseNumber, formatAmount } from './trackers.js';
import {
  CATEGORY, CATEGORY_LIMIT, CATEGORY_NAME_LIMIT, categoryList, planCategory, planLimit, limitInForce, limitStatement,
} from './categories.js';
import { categoryTotals } from './money.js';
import { el, button, field, say, saveThenRefresh, reconcile } from './ui.js';
import { changeTracker, entriesOfTrackers } from './store.js';

const SPENDING = TRACKERS.find(({ id }) => id === 'spending');
const LIMIT_RULES = TRACKERS.find(({ id }) => id === 'budget');
const SAVE_FAILED = "Couldn't save that. Try again.";
const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";

// Answers true once saved. A refused name is said after the refresh, which would otherwise clear it.
async function save({ key, name, limit }, month, refresh) {
  let problem;
  const saved = await saveThenRefresh(async () => {
    const spending = await entriesOfTrackers([SPENDING.id]);
    let planned;
    await changeTracker(CATEGORY.id, (records) => {
      planned = planCategory(records, spending, { key, name }, localDate());
      return planned.writes ?? [];
    });
    problem = planned.error;
    if (!problem) await changeTracker(CATEGORY_LIMIT.id, (records) => planLimit(records, planned.key, month, limit));
  }, refresh, SAVE_FAILED, LOAD_FAILED);
  if (problem) say(problem);
  return saved && !problem;
}

function categoryForm({ category, limit, month, refresh, saved, cancel }) {
  const name = el('input', { type: 'text', maxLength: CATEGORY_NAME_LIMIT, autocomplete: 'off', value: category?.name ?? '' });
  const amount = el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', value: limit ?? '' });
  const submit = el('button', { type: 'submit' }, category ? 'Save' : 'Add');
  const actions = el('div', { className: 'actions' }, submit);
  if (category) {
    submit.setAttribute('aria-label', `Save ${category.name}`);
    actions.append(button('Cancel', cancel, { 'aria-label': `Cancel editing ${category.name}` }));
  }
  const form = el('form', { className: 'due-form', noValidate: true },
    field('Name', name), field('Monthly limit (optional)', amount), actions);

  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const parsed = parseNumber(amount.value, LIMIT_RULES);
    if (parsed.error) return say(`Monthly limit: ${parsed.error}`);
    saving = true;
    if (await save({ key: category?.key, name: name.value, limit: parsed.value }, month, refresh)) saved(form);
    saving = false;
  };
  return form;
}

function categoryRow({ category, spent, limit }, month, refresh) {
  const row = el('li', {});

  const showSummary = () => {
    const edit = button('Edit', showForm, { 'aria-label': `Edit ${category.name}` });
    const statement = limitStatement(spent, limit);
    row.replaceChildren(
      el('div', { className: 'latest' }, el('span', { className: 'item-name' }, category.name), el('span', {}, formatAmount(spent))),
      ...(statement ? [el('span', { className: 'detail' }, statement)] : []),
      el('div', { className: 'actions' }, edit));
    return edit;
  };

  function showForm() {
    const form = categoryForm({
      category, limit, month, refresh,
      cancel: () => showSummary().focus(),
      // A save that changed nothing leaves this row in place, still showing the form.
      saved: () => {
        if (form.isConnected) showSummary().focus();
      },
    });
    row.replaceChildren(form);
    form.querySelector('input').focus();
  }

  showSummary();
  return row;
}

export function categorySection(month, refresh) {
  const heading = el('h2', { tabIndex: -1 }, 'Spending this month');
  const list = el('ul', { className: 'due-items' });
  const add = categoryForm({ month, refresh, saved: (form) => form.reset() });
  return {
    element: el('section', {}, heading, list, el('details', {}, el('summary', {}, 'Add a category'), add)),
    show(records, monthMoves) {
      const categories = categoryList(records);
      const totals = new Map(categoryTotals(categories.map(({ key }) => key), monthMoves)
        .map(({ category, total }) => [category, total]));
      reconcile(list, categories.map((category) => {
        const data = { category, spent: totals.get(category.key), limit: limitInForce(records, category.key, month) };
        return { key: category.key, signature: JSON.stringify(data), build: () => categoryRow(data, month, refresh) };
      }), heading);
    },
  };
}
