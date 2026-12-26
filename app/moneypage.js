import { TRACKERS, localDate, dayLabel, parseNumber, formatAmount } from './trackers.js';
import { monthStart, monthName, comparisonStatement, budgetStatement, openItems, dueStatement } from './due.js';
import {
  USUAL_MONTHS, USUAL_MONTHS_MINIMUM, movements, total, inMonth, moneyOut, usualMonth, sameDayComparison,
  categoryTotals, usualCategories, spendingByWeekday, recentMonths, latestBalance,
} from './money.js';
import { el, field, say, factList, note, table, monthNav, isOn, saveThenRefresh } from './ui.js';
import { entriesOfTrackers, getSettings, savedValue, saveValue } from './store.js';
import { dueSection } from './duepage.js';
import { WEEKDAYS } from './workout.js';

const trackerFor = (id) => TRACKERS.find((tracker) => tracker.id === id);
const SPENDING = trackerFor('spending');
const INCOME = trackerFor('income');
const BUDGET = trackerFor('budget');
const BILLS = trackerFor('bills');
const BALANCES = ['debt', 'savings', 'investments'].map(trackerFor);
const MONEY_IDS = [SPENDING, INCOME, BUDGET, BILLS, ...BALANCES].map(({ id }) => id);
const SAVE_FAILED = "Couldn't save that reading. Try again.";
const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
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

function monthField(tracker, month, label, refresh) {
  const input = el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off' });
  input.onchange = () => {
    const text = input.value;
    const { value, error } = parseNumber(text, tracker);
    if (error) return say(`${tracker.label}: ${error}`);
    saveThenRefresh(async () => {
      await saveValue(tracker, month, value);
      input.defaultValue = text;
    }, refresh, SAVE_FAILED, LOAD_FAILED);
  };
  return {
    input,
    element: el('div', { className: 'due-form' }, field(label, input)),
    async show() {
      const saved = String(await savedValue(tracker, month) ?? '');
      // Text typed and not yet saved is left alone.
      const untouched = input.value === input.defaultValue;
      input.defaultValue = saved;
      if (untouched) input.value = saved;
    },
  };
}

function budgetView(refresh) {
  const month = monthStart(localDate());
  const limit = monthField(BUDGET, month, `Limit for ${monthName(month)}`, refresh);
  const statement = el('p', { className: 'statement' });
  const spent = el('div', {});
  return {
    element: el('div', {}, limit.element, statement, el('p', { className: 'hint' }, 'Spending and paid bills are counted.'), spent),
    async show({ settings, records }) {
      await limit.show();
      const { carried, text } = budgetOf(records, month);
      limit.input.placeholder = carried ?? '';
      statement.textContent = text;
      const moves = movements(records, localDate());
      const monthMoves = inMonth(moves, month);
      const spending = monthMoves.filter(({ kind }) => kind === SPENDING.id);
      spent.replaceChildren(
        ...(listed(SPENDING, settings, moves) ? [
          el('h2', {}, 'Spending this month'),
          spending.length
            ? factList(categoryTotals(SPENDING.categories, spending).map((row) => [row.category, formatAmount(row.total)]))
            : note('No spending logged this month.'),
        ] : []),
        ...(listed(BILLS, settings, moves)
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
  const month = monthStart(localDate());
  const blocks = BALANCES.map((tracker) => {
    const latest = el('p', {});
    const change = el('p', { className: 'statement' });
    const amount = monthField(tracker, month, `${tracker.label} for ${monthName(month)}`, refresh);
    return { tracker, latest, change, amount, element: el('section', {}, el('h2', {}, tracker.label), latest, change, amount.element) };
  });
  return {
    element: el('div', {}, ...blocks.map(({ element }) => element)),
    async show({ settings, records }) {
      for (const { tracker, latest, change, amount, element } of blocks) {
        element.hidden = !isOn(tracker, settings);
        const record = latestBalance(records, tracker.id, month);
        const from = record && record.date !== month ? ` from ${monthName(record.date)}` : '';
        latest.textContent = record ? `${formatAmount(record.value)}${from}` : 'No amount yet.';
        change.textContent = comparisonStatement(of(records, tracker), month);
        await amount.show();
      }
    },
  };
}

const moveLine = ({ label, amount }) =>
  el('div', { className: 'latest' }, el('span', {}, label), el('span', {}, amountText(amount)));

function historyView() {
  const totals = el('div', {});
  const empty = note('Nothing logged this month.');
  const list = el('ul', { className: 'due-items' });
  let settings;
  let moves = [];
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
      el('li', {}, el('span', { className: 'item-name' }, dayLabel(date, localDate())), ...sameDay.map(moveLine))));
  });
  return {
    element: el('div', {}, nav.element, totals, empty, list),
    show(data) {
      settings = data.settings;
      moves = movements(data.records, localDate());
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

function categoryBlock(moves, today) {
  const rows = usualCategories(SPENDING.categories, moves, today);
  let content;
  if (!rows) content = note(`This needs ${USUAL_MONTHS_MINIMUM} full months with spending.`);
  else if (!rows.length) content = note('No usual categories yet.');
  else content = factList(rows.map((row) => [row.category, formatAmount(row.total)]));
  return [el('h2', {}, 'Usual spending by category'), content];
}

function weekdayBlock(moves, today) {
  const rows = spendingByWeekday(moves, today);
  let content;
  if (!rows) content = note('This appears after 4 weeks of spending.');
  else if (!rows.length) content = note('No usual amounts yet.');
  else content = factList(rows.map(({ day, average }) => [WEEKDAYS[day], formatAmount(average)]));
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
    ...(listed(SPENDING, settings, moves) ? [...categoryBlock(moves, today), ...weekdayBlock(moves, today)] : []),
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
    page('budget', 'Budget', budgetView, (settings) => isOn(BUDGET, settings), 'Budget is off.'),
    page('bills', 'Bills', billsView, (settings) => isOn(BILLS, settings), 'Bills and subscriptions is off.'),
    page('balances', 'Balances', balancesView, (settings) => BALANCES.some((tracker) => isOn(tracker, settings)),
      'Debt, Savings and Investments are off.'),
    page('history', 'History', historyView),
    page('patterns', 'Patterns', patterns),
  ],
};
