import test from 'node:test';
import assert from 'node:assert/strict';
import { weeklyAmounts, weeklyDays } from '../app/facts.js';
import { shiftDay } from '../app/trackers.js';
import { weekdayOf } from '../app/workout.js';

const TODAY = '2026-12-28'; // a Monday
const SATURDAY = 5;
const readings = (days, valueOf) => new Map(Array.from({ length: days }, (_, index) => shiftDay(TODAY, index - days + 1))
  .flatMap((date) => (valueOf(date) === undefined ? [] : [[date, valueOf(date)]])));

test('the weekly cycle names the weekday with the longest usual reading and counts the weeks it led', () => {
  const nights = readings(70, (date) => (weekdayOf(date) === SATURDAY ? 8 : 7));
  assert.deepEqual(weeklyAmounts(nights, TODAY), { values: [7, 7, 7, 7, 7, 8, 7], peak: SATURDAY, seen: 8 });
});

test('the weekly cycle waits for four weeks and three readings on each weekday', () => {
  assert.equal(weeklyAmounts(readings(20, () => 7), TODAY), null);
  assert.equal(weeklyAmounts(readings(70, (date) => (weekdayOf(date) === SATURDAY ? undefined : 7)), TODAY), null);
});

test('no weekday stands out on a tie', () => {
  assert.equal(weeklyAmounts(readings(70, () => 7), TODAY).peak, null);
  assert.equal(weeklyDays(readings(70, () => true), TODAY).peak, null);
});

test('weekday days are counted over the last eight weeks', () => {
  const fasts = readings(70, (date) => (weekdayOf(date) === SATURDAY ? true : undefined));
  assert.deepEqual(weeklyDays(fasts, TODAY), { values: [0, 0, 0, 0, 0, 8, 0], peak: SATURDAY, seen: 8 });
});
