// The sheets that change money: one for spending, income and transfers, and short forms for the rest.
import { AMOUNT_RULES, localDate, dayLabel, parseNumber, formatAmount } from './trackers.js';
import { CATEGORY, categoryList } from './categories.js';
import { EVERYDAY, INVESTED, LEDGER_IDS, BALANCE, BALANCE_AMOUNT, BALANCE_TRACKERS, HOLDING, TRANSFER } from './balances.js';
import { accountsOf, holdingsOf } from './ledger.js';
import { el, button, field, saveWithUndo, saving, isRepeatTap, say } from './ui.js';
import { addPhotos, entriesOfTrackers, photosOf } from './store.js';
import { openSheet } from './sheet.js';
import { dateSheet } from './pickers.js';
import { icon, mainButton } from './trackerparts.js';

export const INCOME_KINDS = ['Salary', 'Interest', 'Gift', 'Refund', 'Other'];
export const MONEY_IDS = [...new Set([...LEDGER_IDS, 'budget', 'category-limit', CATEGORY.id, BALANCE.id, BALANCE_AMOUNT.id,
  EVERYDAY.id, ...BALANCE_TRACKERS.map(({ id }) => id), HOLDING.id])];

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'Backspace'];
const RECEIPT_FAILED = "The amount is saved, but the photo couldn't be kept.";
const TYPED = /^\d{0,7}(\.\d{0,2})?$/;
const KINDS = { spending: 'Spending', income: 'Income', [TRANSFER.id]: 'Transfer' };

export const redraw = () => dispatchEvent(new Event('redraw'));
export const loadMoney = () => entriesOfTrackers(MONEY_IDS);
export const saveMoney = (message, writes) =>
  saveWithUndo(message, saving(writes[0].trackerId, () => writes), loadMoney, redraw);

export const choiceList = (value, options) => {
  const select = el('select', {}, ...options.map(([key, name]) => el('option', { value: key }, name)));
  select.value = value;
  return select;
};

export const accountChoices = (records) => accountsOf(records)
  .filter(({ type }) => type !== 'investments')
  .map(({ key, name }) => [key, name]);

// A photo is only kept for a record that exists, so the entry is saved before it.
const keepReceipt = (id, photo) => addPhotos(id, [{ id: crypto.randomUUID(), createdAt: new Date().toISOString(), image: photo }])
  .catch((error) => {
    console.error(error);
    return false;
  });

// `entry` is one from entriesOf when it is changed; `photo` is a new receipt to keep with it.
export async function entrySheet({ type = 'spending', entry, account, photo } = {}) {
  const records = await loadMoney();
  const today = localDate();
  const old = entry?.record;
  const isBill = Boolean(entry?.bill);
  const isTrade = Boolean(entry?.trade);
  const accounts = accountChoices(records);
  const categories = categoryList(records).map(({ key, name }) => [key, name]);
  const isOwed = accountsOf(records).find(({ key }) => key === account)?.type === 'debt';
  const transferEnds = isOwed
    ? [EVERYDAY.id, account]
    : [account ?? EVERYDAY.id, accounts.find(([key]) => key !== (account ?? EVERYDAY.id))?.[0] ?? ''];
  const draft = {
    type: old ? (isBill ? 'spending' : old.trackerId) : type,
    typed: entry ? String(entry.amount) : '',
    date: entry?.date ?? today,
    name: old?.value.name ?? '',
    category: old?.value.category ?? '',
    kind: old?.value.kind ?? INCOME_KINDS[0],
    from: entry?.account ?? (old ? '' : type === TRANSFER.id ? transferEnds[0] : account ?? EVERYDAY.id),
    to: entry?.to ?? transferEnds[1],
  };

  const amount = el('output', { className: 'entry money-entry', 'aria-label': 'Amount' });
  const status = el('p', { className: 'small-note', role: 'status' });
  const choices = el('div', { className: 'two-fields' });
  const name = el('input', { type: 'text', maxLength: 60, autocomplete: 'off', value: draft.name });
  const nameField = field('', name);
  const dayButton = button('', () => dateSheet({ title: 'Day', start: draft.date, max: today }, (date) => {
    if (date) draft.date = date;
    draw();
  }), { 'aria-haspopup': 'dialog' });

  const select = (label, key, options) => {
    const control = choiceList(draft[key], options);
    control.onchange = () => { draft[key] = control.value; draw(); };
    return field(label, control);
  };
  const withNone = (options) => (old && !entry.account ? [['', 'No account'], ...options] : options);

  function fields() {
    if (isTrade) return [];
    if (draft.type === TRANSFER.id) return [select('From', 'from', accounts), select('To', 'to', accounts)];
    const account = select(draft.type === 'income' ? 'Paid into' : 'Paid from', 'from', withNone(accounts));
    if (isBill) return [account];
    if (draft.type === 'income') return [select('Kind', 'kind', INCOME_KINDS.map((kind) => [kind, kind])), account];
    return [select('Category', 'category', [['', 'Choose'], ...categories]), account];
  }

  const value = () => (draft.typed === '' ? { value: null } : parseNumber(draft.typed, AMOUNT_RULES));
  const problem = () => {
    if (value().error) return value().error;
    if (draft.type === TRANSFER.id && !isTrade && draft.from === draft.to) return 'Choose two different accounts.';
    if (draft.type === 'spending' && !isBill && !draft.category) return 'Choose a category.';
    return '';
  };
  const save = mainButton('Save', async () => {
    if (isRepeatTap('money save')) return;
    const typed = value().value;
    const id = old?.id ?? crypto.randomUUID();
    const before = entry && entry.amount !== typed ? entry.amount : old?.value.before;
    const written = name.value.trim();
    let changed;
    if (isBill) changed = { ...old.value, paid: typed, account: draft.from || undefined };
    else if (draft.type === TRANSFER.id) {
      const names = new Map(accounts);
      changed = isTrade ? { ...old.value, name: written || old.value.name }
        : { amount: typed, from: draft.from, to: draft.to, name: written || `To ${names.get(draft.to)}`, before };
    } else {
      changed = {
        amount: typed, account: draft.from || undefined, name: written || undefined, before,
        ...(draft.type === 'income' ? { kind: draft.kind } : { category: draft.category }),
      };
    }
    const record = { id, trackerId: old?.trackerId ?? draft.type, date: old && isBill ? old.date : draft.date, value: changed };
    if (isBill) record.value.doneOn = draft.date;
    dialog.close();
    const isSaved = await saveMoney(`${formatAmount(typed)} saved.`, [record]);
    if (photo && isSaved && !await keepReceipt(id, photo)) say(RECEIPT_FAILED);
  });

  const remove = () => {
    dialog.close();
    // A paid bill goes back to counting nothing; the bill itself and its next date stay.
    const { paid, account: from, ...bill } = isBill ? old.value : {};
    saveMoney('Removed.', [isBill ? { ...old, value: { ...bill, skipped: true } } : { ...old, value: null, deleted: true }]);
  };

  function draw() {
    amount.value = draft.typed;
    dayButton.textContent = dayLabel(draft.date, today);
    nameField.firstChild.textContent = draft.type === 'spending' ? 'Where (optional)' : 'Name (optional)';
    status.textContent = problem() || (isTrade ? 'Units were bought or sold. Remove it to change the amount.' : draft.typed ? '' : 'Type the amount.');
    save.disabled = Boolean(problem()) || value().value === null;
  }

  const press = (key) => {
    if (isTrade) return;
    const typed = key === 'Backspace' ? draft.typed.slice(0, -1) : draft.typed + key;
    if (!TYPED.test(typed)) return;
    draft.typed = typed;
    draw();
  };
  const keypad = el('div', { className: 'keypad short-keys', hidden: isTrade }, ...KEYS.map((key) => {
    const control = button(key === 'Backspace' ? '' : key, () => press(key),
      key === 'Backspace' ? { 'aria-label': 'Delete the last digit' } : {});
    if (key === 'Backspace') control.append(icon('erase'));
    return control;
  }));

  const kinds = el('div', { className: 'switch', role: 'group', 'aria-label': 'Kind', hidden: Boolean(old) });
  kinds.append(...Object.entries(KINDS).map(([key, label]) => button(label, () => {
    draft.type = key;
    if (key === TRANSFER.id) [draft.from, draft.to] = transferEnds;
    choices.replaceChildren(...fields());
    for (const other of kinds.children) other.setAttribute('aria-pressed', String(other.textContent === label));
    draw();
  }, { 'aria-pressed': String(draft.type === key) })));

  const receipts = old ? await photosOf(old.id) : [];
  const images = [...receipts.map(({ image }) => image), ...(photo ? [photo] : [])];
  const kept = images.map((image) => {
    const url = URL.createObjectURL(image);
    return el('img', { src: url, className: 'own-photo', alt: 'Receipt', onload: () => URL.revokeObjectURL(url) });
  });

  const line = el('p', { className: 'reading entry-line', tabIndex: -1 }, amount);
  choices.replaceChildren(...fields());
  const dialog = openSheet({
    title: entry ? entry.name : 'Add money',
    content: [el('span', { className: 'when' }, dayButton), kinds, line, status, keypad, choices, nameField,
      ...(kept.length ? [el('details', { className: 'fold', open: Boolean(photo) }, el('summary', {}, 'Photo'), ...kept)] : [])],
    actions: [save, button('Close', () => dialog.close()), ...(old ? [button('Remove', remove)] : [])],
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.target.matches('input, select')) {
      if (event.key === 'Enter') save.click();
    } else if (KEYS.includes(event.key)) {
      event.preventDefault();
      press(event.key);
    } else if (event.key === 'Enter' && event.target.tagName !== 'BUTTON') save.click();
  });
  draw();
  line.focus();
}

// fields: { label, key, value, options, isAmount, isOptional }. submit gets the parsed values.
export function formSheet({ title, fields, hint = '', actionText = 'Save', check = () => '', submit, extra = [] }) {
  const controls = fields.map(({ value = '', options, isAmount }) => (options
    ? choiceList(value, options)
    : el('input', { type: 'text', autocomplete: 'off', value, ...(isAmount ? { inputMode: 'decimal' } : { maxLength: 40 }) })));
  const status = el('p', { className: 'small-note form-remark', role: 'status' }, hint);
  const read = () => {
    const values = {};
    for (const [index, { key, label, isAmount, isOptional }] of fields.entries()) {
      const text = controls[index].value.trim();
      if (!text) {
        if (!isOptional) return { problem: `Fill in ${label.toLowerCase()}.` };
        values[key] = null;
      } else if (isAmount) {
        const { value, error } = parseNumber(text, { aboveMin: false, maxDecimals: 4 });
        if (error) return { problem: `${label}: ${error}` };
        values[key] = value;
      } else values[key] = text;
    }
    return { values, problem: check(values) };
  };
  const form = el('form', { noValidate: true }, ...fields.map(({ label }, index) => field(label, controls[index])), status);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const { values, problem } = read();
    status.textContent = problem || hint;
    if (problem || isRepeatTap(title)) return;
    dialog.close();
    await submit(values);
  };
  const dialog = openSheet({
    title,
    content: [form, ...extra],
    actions: [mainButton(actionText, () => form.requestSubmit()), button('Close', () => dialog.close())],
  });
  return dialog;
}

export const paidInto = (records, value = EVERYDAY.id) =>
  ({ label: 'Account', key: 'account', value, options: accountChoices(records) });

export async function tradeSheet(id, direction) {
  const records = await loadMoney();
  const holding = holdingsOf(records).find((other) => other.id === id);
  if (!holding) return;
  const isBuying = direction > 0;
  const amountFrom = ({ units, price }) => Math.round(units * price * 100) / 100;
  formSheet({
    title: `${isBuying ? 'Buy' : 'Sell'} ${holding.name}`,
    fields: [
      { label: 'Units', key: 'units', isAmount: true },
      { label: 'Price of one unit', key: 'price', value: holding.price, isAmount: true },
      { ...paidInto(records), label: isBuying ? 'Paid from' : 'Paid into' },
    ],
    hint: isBuying ? 'It moves money out of the account. It isn’t spending.' : `You own ${holding.units}.`,
    check: (values) => {
      if (!amountFrom(values)) return 'Type an amount above 0.';
      return !isBuying && values.units > holding.units ? `You own ${holding.units}, so you can’t sell more.` : '';
    },
    submit: (values) => {
      const today = localDate();
      const [from, to] = isBuying ? [values.account, INVESTED] : [INVESTED, values.account];
      const amount = amountFrom(values);
      return saveMoney(`${isBuying ? 'Bought' : 'Sold'} for ${formatAmount(amount)}.`, [
        {
          id: crypto.randomUUID(), trackerId: TRANSFER.id, date: today,
          value: { amount, from, to, name: `${isBuying ? 'Bought' : 'Sold'} ${holding.name}`, holding: id, units: direction * values.units },
        },
        { ...holding.record, value: { ...holding.record.value, price: values.price, pricedOn: today } },
      ]);
    },
  });
}

