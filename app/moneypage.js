import { TRACKERS, localDate, dayLabel, formatAmount, sumMoney, shiftDay } from './trackers.js';
import { monthStart, addMonths, monthName, budgetStatement, openItems, dueStatement } from './due.js';
import {
  USUAL_MONTHS, USUAL_MONTHS_MINIMUM, movements, total, inMonth, moneyOut, usualMonth, sameDayComparison,
  usualCategories, spendingByWeekday, recentMonths, categoryTotals,
} from './money.js';
import { el, button, factList, note, isOn, say } from './ui.js';
import { getSettings, saveValue } from './store.js';
import { EVERYDAY, BALANCE, HOLDING, BALANCE_NAME_LIMIT } from './balances.js';
import {
  ACCOUNT_GROUPS, accountsOf, balanceAt, entriesOf, effectOn, holdingsOf, worthOn, correctionRecord, accountRecord,
} from './ledger.js';
import { dueSection } from './duepage.js';
import { categoryList, categoryName, planCategory, planLimit, limitInForce, limitStatement, CATEGORY_NAME_LIMIT } from './categories.js';
import { WEEKDAYS, inWeekOrder } from './workout.js';
import { entrySheet, formSheet, tradeSheet, loadMoney, saveMoney } from './moneysheet.js';
import { icon, section, small, actions, mainButton, latestReading, percent, whole, dotPlot, wholeCardPlot } from './trackerparts.js';

const trackerFor = (id) => TRACKERS.find((tracker) => tracker.id === id);
const SPENDING = trackerFor('spending');
const INCOME = trackerFor('income');
const BUDGET = trackerFor('budget');
const BILLS = trackerFor('bills');
const DUE_SHOWN = 3;
const LATEST_SHOWN = 4;
const HISTORY_TYPES = ['All', 'Spending', 'Income', 'Transfer'];
const ACCOUNT_HASH = '#/tracker/money/account/';
const SYMBOLS = { everyday: 'bank', savings: 'goal', debt: 'card', investments: 'invest' };

const load = async () => ({ settings: await getSettings(), records: await loadMoney() });

const of = (records, tracker) => records.filter(({ trackerId }) => trackerId === tracker.id);
const thisMonth = () => monthStart(localDate());
const lastMonthEnd = () => shiftDay(thisMonth(), -1);

// Money is counted whether or not its tracker is on; only an off tracker with nothing recorded is left out.
const listed = (tracker, settings, moves) => isOn(tracker, settings) || moves.some(({ kind }) => kind === tracker.id);

const amountText = (amount) => (amount == null ? 'no amount' : formatAmount(amount));
const signed = (amount) => `${amount < 0 ? '−' : '+'}${formatAmount(Math.abs(amount))}`;
const moreOrLess = (amount) => `${formatAmount(Math.abs(amount))} ${amount < 0 ? 'less' : 'more'}`;

function totalText(moves) {
  if (!moves.length) return 'Nothing logged';
  return moves.every(({ amount }) => amount == null) ? 'no amount' : formatAmount(total(moves));
}

const redrawn = (render) => (refresh) => {
  const element = el('div', {});
  return {
    element,
    show(data) {
      element.replaceChildren(...render(data, refresh).filter(Boolean));
    },
  };
};

const headed = (title, side) => el('div', { className: 'headed' }, el('h2', {}, title), el('span', { className: 'muted small' }, side));

const moneyList = (rows) => el('ul', { className: 'rows compact money-list' }, ...rows);

function moneyRow({ symbol, name, detail, value, open, href, extra = [] }) {
  const title = href ? el('a', { className: 'open-name', href }, name) : button(name, open, { className: 'open-name' });
  return el('li', {}, el('span', { className: 'money-icon' }, icon(symbol)),
    el('span', { className: 'what' }, title, ...(detail ? [el('span', { className: 'small muted' }, detail)] : []), ...extra),
    el('span', { className: 'value' }, value));
}

const entrySymbol = ({ type, bill }) => {
  if (bill) return 'bill';
  return { Income: 'money-in', Transfer: 'transfer' }[type] ?? 'money-out';
};

function entryRow(entry, { accounts, categories }, onAccount) {
  const { type, name, amount, before, account, to } = entry;
  const accountName = (key) => accounts.find((one) => one.key === key)?.name ?? (key ? 'Investments' : '');
  const where = type === 'Transfer'
    ? `${accountName(account)} to ${accountName(to)}`
    : [entry.bill ? 'Bills' : type === 'Spending' ? categoryName(categories, entry.category) : entry.category, !onAccount && accountName(account)]
      // An entry without a name of its own is already called by its category.
      .filter((part) => part && part !== name).join(' · ');
  const shown = onAccount ? signed(effectOn(onAccount, entry)) : `${type === 'Income' ? '+' : ''}${formatAmount(amount)}`;
  return moneyRow({
    symbol: entrySymbol(entry), name, open: () => entrySheet({ entry }),
    detail: [where, before && `Edited, was ${formatAmount(before)}`].filter(Boolean).join(' · '), value: shown,
  });
}

const booksOf = (records) => {
  const categories = categoryList(records);
  return { accounts: accountsOf(records), categories, entries: entriesOf(records, categories, localDate()) };
};

const accountRow = (records) => (account) => {
  const balance = balanceAt(records, account, localDate());
  const { goal } = account;
  return moneyRow({
    symbol: SYMBOLS[account.type], name: account.name, href: `${ACCOUNT_HASH}${account.key}`,
    detail: goal ? `${formatAmount(Math.max(0, sumMoney([goal, -balance])))} to go` : balance < 0 ? 'You owe' : '',
    value: formatAmount(Math.abs(balance)),
  });
};

const investedTotal = (records) => sumMoney([
  ...holdingsOf(records).map(({ value }) => value),
  ...accountsOf(records).filter(({ type }) => type === 'investments').map((account) => balanceAt(records, account, localDate())),
]);

const investmentsRow = (records) => moneyRow({
  symbol: 'invest', name: 'Investments', href: '#/tracker/money/investments', value: formatAmount(investedTotal(records)),
});

const budgetOf = (records, month) =>
  budgetStatement({ limits: of(records, BUDGET), spending: of(records, SPENDING), bills: of(records, BILLS) }, month);

function dueNext(records, today) {
  const items = openItems(records, BILLS, today).slice(0, DUE_SHOWN);
  return section('Due next', items.length
    ? moneyList(items.map(({ record, date }) => moneyRow({
      symbol: 'bill', name: record.value.name, href: '#/tracker/money/bills',
      detail: dueStatement(BILLS, record.value, date, today),
      value: record.value.amount == null ? '' : formatAmount(record.value.amount),
    })))
    : note('No bills waiting.'));
}

const overview = redrawn(({ settings, records }) => {
  const today = localDate();
  const { entries, ...books } = booksOf(records);
  const moves = movements(records, today);
  const monthMoves = inMonth(moves, thisMonth());
  const cameIn = monthMoves.filter(({ kind }) => kind === INCOME.id);
  const out = moneyOut(monthMoves);
  const invested = holdingsOf(records).length > 0;
  return [
    isOn(BUDGET, settings) && el('p', { className: 'statement' }, budgetOf(records, thisMonth()).text || 'No limit set for this month.'),
    headed('Accounts', `Net worth ${formatAmount(worthOn(records, today).net)}`),
    moneyList([...books.accounts.filter(({ type }) => type !== 'investments').map(accountRow(records)),
      ...(invested || investedTotal(records) ? [investmentsRow(records)] : [])]),
    isOn(BILLS, settings) && dueNext(records, today),
    section('Latest', entries.length
      ? moneyList(entries.slice(0, LATEST_SHOWN).map((entry) => entryRow(entry, books)))
      : note('Nothing yet. Use + to add spending, income or a transfer.'),
    el('a', { className: 'tracker-link', href: '#/tracker/money/history' }, 'All history')),
    section(monthName(thisMonth()), factList([
      ['Came in', totalText(cameIn)],
      ['Went out', totalText(out)],
      ['Kept', formatAmount(sumMoney([total(cameIn), -total(out)]))],
    ])),
  ];
});

function historyView() {
  const filter = { query: '', type: 'All' };
  const list = el('div', {});
  const search = el('input', { type: 'search', oninput: () => { filter.query = search.value; draw(); } });
  const types = el('div', { className: 'switch', role: 'group', 'aria-label': 'Show' });
  types.append(...HISTORY_TYPES.map((type) => button(type, () => {
    filter.type = type;
    for (const other of types.children) other.setAttribute('aria-pressed', String(other.textContent === type));
    draw();
  }, { 'aria-pressed': String(type === filter.type) })));
  let books = { accounts: [], categories: [], entries: [] };

  function draw() {
    const words = filter.query.trim().toLowerCase();
    const found = books.entries.filter((entry) => (filter.type === 'All' || entry.type === filter.type)
      && [entry.name, entry.category && categoryName(books.categories, entry.category), books.accounts.find(({ key }) => key === entry.account)?.name, formatAmount(entry.amount)]
        .join(' ').toLowerCase().includes(words));
    // ponytail: every day is drawn at once; draw a month at a time if years of entries make it slow.
    list.replaceChildren(...[...Map.groupBy(found, ({ date }) => date)].map(([date, onDay]) => {
      const out = sumMoney(onDay.filter(({ type }) => type === 'Spending').map(({ amount }) => amount));
      return el('section', {}, headed(dayLabel(date, localDate()), out ? `${formatAmount(out)} out` : ''),
        moneyList(onDay.map((entry) => entryRow(entry, books))));
    }));
    if (!found.length) list.replaceChildren(note(books.entries.length ? 'Nothing matches. Try a shop, a category, an account or an amount.' : 'Nothing yet.'));
  }

  return {
    element: el('div', {}, el('label', { className: 'field' }, 'Search', search), types, list),
    show({ records }) {
      books = booksOf(records);
      draw();
    },
  };
}

const takenName = (records, name, own) => {
  const taken = accountsOf(records).some((account) => account.key !== own && account.name.toLowerCase() === name.toLowerCase());
  return taken ? 'That name is already used.' : '';
};

function accountForm(records, account) {
  const balance = account && balanceAt(records, account, localDate());
  const type = account?.type;
  formSheet({
    title: account ? 'Edit account' : 'Add an account',
    fields: [
      { label: 'Name', key: 'name', value: account?.name },
      ...(account ? [] : [{ label: 'Kind', key: 'type', value: EVERYDAY.id, options: ['everyday', 'savings', 'debt'].map((key) => [key, ACCOUNT_GROUPS[key]]) }]),
      { label: type === 'debt' ? 'What you owe now' : 'Balance now', key: 'balance', value: account ? Math.abs(balance) : '', isAmount: true },
      ...(account && type !== 'savings' ? [] : [{ label: 'Savings goal (optional)', key: 'goal', value: account?.goal ?? '', isAmount: true, isOptional: true }]),
    ],
    hint: account ? 'A new balance corrects the account. It doesn’t add spending.' : 'For a debt, type what you owe.',
    check: ({ name }) => (name.length > BALANCE_NAME_LIMIT ? `Use at most ${BALANCE_NAME_LIMIT} characters.` : takenName(records, name, account?.key)),
    submit: (values) => {
      const saved = account ?? { key: crypto.randomUUID(), type: values.type, first: false };
      const isOwed = saved.type === 'debt' || balance < 0;
      const goal = saved.type === 'savings' ? values.goal : null;
      const named = accountRecord({ key: saved.key, type: saved.type, name: values.name, goal, date: saved.record?.date ?? localDate() });
      const corrected = correctionRecord(records, saved, isOwed ? -values.balance : values.balance, thisMonth());
      return saveMoney(`${values.name} saved.`, [named, ...(account && values.balance === Math.abs(balance) ? [] : [corrected])]);
    },
  });
}

async function removeAccount(records, account) {
  if (!account.record) return say('This account has nothing to remove.');
  location.hash = '#/tracker/money/accounts';
  const amounts = records.filter(({ value, trackerId }) => trackerId === 'balance-amount' && value?.balance === account.key);
  await saveMoney(`${account.name} removed.`, [account.record, ...amounts].map((record) => ({ ...record, value: null, deleted: true })));
}

const accountsBlocks = ({ records }) => {
  const today = localDate();
  const accounts = accountsOf(records);
  const { have, owe, net } = worthOn(records, today);
  const change = sumMoney([net, -worthOn(records, lastMonthEnd()).net]);
  const group = (type) => {
    const own = accounts.filter((account) => account.type === type);
    const sum = Math.abs(sumMoney(own.map((account) => balanceAt(records, account, today))));
    return own.length ? el('section', {}, headed(ACCOUNT_GROUPS[type], formatAmount(sum)), moneyList(own.map(accountRow(records)))) : null;
  };
  return [
    ...latestReading('Net worth', formatAmount(net)),
    el('p', { className: 'muted' }, change ? `${moreOrLess(change)} than at the end of last month` : 'The same as at the end of last month'),
    small(`You have ${formatAmount(have)} and owe ${formatAmount(owe)}.`),
    group('everyday'), group('savings'),
    section('Investments', moneyList([investmentsRow(records)])),
    group('debt'),
    actions(button('Add an account', () => accountForm(records))),
  ];
};

const accountsPage = redrawn(accountsBlocks);

const goalBar = (balance, goal) => [
  el('div', { className: 'budget', 'aria-hidden': 'true' }, el('span', { className: 'done', style: `width: ${percent(Math.min(1, Math.max(0, balance / goal)))}` })),
  small(balance >= goal ? `The goal of ${formatAmount(goal)} is reached` : `${formatAmount(sumMoney([goal, -balance]))} to go, of ${formatAmount(goal)}`),
];

const accountView = (key) => redrawn(({ records }) => {
  const books = booksOf(records);
  const account = books.accounts.find((one) => one.key === key);
  if (!account) return [note('This account is gone.')];
  const today = localDate();
  const balance = balanceAt(records, account, today);
  const change = sumMoney([balance, -balanceAt(records, account, lastMonthEnd())]);
  const entries = books.entries.filter((entry) => entry.account === key || entry.to === key);
  return [
    el('h2', {}, account.name),
    ...latestReading(balance < 0 ? 'you owe' : 'now', formatAmount(Math.abs(balance))),
    el('p', { className: 'muted' }, change ? `${moreOrLess(balance < 0 ? -change : change)} than at the end of last month` : 'The same as at the end of last month'),
    ...(account.goal ? goalBar(balance, account.goal) : []),
    account.type !== 'investments' && actions(
      mainButton(account.type === 'debt' ? 'Pay some of it' : 'Transfer', () => entrySheet({ type: 'transfer', account: key })),
      button('Edit', () => accountForm(records, account))),
    account.type === 'investments' && actions(button('Edit', () => accountForm(records, account))),
    ...[...Map.groupBy(entries, ({ date }) => date)].map(([date, onDay]) =>
      el('section', {}, headed(dayLabel(date, today), ''), moneyList(onDay.map((entry) => entryRow(entry, books, key))))),
    !entries.length && note('Nothing in or out yet. Use Transfer to move money here.'),
    account.record && key !== EVERYDAY.id && !entries.length && actions(button('Remove this account', () => removeAccount(records, account))),
  ];
});

function categoryForm(records, category) {
  const month = thisMonth();
  formSheet({
    title: category ? 'Edit category' : 'Add a category',
    fields: [
      { label: 'Name', key: 'name', value: category?.name },
      { label: 'Limit a month (optional)', key: 'limit', value: category ? limitInForce(records, category.key, month) ?? '' : '', isAmount: true, isOptional: true },
    ],
    hint: 'Leave the limit empty to only follow it.',
    check: ({ name }) => (name.length > CATEGORY_NAME_LIMIT ? `Use at most ${CATEGORY_NAME_LIMIT} characters.`
      : planCategory(records, of(records, SPENDING), { key: category?.key, name }, localDate()).error ?? ''),
    submit: ({ name, limit }) => {
      const planned = planCategory(records, of(records, SPENDING), { key: category?.key, name }, localDate());
      const writes = [...planned.writes, ...planLimit(records, planned.key, month, limit)];
      return writes.length ? saveMoney(`${name} saved.`, writes) : undefined;
    },
  });
}

function monthLimitForm(records) {
  formSheet({
    title: 'The month’s limit',
    fields: [{ label: 'Limit for everything, bills included', key: 'limit', value: of(records, BUDGET).find(({ date }) => date === thisMonth())?.value ?? '', isAmount: true }],
    submit: async ({ limit }) => {
      await saveValue(BUDGET, thisMonth(), limit);
      dispatchEvent(new Event('redraw'));
    },
  });
}

const budgetBlocks = ({ settings, records }) => {
  const month = thisMonth();
  const moves = movements(records, localDate());
  const monthMoves = inMonth(moves, month);
  const categories = categoryList(records);
  const totals = categoryTotals(categories.map(({ key }) => key), monthMoves);
  const goals = accountsOf(records).filter(({ goal }) => goal);
  const categoryRow = ({ category: key, total: spent }) => {
    const category = categories.find((one) => one.key === key);
    const limit = limitInForce(records, key, month);
    const full = Math.max(limit ?? 0, spent, 1) * 1.15;
    return el('li', {},
      el('div', { className: 'latest' }, button(category.name, () => categoryForm(records, category), { className: 'open-name' }), el('span', { className: 'value' }, formatAmount(spent))),
      el('div', { className: 'budget', 'aria-hidden': 'true' },
        el('span', { className: 'done', style: `width: ${percent(spent / full)}` }),
        ...(limit ? [el('span', { className: 'limit', style: `left: ${percent(limit / full)}` })] : [])),
      small(limitStatement(spent, limit) || 'No limit set'));
  };
  return [
    ...(isOn(BUDGET, settings) ? [
      el('p', { className: 'statement' }, budgetOf(records, month).text || 'No limit set.'),
      small('Spending and paid bills are counted.'),
      actions(button('Change the month’s limit', () => monthLimitForm(records))),
    ] : []),
    ...(listed(SPENDING, settings, moves) ? [
      section('Categories', el('ul', { className: 'rows' }, ...totals.map(categoryRow))),
      small('Dark: spent this month. Upright line: your limit.'),
      actions(button('Add a category', () => categoryForm(records))),
    ] : []),
    listed(BILLS, settings, moves) && factList([['Paid bills', totalText(monthMoves.filter(({ kind }) => kind === BILLS.id))]]),
    goals.length > 0 && section('Savings goals', el('ul', { className: 'rows' }, ...goals.map((account) => {
      const balance = balanceAt(records, account, localDate());
      return el('li', {}, el('div', { className: 'latest' }, el('a', { className: 'open-name', href: `${ACCOUNT_HASH}${account.key}` }, account.name), el('span', { className: 'value' }, formatAmount(balance))), ...goalBar(balance, account.goal));
    }))),
  ];
};

const budgetView = redrawn(budgetBlocks);

function billsView(refresh) {
  const due = dueSection(BILLS, refresh);
  return {
    element: due.element,
    show: ({ records }) => due.show(records),
  };
}

function holdingForm(records, holding) {
  formSheet({
    title: holding ? 'Edit investment' : 'Add an investment',
    fields: [
      { label: 'Name', key: 'name', value: holding?.name },
      ...(holding ? [] : [
        { label: 'Units you own', key: 'units', isAmount: true },
        { label: 'Price of one unit', key: 'price', isAmount: true },
        { label: 'Paid in so far', key: 'paid', isAmount: true },
      ]),
    ],
    hint: holding ? '' : 'For something you already own. Nothing leaves an account.',
    submit: (values) => saveMoney(`${values.name} saved.`, [holding
      ? { ...holding.record, value: { ...holding.record.value, name: values.name } }
      : { id: crypto.randomUUID(), trackerId: HOLDING.id, date: localDate(), value: { ...values, pricedOn: localDate() } }]),
  });
}

function pricesForm(holdings) {
  formSheet({
    title: 'Update prices',
    actionText: 'Save prices',
    fields: holdings.map(({ id, name, price }) => ({ label: name, key: id, value: price, isAmount: true })),
    hint: 'The price of one unit, from your bank or broker.',
    submit: (values) => saveMoney('Prices saved.', holdings.map(({ id, record }) =>
      ({ ...record, value: { ...record.value, price: values[id], pricedOn: localDate() } }))),
  });
}

const gainText = ({ gain, paid }) => (paid ? `${moreOrLess(gain)} than you paid in, ${(Math.abs(gain) / paid * 100).toFixed(1)}%` : 'Nothing paid in yet');

function holdingSheet(records, holding) {
  formSheet({
    title: holding.name,
    actionText: 'Buy',
    fields: [],
    extra: [
      ...latestReading('now', formatAmount(holding.value)),
      factList([['Units', String(holding.units)], ['Price', formatAmount(holding.price)], ['Paid in', formatAmount(holding.paid)], ['Gain', signed(holding.gain)]]),
      small(`Price last updated ${dayLabel(holding.pricedOn, localDate())}. This only records it. Buy and sell in your own bank or broker first.`),
      actions(
        button('Sell', (event) => { event.target.closest('dialog').close(); tradeSheet(holding.id, -1); }, { disabled: holding.units <= 0 }),
        button('Edit', (event) => { event.target.closest('dialog').close(); holdingForm(records, holding); }),
        button('Remove', (event) => {
          event.target.closest('dialog').close();
          saveMoney(`${holding.name} removed.`, [{ ...holding.record, value: null, deleted: true }]);
        })),
    ],
    submit: () => tradeSheet(holding.id, 1),
  });
}

const investmentsBlocks = ({ records }) => {
  const holdings = holdingsOf(records);
  const balances = accountsOf(records).filter(({ type }) => type === 'investments');
  const invested = investedTotal(records);
  return [
    ...latestReading('in investments', formatAmount(invested)),
    holdings.length > 0 && el('p', { className: 'muted' }, gainText({ gain: sumMoney(holdings.map(({ gain }) => gain)), paid: sumMoney(holdings.map(({ paid }) => paid)) })),
    holdings.length > 0 && actions(mainButton('Update prices', () => pricesForm(holdings))),
    small('You enter the prices yourself.'),
    holdings.length > 0 && section('What you own', moneyList(holdings.map((holding) => {
      const share = invested ? holding.value / invested : 0;
      return moneyRow({
        symbol: 'invest', name: holding.name, open: () => holdingSheet(records, holding),
        detail: `${holding.units} at ${formatAmount(holding.price)} · ${(share * 100).toFixed(1)}% of the total`,
        value: formatAmount(holding.value),
        extra: [el('span', { className: 'share', 'aria-hidden': 'true' }, el('i', { style: `width: ${percent(share)}` }))],
      });
    }))),
    balances.length > 0 && section('Typed balances', moneyList(balances.map(accountRow(records)))),
    !holdings.length && !balances.length && note('Nothing yet.'),
    actions(button('Add an investment', () => holdingForm(records))),
  ];
};

const investmentsPage = redrawn(investmentsBlocks);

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
  const { thisMonth: current, lastMonth } = sameDayComparison(moves, today);
  return [el('h2', {}, 'Money out by the same day'), factList([range(current), range(lastMonth)])];
}

function categoryBlock(categories, moves, today) {
  const rows = usualCategories(categories.map(({ key }) => key), moves, today);
  let content;
  if (!rows) content = note(`This needs ${USUAL_MONTHS_MINIMUM} full months with spending.`);
  else if (!rows.length) content = note('No usual categories yet.');
  else content = factList(rows.map((row) => [categoryName(categories, row.category), amountText(row.total)]));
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

function monthsBlock(moves, today) {
  const rows = recentMonths(moves, today).reverse().map(({ month, moves: found }) => ({
    name: monthName(month).split(' ')[0].slice(0, 3),
    came: total(found.filter(({ kind }) => kind === INCOME.id)),
    went: total(moneyOut(found)),
  }));
  if (!rows.length) return [el('h2', {}, 'In and out by month'), note('Nothing logged yet.')];
  const highest = Math.max(...rows.flatMap(({ came, went }) => [came, went]), 1);
  const bar = (amount, className) => el('i', { className, style: `height: ${(amount / highest) * 7}rem` });
  const label = rows.map(({ name, came, went }) => `${name}: ${formatAmount(came)} in, ${formatAmount(went)} out`).join('. ');
  return [
    el('h2', {}, 'In and out by month'),
    el('div', { className: 'flows', role: 'img', 'aria-label': label }, ...rows.map(({ name, came, went }) =>
      el('span', {}, el('b', {}, bar(came, 'in'), bar(went, 'out')), name, el('small', {}, formatAmount(sumMoney([came, -went])))))),
    el('p', { className: 'flow-key small muted' }, el('span', {}, el('i', { className: 'in' }), 'Came in'),
      el('span', {}, el('i', { className: 'out' }), 'Went out'), el('span', {}, 'Number: kept')),
  ];
}

const patterns = redrawn(({ settings, records }) => {
  const today = localDate();
  const moves = movements(records, today);
  return [
    ...usualMonthBlock(moves, today),
    ...monthsBlock(moves, today),
    ...(listed(SPENDING, settings, moves) ? [...weekdayBlock(moves, today), ...categoryBlock(categoryList(records), moves, today)] : []),
    ...sameDayBlock(moves, today),
  ];
});

const MONTHS_CHARTED = 6;

function worthChart(records, today) {
  const ends = Array.from({ length: MONTHS_CHARTED }, (_, index) => shiftDay(addMonths(thisMonth(), index - MONTHS_CHARTED + 1), -1));
  const line = [...ends, today].map((date) => ({ date, value: worthOn(records, date).net }));
  return [
    dotPlot({ label: `Net worth over ${MONTHS_CHARTED} months, ${formatAmount(line.at(-1).value)} today`, points: [line.at(-1)], lines: [line], from: ends[0], to: today, size: wholeCardPlot() }),
    small('Net worth at the end of each month, and today.'),
  ];
}

function widePage(refresh) {
  const bills = dueSection(BILLS, refresh, 'Bills');
  const history = historyView();
  const historyCard = section('History', history.element);
  return (data) => {
    const { settings, records } = data;
    const today = localDate();
    const moves = movements(records, today);
    const monthMoves = inMonth(moves, thisMonth());
    const cameIn = monthMoves.filter(({ kind }) => kind === INCOME.id);
    const out = moneyOut(monthMoves);
    const hasBills = isOn(BILLS, settings);
    if (hasBills) bills.show(records);
    history.show(data);
    const [firstOfAccounts, ...accounts] = accountsBlocks(data).filter(Boolean);
    return {
      main: [
        section('This month', ...latestReading('Kept', formatAmount(sumMoney([total(cameIn), -total(out)]))),
          factList([['Came in', totalText(cameIn)], ['Went out', totalText(out)]])),
        ...(hasBills ? [bills.element] : [section('Same day last month', ...sameDayBlock(moves, today).slice(1))]),
        whole(el('section', {}, el('h2', {}, 'Accounts'), firstOfAccounts, ...accounts.filter((node) => node.tagName !== 'SECTION'),
          ...(records.length ? worthChart(records, today) : []),
          el('div', { className: 'side-by-side' }, ...accounts.filter((node) => node.tagName === 'SECTION')))),
        section('Budget', ...budgetBlocks(data).filter(Boolean)),
        section('Investments', ...investmentsBlocks(data).filter(Boolean)),
        el('section', {}, ...monthsBlock(moves, today)),
        section('What is usual', ...[usualMonthBlock(moves, today), categoryBlock(categoryList(records), moves, today), sameDayBlock(moves, today)]
          .flat().map((node) => (node.tagName === 'H2' ? el('h3', {}, node.textContent) : node))),
        ...(listed(SPENDING, settings, moves) ? [el('section', {}, ...weekdayBlock(moves, today))] : []),
      ],
      side: [historyCard],
    };
  };
}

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
  wide: widePage,
  pages: [
    page('', 'Overview', overview),
    page('history', 'History', historyView),
    page('accounts', 'Accounts', accountsPage),
    page('budget', 'Budget', budgetView, (settings) => [BUDGET, SPENDING].some((tracker) => isOn(tracker, settings)),
      'Budget and Spending are off.'),
    page('bills', 'Bills', billsView, (settings) => isOn(BILLS, settings), 'Bills and subscriptions is off.'),
    page('investments', 'Investments', investmentsPage),
    page('patterns', 'Patterns', patterns),
    { path: 'account', backPath: 'accounts', itemView: (key, refresh) => accountView(key)(refresh) },
  ],
};
