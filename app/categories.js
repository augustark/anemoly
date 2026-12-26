import { TRACKERS, formatAmount, sumMoney } from './trackers.js';

export const CATEGORY = { id: 'category', label: 'Category', type: 'category', multiple: true };
export const CATEGORY_LIMIT = { id: 'category-limit', label: 'Category limit', type: 'categoryLimit', multiple: true };
export const CATEGORY_NAME_LIMIT = 40;
// Longer than a name: a key that was taken carries a number after it.
export const CATEGORY_KEY_LIMIT = 50;

const BUILT_IN = TRACKERS.find(({ id }) => id === 'spending').categories;

// Encoded so that a name with a slash cannot make an id that looks like a one-a-day reading.
export const categoryId = (key) => `category-${encodeURIComponent(key)}`;
export const limitId = (month, key) => `${month}-limit-${encodeURIComponent(key)}`;

const live = (records, trackerId) => records.filter((record) => record.trackerId === trackerId && !record.deleted);

// Spending stores the key, which never changes; only the shown name does.
export function categoryList(records) {
  const saved = new Map(live(records, CATEGORY.id).map((record) => [record.value.key, record]));
  const added = [...saved.values()]
    .filter(({ value }) => !BUILT_IN.includes(value.key))
    .sort((a, b) => a.date.localeCompare(b.date) || a.value.name.localeCompare(b.value.name))
    .map(({ value }) => value.key);
  const spentIn = live(records, 'spending').map(({ value }) => value.category);
  return [...new Set([...BUILT_IN, ...added, ...spentIn])].map((key) => ({ key, name: saved.get(key)?.value.name ?? key }));
}

export const categoryName = (categories, key) => categories.find((category) => category.key === key)?.name ?? key;

function unusedKey(name, categories) {
  const used = new Set(categories.map(({ key }) => key));
  let key = name;
  for (let number = 2; used.has(key); number += 1) key = `${name} ${number}`;
  return key;
}

// Without a key this adds a category; with one it renames that category.
export function planCategory(records, spending, { key, name }, today) {
  const categories = categoryList([...records, ...spending]);
  const trimmed = name.trim();
  if (key !== undefined && [name, trimmed].includes(categoryName(categories, key))) return { key, writes: [] };
  if (!trimmed) return { error: 'Enter a name.' };
  if (trimmed.length > CATEGORY_NAME_LIMIT) return { error: `Use at most ${CATEGORY_NAME_LIMIT} characters.` };
  const taken = categories.find((other) => other.key !== key && other.name.toLowerCase() === trimmed.toLowerCase());
  if (taken) return { error: `There is already a category called ${taken.name}.` };
  const saved = key ?? unusedKey(trimmed, categories);
  const id = categoryId(saved);
  const date = live(records, CATEGORY.id).find((record) => record.id === id)?.date ?? today;
  return { key: saved, writes: [{ id, trackerId: CATEGORY.id, date, value: { key: saved, name: trimmed } }] };
}

// A record without a limit ends the one carried over from an earlier month.
export const limitInForce = (records, key, month) => live(records, CATEGORY_LIMIT.id)
  .filter(({ date, value }) => value.category === key && date <= month)
  .sort((a, b) => b.date.localeCompare(a.date))[0]?.value.limit ?? null;

export function planLimit(records, key, month, limit) {
  if (limitInForce(records, key, month) === limit) return [];
  const value = { category: key, ...(limit !== null && { limit }) };
  return [{ id: limitId(month, key), trackerId: CATEGORY_LIMIT.id, date: month, value }];
}

export function limitStatement(spent, limit) {
  if (limit === null) return '';
  const left = sumMoney([limit, -spent]);
  return `${left < 0 ? `${formatAmount(-left)} over the limit` : `${formatAmount(left)} left`} of ${formatAmount(limit)}`;
}
