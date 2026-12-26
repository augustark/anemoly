import test from 'node:test';
import assert from 'node:assert/strict';
import { categoryList, categoryName, planCategory, planLimit, limitInForce, limitStatement } from '../app/categories.js';
import { movements, categoryTotals } from '../app/money.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

const TODAY = '2026-12-26';
const AT = '2026-12-26T10:00:00.000Z';
const BUILT_IN = ['Food', 'Transport', 'Home', 'Health', 'Fun', 'Other'];

const spend = (category, amount = 1) =>
  ({ id: encodeURIComponent(category), trackerId: 'spending', date: TODAY, value: { amount, category }, editedAt: AT });
const saved = (records, change, today = TODAY, spending = []) => {
  const { writes, error } = planCategory(records, spending, change, today);
  assert.equal(error, undefined);
  const ids = new Set(writes.map(({ id }) => id));
  return [...records.filter(({ id }) => !ids.has(id)), ...writes.map((write) => ({ ...write, editedAt: AT }))];
};
const names = (records) => categoryList(records).map(({ name }) => name);
const keys = (records) => categoryList(records).map(({ key }) => key);
const restored = (...entries) => parseBackup(JSON.stringify(buildBackup({ entries, settings: [] })));

test('a rename keeps past spending together under the new name', () => {
  const spending = [spend('Food', 0.1), spend('Food', 0.2)];
  const records = saved([], { key: 'Food', name: ' Groceries ' }, TODAY, spending);
  const categories = categoryList([...records, ...spending]);
  assert.equal(categoryName(categories, 'Food'), 'Groceries');
  assert.deepEqual(categoryTotals(['Food'], movements(spending, TODAY)), [{ category: 'Food', total: 0.3 }]);
  assert.deepEqual(names(saved(records, { key: 'Food', name: 'Food' })), BUILT_IN);
  assert.deepEqual(planCategory(records, spending, { key: 'Food', name: 'Groceries' }, TODAY).writes, []);
});

test('a new category that reuses an old name or key gets its own key', () => {
  const records = saved(saved([], { key: 'Food', name: 'Groceries' }), { name: 'Food' });
  assert.deepEqual(categoryList(records).filter(({ key }) => key.startsWith('Food')),
    [{ key: 'Food', name: 'Groceries' }, { key: 'Food 2', name: 'Food' }]);
  const spending = [spend('Pets')];
  const renamed = saved([], { key: 'Pets', name: 'Animals' }, TODAY, spending);
  assert.equal(planCategory(renamed, spending, { name: 'Pets' }, TODAY).key, 'Pets 2');
});

test('a name already shown is refused, ignoring case', () => {
  const refused = (change, spending = []) => planCategory([], spending, change, TODAY).error;
  assert.equal(refused({ name: 'food' }), 'There is already a category called Food.');
  assert.equal(refused({ key: 'Fun', name: ' HOME' }), 'There is already a category called Home.');
  assert.equal(refused({ name: 'pets' }, [spend('Pets')]), 'There is already a category called Pets.');
  assert.equal(refused({ name: '  ' }), 'Enter a name.');
  assert.equal(refused({ name: 'x'.repeat(41) }), 'Use at most 40 characters.');
  assert.equal(refused({ key: 'Fun', name: 'fun' }), undefined);
});

test('built-ins come first, then added ones by date and name, then those only in records', () => {
  const spending = [spend('Old')];
  let records = saved([], { name: 'Zoo' }, '2026-12-01');
  records = saved(records, { name: 'Books' }, '2026-12-02');
  records = saved(records, { name: 'Art' }, '2026-12-02');
  records = saved(records, { key: 'Zoo', name: 'Zz' });
  records = saved(records, { key: 'Other', name: 'Misc' });
  assert.deepEqual(keys([...records, ...spending]), [...BUILT_IN, 'Zoo', 'Art', 'Books', 'Old']);
});

test('a limit carries over, is replaced, and is ended by an empty record', () => {
  let records = [];
  const set = (month, limit) => {
    const writes = planLimit(records, 'Food', month, limit);
    records = [...records.filter(({ id }) => !writes.some((write) => write.id === id)), ...writes];
    return writes.length;
  };
  assert.equal(set('2026-09-01', null), 0);
  set('2026-10-01', 300);
  assert.equal(set('2026-11-01', 300), 0);
  set('2026-11-01', 250);
  set('2026-12-01', null);
  const inForce = (month) => limitInForce(records, 'Food', month);
  assert.deepEqual(['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01', '2027-01-01'].map(inForce),
    [null, 300, 250, null, null]);
  assert.equal(limitInForce(records, 'Fun', '2026-12-01'), null);
});

test('limit statements are exact to the cent', () => {
  assert.equal(limitStatement(236, 300), '64 left of 300');
  assert.equal(limitStatement(336, 300), '36 over the limit of 300');
  assert.equal(limitStatement(0.3, 0.3), '0 left of 0.30');
  assert.equal(limitStatement(1, null), '');
});

test('both record types survive a backup, slashes included, and a backup without them still reads', () => {
  const records = saved([], { name: 'Kids/School' });
  const [limit] = planLimit([], 'Kids/School', '2026-12-01', 50.5);
  const [ended] = planLimit([{ ...limit }], 'Kids/School', '2027-01-01', null);
  const entries = [...records, { ...limit, editedAt: AT }, { ...ended, editedAt: AT }, spend('Kids/School')];
  assert.ok(entries.slice(0, 3).every(({ id }) => !id.includes('/')));
  assert.deepEqual(restored(...entries).entries, entries);
  assert.deepEqual(restored(spend('Food')).entries, [spend('Food')]);
});

test('damaged category records are refused', () => {
  const category = (value, id = `category-${value?.key}`) =>
    ({ id, trackerId: 'category', date: TODAY, value, editedAt: AT });
  const limit = (value, date = '2026-12-01', id = `${date}-limit-${value?.category}`) =>
    ({ id, trackerId: 'category-limit', date, value, editedAt: AT });
  const bad = [
    category(null), category({ key: 'A' }), category({ key: ' ', name: 'A' }), category({ key: 'A', name: ' ' }),
    category({ key: 'A', name: 'x'.repeat(41) }), category({ key: 'x'.repeat(51), name: 'A' }),
    category({ key: '\ud800', name: 'A' }), category({ key: 'A', name: 'A' }, 'category-B'),
    limit(null), limit({ category: '' }), limit({ category: 'A', limit: -1 }), limit({ category: 'A', limit: 1.005 }),
    limit({ category: 'A', limit: '5' }), limit({ category: 'A' }, '2026-12-02'),
    limit({ category: 'A' }, '2026-12-01', '2026-11-01-limit-A'), limit({ category: 'A' }, '2026-12-01', '2026-12-01-limit-B'),
  ];
  for (const entry of bad) assert.deepEqual(restored(entry), { error: DAMAGED }, JSON.stringify(entry));
});
