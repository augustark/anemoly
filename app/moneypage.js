import { TRACKERS, localDate, dayLabel, formatAmount } from './trackers.js';
import { monthStart, monthName, budgetStatement, openItems, dueStatement } from './due.js';
import {
  USUAL_MONTHS, USUAL_MONTHS_MINIMUM, movements, total, inMonth, moneyOut, usualMonth, sameDayComparison,
  usualCategories, spendingByWeekday, recentMonths,
} from './money.js';
import { el, factList, note, table, monthNav, isOn, monthField } from './ui.js';
import { entriesOfTrackers, getSettings, savedValue, saveValue } from './store.js';
import { balanceSection } from './balancepanel.js';
import { BALANCE, BALANCE_AMOUNT, BALANCE_TRACKERS } from './balances.js';
import { dueSection } from './duepage.js';
import { categorySection } from './categorypanel.js';
import { CATEGORY, CATEGORY_LIMIT, categoryList, categoryName } from './categories.js';
import { WEEKDAYS, inWeekOrder } from './workout.js';

const trackerFor = (id) => TRACKERS.find((tracker) => tracker.id === id);
const SPENDING = trackerFor('spending');
const INCOME = trackerFor('income');
const BUDGET = trackerFor('budget');
const BILLS = trackerFor('bills');
const MONEY_IDS = [SPENDING, INCOME, BUDGET, BILLS, ...BALANCE_TRACKERS, BALANCE, BALANCE_AMOUNT, CATEGORY, CATEGORY_LIMIT].map(({ id }) => id);
const DUE_SHOWN = 3;

const load = async () => ({ settings: await getSettings(), records: await entriesOfTrackers(MONEY_IDS) });

const of = (records, tracker) => records.filter(({ trackerId }) => trackerId === tracker.id);

// Money is counted whether or not its tracker is on; only an off tracker with nothing recorded is left out.
const listed = (tracker, settings, moves) => isOn(tracker, settings) || moves.some(({ kind }) => kind === tracker.id);

const amountText = (amount) => (amount == null ? 'no amount' : formatAmount(amount));

function totalText(moves) {
  if (!moves.length) return 'Nothing logged';
  return moves.every(({ amount }) => amount == null) ? 'no amount' : formatAmount(total(moves));
}

function totalLines(settings, all, moves) {
  const spending = listed(SPENDING, settings, all);
  const bills = listed(BILLS, settings, all);
  return [
    listed(INCOME, settings, all) && ['Came in', totalText(moves.filter(({ kind }) => kind === INCOME.id))],
    (spending || bills) && ['Went out', totalText(moneyOut(moves))],
    spending && ['Spending', totalText(moves.filter(({ kind }) => kind === SPENDING.id))],
    bills && ['Paid bills', totalText(moves.filter(({ kind }) => kind === BILLS.id))],
  ].filter(Boolean);
}

const budgetOf = (records, month) =>
  budgetStatement({ limits: of(records, BUDGET), spending: of(records, SPENDING), bills: of(records, BILLS) }, month);

function redrawn(render) {
  const element = el('div', {});
  return { element, show: (data) => element.replaceChildren(...render(data)) };
}

function dueNext(records, today) {
  const items = openItems(records, BILLS, today).slice(0, DUE_SHOWN);
  return [
    el('h2', {}, 'Due next'),
    items.length
      ? el('ul', { className: 'due-items' }, ...items.map(({ record, date }) =>
        el('li', {}, dueStatement(BILLS, record.value, date, today))))
      : note('No bills waiting.'),
  ];
}

const overview = () => redrawn(({ settings, records }) => {
  const today = localDate();
  const month = monthStart(today);
  const moves = movements(records, today);
  return [
    el('h2', {}, monthName(month)),
    ...(isOn(BUDGET, settings) ? [el('p', {}, budgetOf(records, month).text || 'No limit set.')] : []),
    ...(isOn(BILLS, settings) ? dueNext(records, today) : []),
    el('h2', {}, 'This month'),
    factList(totalLines(settings, moves, inMonth(moves, month))),
  ];
});

function budgetView(refresh) {
  const month = monthStart(localDate());
  const limit = monthField(`Limit for ${monthName(month)}`, BUDGET, (value) => saveValue(BUDGET, month, value), refresh);
  const statement = el('p', { className: 'statement' });
  const monthly = el('div', {}, limit.element, statement, el('p', { className: 'hint' }, 'Spending and paid bills are counted.'));
  const categories = categorySection(month, refresh);
  const paid = el('div', {});
  return {
    element: el('div', {}, monthly, categories.element, paid),
    async show({ settings, records }) {
      monthly.hidden = !isOn(BUDGET, settings);
      limit.show(await savedValue(BUDGET, month));
      const { carried, text } = budgetOf(records, month);
      limit.input.placeholder = carried ?? '';
      statement.textContent = text;
      const moves = movements(records, localDate());
      const monthMoves = inMonth(moves, month);
      categories.element.hidden = !listed(SPENDING, settings, moves);
      categories.show(records, monthMoves);
      paid.replaceChildren(...(listed(BILLS, settings, moves)
        ? [factList([['Paid bills', totalText(monthMoves.filter(({ kind }) => kind === BILLS.id))]])]
        : []));
    },
  };
}

function billsView(refresh) {
  const section = dueSection(BILLS, refresh);
  return { element: section.element, show: ({ records }) => section.show(records) };
}

function balancesView(refresh) {
  const blocks = BALANCE_TRACKERS.map((tracker) => ({ tracker, ...balanceSection(tracker, refresh) }));
  return {
    element: el('div', {}, ...blocks.map(({ element }) => element)),
    show({ settings, records }) {
      for (const { tracker, element, show } of blocks) {
        element.hidden = !isOn(tracker, settings);
        show(records);
      }
    },
  };
}

const moveLine = (categories) => ({ kind, label, amount }) => el('div', { className: 'latest' },
  el('span', {}, kind === SPENDING.id ? categoryName(categories, label) : label), el('span', {}, amountText(amount)));

function historyView() {
  const totals = el('div', {});
  const empty = note('Nothing logged this month.');
  const list = el('ul', { className: 'due-items' });
  let settings;
  let moves = [];
  let categories = [];
  let month = monthStart(localDate());
  const nav = monthNav(localDate(), (shown) => {
    month = shown;
    const found = inMonth(moves, month);
    const days = [...Map.groupBy(found, ({ date }) => date)].reverse();
    empty.hidden = found.length > 0;
    totals.replaceChildren(...(found.length
      ? [factList(totalLines(settings, moves, found).filter(([name]) => name === 'Came in' || name === 'Went out'))]
      : []));
    list.replaceChildren(...days.map(([date, sameDay]) =>
      el('li', {}, el('span', { className: 'item-name' }, dayLabel(date, localDate())), ...sameDay.map(moveLine(categories)))));
  });
  return {
    element: el('div', {}, nav.element, totals, empty, list),
    show(data) {
      settings = data.settings;
      moves = movements(data.records, localDate());
      categories = categoryList(data.records);
      nav.show(month);
    },
  };
}

function usualMonthBlock(moves, today) {
  const usual = usualMonth(moves, today);
  return [
    el('h2', {}, 'Usual month'),
    usual === null
      ? note(`This needs ${USUAL_MONTHS_MINIMUM} full months with spending or paid bills.`)
      : factList([['Money out', formatAmount(usual)]]),
    el('p', { className: 'hint' }, `The middle of up to ${USUAL_MONTHS} full months.`),
  ];
}

function sameDayBlock(moves, today) {
  const range = ({ to, total: amount }) => {
    const day = Number(to.slice(8));
    return [`${day === 1 ? '' : '1 to '}${day} ${monthName(to)}`, amount === null ? 'No readings' : formatAmount(amount)];
  };
  const { thisMonth, lastMonth } = sameDayComparison(moves, today);
  return [el('h2', {}, 'Money out by the same day'), factList([range(thisMonth), range(lastMonth)])];
}

function categoryBlock(categories, moves, today) {
  const rows = usualCategories(categories.map(({ key }) => key), moves, today);
  let content;
  if (!rows) content = note(`This needs ${USUAL_MONTHS_MINIMUM} full months with spending.`);
  else if (!rows.length) content = note('No usual categories yet.');
  else content = factList(rows.map((row) => [categoryName(categories, row.category), formatAmount(row.total)]));
  return [el('h2', {}, 'Usual spending by category'), content];
}

function weekdayBlock(moves, today) {
  const rows = spendingByWeekday(moves, today);
  let content;
  if (!rows) content = note('This appears after 4 weeks of spending.');
  else if (!rows.length) content = note('No usual amounts yet.');
  else content = factList(inWeekOrder(rows.map(({ day }) => day)).map((day) =>
    [WEEKDAYS[day], formatAmount(rows.find((row) => row.day === day).average)]));
  return [
    el('h2', {}, 'Spending by weekday'),
    el('p', { className: 'hint' }, 'Average over the last 8 weeks. Only days with spending are counted.'),
    content,
  ];
}

function monthsBlock(settings, moves, today) {
  const columns = [
    listed(INCOME, settings, moves) && ['Came in', (found) => found.filter(({ kind }) => kind === INCOME.id)],
    (listed(SPENDING, settings, moves) || listed(BILLS, settings, moves)) && ['Went out', moneyOut],
  ].filter(Boolean);
  const rows = recentMonths(moves, today);
  return [
    el('h2', {}, 'In and out by month'),
    rows.length
      ? table(['Month', ...columns.map(([name]) => name)], rows.map((row) => [
        monthName(row.month),
        ...columns.map(([, pick]) => (pick(row.moves).length ? totalText(pick(row.moves)) : '–')),
      ]))
      : note('Nothing logged yet.'),
  ];
}

const patterns = () => redrawn(({ settings, records }) => {
  const today = localDate();
  const moves = movements(records, today);
  return [
    ...usualMonthBlock(moves, today),
    ...sameDayBlock(moves, today),
    ...(listed(SPENDING, settings, moves) ? [...categoryBlock(categoryList(records), moves, today), ...weekdayBlock(moves, today)] : []),
    ...monthsBlock(settings, moves, today),
  ];
});

function page(path, label, build, inUse, offText) {
  const view = (refresh) => {
    const content = build(refresh);
    const off = el('p', { className: 'empty', hidden: true }, `${offText} `, el('a', { href: '#/trackers' }, 'Choose trackers'));
    return {
      element: el('div', {}, off, content.element),
      async show(data) {
        const used = !inUse || inUse(data.settings);
        off.hidden = used;
        content.element.hidden = !used;
        if (used) await content.show(data);
      },
    };
  };
  return { path, label, view, inUse };
}

export const MONEY_PAGES = {
  load,
  pages: [
    page('', 'Overview', overview),
    page('budget', 'Budget', budgetView, (settings) => [BUDGET, SPENDING].some((tracker) => isOn(tracker, settings)),
      'Budget and Spending are off.'),
    page('bills', 'Bills', billsView, (settings) => isOn(BILLS, settings), 'Bills and subscriptions is off.'),
    page('balances', 'Balances', balancesView, (settings) => BALANCE_TRACKERS.some((tracker) => isOn(tracker, settings)),
      'Debt, Savings and Investments are off.'),
    page('history', 'History', historyView),
    page('patterns', 'Patterns', patterns),
  ],
};
