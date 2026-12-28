const LEVELS = ['Low', 'Okay', 'High'];
const HOURS = { type: 'number', min: 0, max: 24, step: 0.5, usePrevious: true };

const DUE = { type: 'due', multiple: true, phrase: 'task' };
const MONTHLY = { type: 'monthly', min: 0, maxDecimals: 2 };

export const TRACKERS = [
  { id: 'mood', domain: 'Self', label: 'Mood', type: 'choice', options: ['Low', 'Flat', 'Okay', 'Good', 'Great'], defaultOn: true, detailsId: 'mood-details', role: 'follows', counted: ['Good', 'Great'] },
  { id: 'energy', domain: 'Self', label: 'Energy', type: 'choice', options: LEVELS, detailsId: 'energy-details', role: 'follows', counted: ['High'] },
  { id: 'stress', domain: 'Self', label: 'Stress', type: 'choice', options: LEVELS, detailsId: 'stress-details', role: 'follows', counted: ['High'] },
  { id: 'meditation', domain: 'Self', label: 'Meditation', type: 'done', role: 'did' },
  { id: 'custom-habit', domain: 'Self', label: 'Habits', type: 'done', timesId: 'habit-done', role: 'did' },
  { id: 'journal', domain: 'Self', label: 'Journal', type: 'note', multiple: true, role: 'did' },
  { id: 'sleep', domain: 'Body', label: 'Sleep', unit: 'hours', ...HOURS, start: 7, timesId: 'sleep-times', defaultOn: true, role: 'follows' },
  { id: 'weight', domain: 'Body', label: 'Weight', type: 'number', min: 0, aboveMin: true, role: 'follows' },
  { id: 'training', domain: 'Body', label: 'Training', type: 'done', doneLabel: 'Trained', defaultOn: true, role: 'did' },
  { id: 'food', domain: 'Body', label: 'Food', type: 'choice', options: ['Home-cooked', 'Ate out', 'Mixed'], role: 'did', counted: ['Home-cooked'] },
  { id: 'water', domain: 'Body', label: 'Water', unit: 'glasses', type: 'number', min: 0, integer: true, step: 1, start: 1, role: 'did' },
  { id: 'fasting', domain: 'Body', label: 'Fasting', type: 'done', timesId: 'fast-times', role: 'did' },
  { id: 'symptoms', domain: 'Body', label: 'Symptoms', type: 'multi', options: ['Headache', 'Fatigue', 'Pain', 'Stomach', 'Cold or flu', 'Allergy', 'Other'], role: 'follows' },
  { id: 'medication', domain: 'Body', label: 'Medication', type: 'done', doneLabel: 'Taken', role: 'did' },
  { id: 'checkups', domain: 'Body', label: 'Checkups', ...DUE, lead: 14, hasNote: true, hasCost: true, costCategory: 'Health' },
  { id: 'people', domain: 'People', label: 'Time with people', type: 'multi', options: ['Family', 'Friends', 'Partner', 'Community'], defaultOn: true, namesId: 'people-details', role: 'did' },
  { id: 'catch-ups', domain: 'People', label: 'Catch-ups', ...DUE, lead: 3, phrase: 'catchUp', hasPeople: true, noRepeat: true },
  { id: 'important-dates', domain: 'People', label: 'Important dates', ...DUE, lead: 7, phrase: 'anniversary', yearly: true, hasPeople: true },
  { id: 'work', domain: 'Work and Money', label: 'Work hours', unit: 'hours', ...HOURS, start: 8, role: 'did' },
  { id: 'spending', domain: 'Work and Money', label: 'Spending', type: 'amount', multiple: true, categories: ['Food', 'Transport', 'Home', 'Health', 'Fun', 'Other'], defaultOn: true, role: 'did', blankIsZero: true },
  { id: 'income', domain: 'Work and Money', label: 'Income', type: 'amount', multiple: true },
  { id: 'budget', domain: 'Work and Money', label: 'Budget', ...MONTHLY, limit: true },
  { id: 'bills', domain: 'Work and Money', label: 'Bills and subscriptions', ...DUE, lead: 7, phrase: 'bill', hasAmount: true, fromDueDate: true, doneLabel: 'Paid', defaultOn: true },
  { id: 'debt', domain: 'Work and Money', label: 'Debt', ...MONTHLY },
  { id: 'savings', domain: 'Work and Money', label: 'Savings', ...MONTHLY },
  { id: 'investments', domain: 'Work and Money', label: 'Investments', ...MONTHLY },
  { id: 'cleaning', domain: 'Environment', label: 'Cleaning', ...DUE, lead: 1 },
  { id: 'home-maintenance', domain: 'Environment', label: 'Home maintenance', ...DUE, lead: 7, hasNote: true, hasCost: true, costCategory: 'Home' },
  { id: 'expirations', domain: 'Environment', label: 'Expirations', ...DUE, lead: 14, phrase: 'expiry' },
  { id: 'spiritual', domain: 'Meaning', label: 'Spiritual practice', type: 'done', role: 'did' },
  { id: 'helping', domain: 'Meaning', label: 'Helping others', type: 'done', role: 'did' },
  { id: 'hobbies', domain: 'Experience', label: 'Hobbies and creative work', type: 'done', timesId: 'session', role: 'did' },
  { id: 'learning', domain: 'Experience', label: 'Learning', unit: 'minutes', type: 'number', min: 0, integer: true, timesId: 'session', role: 'did', blankIsZero: true },
  { id: 'leisure', domain: 'Experience', label: 'Leisure', type: 'multi', options: ['Reading', 'Watching', 'Games', 'Music', 'Outdoors', 'Rest'], role: 'did' },
];

export const DAY_DETAILS = { id: 'day-details', label: 'Day details', type: 'dayDetails', multiple: true };

export const DAY_TAG = { id: 'day-tag', label: 'Day tag', type: 'choice', options: ['Travel', 'Sick', 'Deadline', 'Event'] };

const pad = (number, width = 2) => String(number).padStart(width, '0');

export const localDate = (moment = new Date()) =>
  `${pad(moment.getFullYear(), 4)}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;

// Noon keeps a DST change from moving the result onto a neighbouring day.
const atNoon = (date, dayOffset = 0) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day + dayOffset, 12);
};

export const shiftDay = (date, days) => localDate(atNoon(date, days));

const weekdayDate = (date) => {
  const format = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const parts = Object.fromEntries(format.formatToParts(atNoon(date)).map(({ type, value }) => [type, value]));
  return `${parts.weekday} ${parts.day} ${parts.month}`;
};

export const dateLabel = (date, today) =>
  `${weekdayDate(date)}${date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`}`;

export function dayLabel(date, today) {
  if (date === today) return 'Today';
  if (date === shiftDay(today, -1)) return 'Yesterday';
  return dateLabel(date, today);
}

export const nearLabel = (date, today) => (date === shiftDay(today, 1) ? 'Tomorrow' : dayLabel(date, today));

export function dayHeading(date, today) {
  const label = dayLabel(date, today);
  return ['Today', 'Yesterday'].includes(label) ? `${label}, ${weekdayDate(date)}` : label;
}

const DECIMAL_COMMA = /^(\d*),(\d{1,2})$/;
const PLAIN_NUMBER = /^(\d+(\.\d*)?|\.\d+)$/;

const tooPrecise = (maxDecimals) => `Use at most ${maxDecimals} decimal places.`;

export function numberError(value, { min = 0, max = Infinity, integer = false, aboveMin = false, maxDecimals = Infinity } = {}) {
  if (!Number.isFinite(value)) return 'Enter a number.';
  if (integer && !Number.isInteger(value)) return 'Enter a whole number.';
  if (maxDecimals !== Infinity && Number(value.toFixed(maxDecimals)) !== value) return tooPrecise(maxDecimals);
  if (aboveMin && value <= min) return `Enter a number above ${min}.`;
  if (value < min || value > max) return `Enter a number from ${min} to ${max}.`;
  return undefined;
}

export function parseNumber(text, rules = {}) {
  const trimmed = text.trim();
  if (!trimmed) return { value: null };
  // A comma is read as a decimal mark only when it cannot be a thousands separator.
  const normalised = trimmed.replace(DECIMAL_COMMA, '$1.$2');
  if (!PLAIN_NUMBER.test(normalised)) return { error: 'Enter a number.' };
  // Counted on the text as well, so that trailing zeros such as 1.500 are still refused.
  if ((normalised.split('.')[1] ?? '').length > (rules.maxDecimals ?? Infinity)) return { error: tooPrecise(rules.maxDecimals) };
  const value = Number(normalised);
  const error = numberError(value, rules);
  return error ? { error } : { value };
}

export const AMOUNT_RULES = { aboveMin: true, maxDecimals: 2 };

export const amountOf = (value) => value.amount ?? value;

const toCents = (amount) => Math.round(amount * 100);

export const sumMoney = (amounts) => amounts.reduce((cents, amount) => cents + toCents(amount), 0) / 100;

const makeMoneyFormat = (currency) => new Intl.NumberFormat(undefined, {
  ...(currency && { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }),
  minimumFractionDigits: 2, maximumFractionDigits: 2, trailingZeroDisplay: 'stripIfInteger',
});

const numberFormat = makeMoneyFormat();
let moneyFormat = numberFormat;

export const setCurrency = (currency) => {
  moneyFormat = makeMoneyFormat(currency);
};

export const formatAmount = (amount) => moneyFormat.format(amount);
export const formatNumber = (number) => numberFormat.format(number);

export function stepValue({ step, start, min = 0, max = Infinity }, current, direction, previous) {
  if (current == null) return previous ?? start;
  const next = Math.round((current + direction * step) * 100) / 100;
  return Math.min(max, Math.max(min, next));
}

export function toggleOption(selected = [], option, options) {
  const next = options.filter((candidate) => selected.includes(candidate) !== (candidate === option));
  return next.length ? next : null;
}

// A changed value keeps what it was before the first change, so History can say it was corrected.
export function withWas(previous, record) {
  if (!previous || previous.deleted) return record;
  const was = previous.was ?? previous.value;
  return JSON.stringify(was) === JSON.stringify(record.value) ? record : { ...record, was };
}
