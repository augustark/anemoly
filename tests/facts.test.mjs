import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKERS, shiftDay } from '../app/trackers.js';
import {
  readingsOf, monthDates, monthCounts, optionCounts, lastDate, usualWeekdays, usualValue, usualByWeekday, weekTotals,
  recentDates,
} from '../app/facts.js';

// A Saturday; the Monday of its week is 2026-12-21.
const TODAY = '2026-12-26';

const entry = (date, value = true, extra = {}) => ({ id: `${date}/x`, trackerId: 'x', date, value, ...extra });
const readings = (dates, value = true, today = TODAY) => readingsOf(dates.map((date) => entry(date, value)), 'x', today);
const daysAgo = (...counts) => counts.map((count) => shiftDay(TODAY, -count));

test('readings leave out deleted, future and other trackers, and sort by date', () => {
  const records = [
    entry('2026-12-25'),
    entry('2026-12-20'),
    entry('2026-12-24', null, { deleted: true }),
    entry('2026-12-27'),
    entry('2026-12-23', true, { trackerId: 'y' }),
  ];
  assert.deepEqual([...readingsOf(records, 'x', TODAY).keys()], ['2026-12-20', '2026-12-25']);
  assert.equal(lastDate(readingsOf(records, 'x', TODAY)), '2026-12-25');
  assert.equal(lastDate(readings([])), null);
});

test('month dates and counts cross month and year ends', () => {
  assert.equal(monthDates('2028-02-01').length, 29);
  assert.equal(monthDates('2026-12-01').at(-1), '2026-12-31');
  const logged = readings(['2026-11-30', '2026-12-01', '2026-12-31', '2027-01-01'], true, '2027-01-02');
  assert.deepEqual(monthCounts(logged, '2027-01-02'), { thisMonth: 1, lastMonth: 2 });
});

test('days per option count each day once', () => {
  const leisure = TRACKERS.find(({ id }) => id === 'leisure');
  const logged = readingsOf([entry('2026-12-01', ['Reading', 'Music']), entry('2026-11-30', ['Music'])], 'x', TODAY);
  const counts = optionCounts(leisure, logged, TODAY);
  assert.deepEqual(counts.find(({ option }) => option === 'Music'), { option: 'Music', thisMonth: 1, lastMonth: 1 });
  assert.deepEqual(counts.find(({ option }) => option === 'Games'), { option: 'Games', thisMonth: 0, lastMonth: 0 });
});

test('usual facts wait for four weeks since the first reading', () => {
  assert.equal(usualWeekdays(readings(daysAgo(27)), TODAY), null);
  assert.equal(usualByWeekday(readings(daysAgo(27)), TODAY), null);
  assert.equal(usualValue(readings(daysAgo(27), 3), TODAY), null);
  assert.deepEqual(usualWeekdays(readings(daysAgo(28)), TODAY), []);
  assert.equal(usualWeekdays(readings([]), TODAY), null);
});

test('a weekday is usual when logged on at least half its occurrences', () => {
  // Fridays: 2 of 4. Thursdays: 1 of 4. The first reading, 28 days back, is a Saturday: 1 of 4.
  assert.deepEqual(usualWeekdays(readings(daysAgo(28, 1, 8, 2)), TODAY), [4]);
});

test('usual days look only at the past eight full weeks, not today', () => {
  const old = daysAgo(57, 64, 71, 78, 85);
  assert.deepEqual(usualWeekdays(readings([...old, TODAY]), TODAY), []);
});

test('usual value is the median of logged days', () => {
  const logged = readingsOf([entry(shiftDay(TODAY, -28), 2), entry(shiftDay(TODAY, -2), 9), entry(shiftDay(TODAY, -1), 4)], 'x', TODAY);
  assert.equal(usualValue(logged, TODAY), 4);
});

test('usual hours average logged days only and need three for a weekday', () => {
  const records = [
    ...daysAgo(1, 15, 29).map((date, index) => entry(date, 6 + index)),
    ...daysAgo(2, 9).map((date) => entry(date, 8)),
  ];
  assert.deepEqual(usualByWeekday(readingsOf(records, 'x', TODAY), TODAY), [{ day: 4, average: 7 }]);
});

test('week totals run Monday to Sunday and a week without readings is a gap', () => {
  const logged = readingsOf([entry('2026-12-20', 3), entry('2026-12-21', 8), entry('2026-12-23', 7.5)], 'x', TODAY);
  assert.deepEqual(weekTotals(logged, TODAY), { thisWeek: 15.5, lastWeek: 3 });
  assert.deepEqual(weekTotals(readings(['2026-12-01'], 8), TODAY), { thisWeek: null, lastWeek: null });
  const acrossYears = readingsOf([entry('2026-12-28', 8), entry('2027-01-01', 8)], 'x', '2027-01-02');
  assert.equal(weekTotals(acrossYears, '2027-01-02').thisWeek, 16);
});

test('recent days are the last fourteen with a reading, newest first', () => {
  const recent = recentDates(readings(daysAgo(...Array.from({ length: 20 }, (_, index) => index * 3))));
  assert.equal(recent.length, 14);
  assert.deepEqual(recent.slice(0, 2), daysAgo(0, 3));
});
