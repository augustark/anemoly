import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRACKERS, AMOUNT_RULES, localDate, shiftDay, dayLabel, dayHeading, parseNumber, sumMoney, stepValue, toggleOption,
} from '../app/trackers.js';

process.env.TZ = 'Europe/London';

const tracker = (id) => TRACKERS.find((candidate) => candidate.id === id);

test('local date near midnight', () => {
  assert.equal(localDate(new Date(2026, 11, 31, 23, 59, 59)), '2026-12-31');
  assert.equal(localDate(new Date(2027, 0, 1, 0, 0, 1)), '2027-01-01');
  assert.equal(localDate(new Date(2026, 5, 15, 0, 30)), '2026-06-15');
});

test('day shifting across month, year, leap day and DST', () => {
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDay('2027-01-01', -1), '2026-12-31');
  assert.equal(shiftDay('2028-02-28', 1), '2028-02-29');
  assert.equal(shiftDay('2027-03-01', -1), '2027-02-28');
  assert.equal(shiftDay('2027-03-28', 1), '2027-03-29');
  assert.equal(shiftDay('2027-03-29', -1), '2027-03-28');
  assert.equal(shiftDay('2027-10-31', 1), '2027-11-01');
});

test('day label', () => {
  assert.equal(dayLabel('2026-12-26', '2026-12-26'), 'Today');
  assert.equal(dayLabel('2026-12-31', '2027-01-01'), 'Yesterday');
  assert.equal(dayLabel('2026-12-24', '2026-12-26'), 'Thu 24 Dec');
  assert.equal(dayLabel('2026-12-24', '2027-01-05'), 'Thu 24 Dec 2026');
});

test('day heading dates today and yesterday', () => {
  assert.equal(dayHeading('2027-01-01', '2027-01-01'), 'Today, Fri 1 Jan');
  assert.equal(dayHeading('2026-12-31', '2027-01-01'), 'Yesterday, Thu 31 Dec');
  assert.equal(dayHeading('2026-12-24', '2027-01-01'), 'Thu 24 Dec 2026');
});

test('number parsing', () => {
  const sleep = tracker('sleep');
  assert.deepEqual(parseNumber('  ', sleep), { value: null });
  assert.deepEqual(parseNumber('7.5', sleep), { value: 7.5 });
  assert.deepEqual(parseNumber('7,5', sleep), { value: 7.5 });
  assert.deepEqual(parseNumber('0', sleep), { value: 0 });
  assert.deepEqual(parseNumber('24', sleep), { value: 24 });
  for (const bad of ['24.5', '-1', 'abc', '1e3', '0x10', 'Infinity', '.']) assert.ok(parseNumber(bad, sleep).error, bad);
  assert.ok(parseNumber('2.5', tracker('water')).error);
  assert.ok(parseNumber('0', tracker('weight')).error);
  assert.deepEqual(parseNumber('72.35', tracker('weight')), { value: 72.35 });
  assert.ok(parseNumber('1,000', AMOUNT_RULES).error);
  assert.ok(parseNumber('0', AMOUNT_RULES).error);
  assert.ok(parseNumber('1.005', AMOUNT_RULES).error);
});

test('money totals have no floating point noise', () => {
  assert.equal(sumMoney([0.1, 0.2]), 0.3);
  assert.equal(sumMoney([19.99, 0.01, 1.1, 2.2]), 23.3);
  assert.equal(sumMoney([]), 0);
});

test('stepping', () => {
  const sleep = tracker('sleep');
  assert.equal(stepValue(sleep, null, 1, undefined), 7);
  assert.equal(stepValue(sleep, null, -1, 6.5), 6.5);
  assert.equal(stepValue(tracker('work'), null, 1, undefined), 8);
  assert.equal(stepValue(tracker('water'), null, -1, undefined), 1);
  assert.equal(stepValue(sleep, 24, 1), 24);
  assert.equal(stepValue(sleep, 0, -1), 0);
  assert.equal(stepValue(sleep, 7, 1), 7.5);
});

test('multi-select keeps registry order and empties to null', () => {
  const options = ['Family', 'Friends'];
  assert.deepEqual(toggleOption(['Friends'], 'Family', options), ['Family', 'Friends']);
  assert.equal(toggleOption(['Friends'], 'Friends', options), null);
});

test('registry', () => {
  assert.equal(TRACKERS.length, 34);
  assert.equal(new Set(TRACKERS.map(({ id }) => id)).size, 34);
  assert.deepEqual(TRACKERS.filter(({ defaultOn }) => defaultOn).map(({ id }) => id), ['mood', 'sleep', 'training', 'people', 'spending', 'bills']);
});
