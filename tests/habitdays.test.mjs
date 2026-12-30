import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HABIT, planHabit, planSkipHabit, planTapHabit, habitList, dayHabits, skipsOn, habitDoneId, habitSkipId,
} from '../app/habits.js';
import { parseBackup } from '../app/backup.js';

const TODAY = '2026-12-30';
const MONDAY = '2026-12-28';
const on = new Map();
const record = (writes) => writes.map((write) => ({ editedAt: '2026-12-30T01:00:00.000Z', ...write }));
const habit = record(planHabit([], on, { name: 'Walk', part: 'Day', days: [2, 0] }, TODAY, 'h').writes);

test('time of day and days are saved, and the defaults are left out', () => {
  assert.deepEqual(habit[0].value, { name: 'Walk', part: 'Day', days: [0, 2] });
  const plain = planHabit(habit, on, { id: 'h', name: 'Walk', part: 'Any time', days: [0, 1, 2, 3, 4, 5, 6] }, TODAY);
  assert.deepEqual(plain.writes[0].value, { name: 'Walk' });
});

test('not today unticks the day and leaves the habit out, and a tick takes it back', () => {
  const done = [...habit, ...record(planTapHabit(habit, on, 'h', TODAY, TODAY).writes)];
  const skipped = planSkipHabit(done, on, 'h', TODAY, ' Back sore ', TODAY).writes;
  assert.equal(skipped.find(({ id }) => id === habitDoneId(TODAY, 'h')).deleted, true);
  const marked = [...habit, ...record(skipped.slice(0, 1))];
  assert.equal(skipsOn(marked, TODAY).get('h'), 'Back sore');
  const list = habitList(marked, on);
  assert.equal(dayHabits(list, new Set(), TODAY, skipsOn(marked, TODAY)).length, 0);
  assert.equal(dayHabits(list, new Set(), MONDAY, skipsOn(marked, MONDAY)).length, 1);
  assert.equal(planTapHabit(marked, on, 'h', TODAY, TODAY).writes.find(({ id }) => id === habitSkipId(TODAY, 'h')).deleted, true);
});

test('the new fields and Not today survive a backup', () => {
  const skip = record(planSkipHabit(habit, on, 'h', TODAY, '', TODAY).writes);
  const text = JSON.stringify({ app: 'anemoly', format: 7, exportedAt: skip[0].editedAt, settings: [], entries: [...habit, ...skip] });
  assert.deepEqual(parseBackup(text).entries.map(({ value }) => value), [habit[0].value, { habit: 'h' }]);
  assert.equal(habit[0].trackerId, HABIT.id);
});
