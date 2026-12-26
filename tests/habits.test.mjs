import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HABIT, HABIT_DONE, habitList, habitName, habitDays, doneOn, dayHabits, withHabits, fourWeeks, planHabit,
  planHabitAway, planRemoveHabit, planTapHabit, habitDoneId,
} from '../app/habits.js';
import { TRACKERS } from '../app/trackers.js';
import { monthCounts, usualWeekdays } from '../app/facts.js';
import { chartFor } from '../app/charts.js';
import { latestReading } from '../app/conditions.js';
import { comparisonOf } from '../app/compare.js';
import { buildBackup, parseBackup, DAMAGED, TOO_NEW } from '../app/backup.js';

process.env.TZ = 'Europe/London';

const TODAY = '2026-12-26';
const AT = '2026-12-26T12:00:00.000Z';
const FIRST = 'custom-habit';
const switched = TRACKERS.filter(({ id }) => id === FIRST);
const none = new Map();
const on = new Map([[FIRST, { id: FIRST, on: true }]]);
const named = new Map([[FIRST, { id: FIRST, on: false, name: 'Stretch' }]]);

const record = (trackerId, date, value, id = `${date}/${trackerId}`) => ({ id, trackerId, date, value, editedAt: AT });
const habit = (id, name, date = TODAY, extra = {}) => record(HABIT.id, date, { name, ...extra }, id);
const first = (date) => record(FIRST, date, true);
const day = (date, id) => record(HABIT_DONE.id, date, { habit: id }, habitDoneId(date, id));
const gone = (entry) => ({ ...entry, value: null, deleted: true });
const names = (records, settings) => habitList(records, settings, [], TODAY).map(({ name }) => name);
const apply = (records, { writes }) =>
  [...records.filter(({ id }) => !writes.some((write) => write.id === id)), ...writes.map((write) => ({ editedAt: AT, ...write }))];

test('the first habit shows while switched on, named or used, until its record is removed', () => {
  assert.deepEqual(names([], named), ['Stretch']);
  assert.deepEqual(names([], on), ['Custom habit']);
  assert.deepEqual(names([first('2026-12-01')], none), ['Custom habit']);
  assert.deepEqual(names([], none), []);
  assert.deepEqual(names([gone(habit(FIRST, 'x'))], named), []);
  assert.deepEqual(names([habit(FIRST, 'Walk')], named), ['Walk']);
});

test('order is the first habit, then date added, then name', () => {
  const records = [habit('b', 'Beta', '2026-12-02'), habit('z', 'Alpha', '2026-12-02'), habit('a', 'Zed', '2026-12-01')];
  assert.deepEqual(names(records, on), ['Custom habit', 'Zed', 'Alpha', 'Beta']);
});

test('names are unique ignoring case, put away and the unrecorded first habit included', () => {
  const records = [habit('a', 'Read', TODAY, { away: true })];
  const add = (name) => planHabit(records, named, { name }, TODAY, 'new');
  assert.ok(add('read').error);
  assert.ok(add(' STRETCH ').error);
  assert.ok(add('  ').error);
  assert.ok(add('x'.repeat(41)).error);
  assert.deepEqual(add(' Walk ').writes[0].value, { name: 'Walk' });
});

test('rename, put away and bring back keep the days', () => {
  let records = [first('2026-12-20')];
  records = apply(records, planHabit(records, named, { id: FIRST, name: 'Walk' }, TODAY));
  records = apply(records, planHabitAway(records, named, FIRST, true, TODAY));
  assert.deepEqual(habitList(records, named, [], TODAY), [{ id: FIRST, date: '2026-12-20', name: 'Walk', away: true }]);
  assert.deepEqual(dayHabits(habitList(records, named), new Set()), []);
  assert.equal(dayHabits(habitList(records, named), doneOn(records, '2026-12-20')).length, 1);
  records = apply(records, planHabitAway(records, named, FIRST, false, TODAY));
  assert.equal(habitList(records, named)[0].away, undefined);
  assert.equal(habitDays(records, FIRST, TODAY).size, 1);
});

test('a tap adds and removes a day, never in the future or for a removed habit', () => {
  let records = [habit('a', 'Read')];
  const tap = (id, date) => planTapHabit(records, on, id, date, TODAY);
  records = apply(records, tap('a', TODAY));
  records = apply(records, tap(FIRST, TODAY));
  assert.deepEqual(doneOn(records, TODAY), new Set(['a', FIRST]));
  assert.deepEqual([...habitDays(records, 'a', TODAY).keys()], [TODAY]);
  records = apply(records, tap('a', TODAY));
  assert.deepEqual(doneOn(records, TODAY), new Set([FIRST]));
  assert.deepEqual(tap('a', '2026-12-27').writes, []);
  assert.deepEqual(tap('missing', TODAY).writes, []);
});

test('removing a habit takes its days and nobody else’s, the first habit included', () => {
  const records = [habit('a', 'Read'), habit('b', 'Walk'), day(TODAY, 'a'), day(TODAY, 'b'), first(TODAY)];
  const removedIds = (id) => planRemoveHabit(records, on, id, TODAY).writes.map((write) => write.id);
  assert.deepEqual(removedIds('a'), ['a', day(TODAY, 'a').id]);
  assert.deepEqual(removedIds(FIRST), [FIRST, `${TODAY}/${FIRST}`]);
  assert.deepEqual(names(apply(records, planRemoveHabit(records, on, FIRST, TODAY)), on), ['Read', 'Walk']);
});

test('charts, conditions and compare treat each current habit as its own tracker', () => {
  const records = [
    habit('a', 'Read'), habit('b', 'Walk', TODAY, { away: true }), first('2026-12-24'), day('2026-12-25', 'a'), day(TODAY, 'b'),
  ];
  const read = withHabits(switched, records, named);
  assert.deepEqual(read.trackers.map(({ id, label }) => [id, label]), [[FIRST, 'Stretch'], ['habit:a', 'Read']]);
  const [, reading] = read.trackers;
  assert.equal(latestReading(reading, read.records, TODAY).latest.when, 'Yesterday');
  assert.equal(chartFor(reading, read.records, [], TODAY, 30).readings.length, 1);
  assert.deepEqual(withHabits([], records, named).trackers, []);
});

test('a decision can watch a habit, keeps its name, and loses the result once removed', () => {
  const days = Array.from({ length: 14 }, (_, index) => [
    day(`2026-10-${10 + index}`, 'a'), day(`2026-11-${10 + index}`, 'a'),
  ]).flat();
  const decision = record('decision', '2026-11-01', { decision: 'd', regret: 'r', revisit: TODAY, trackers: ['habit:a'] }, 'd1');
  const records = [habit('a', 'Read'), ...days, decision];
  const [result] = comparisonOf(decision, records, TODAY).results;
  assert.equal(result.id, 'habit:a');
  assert.deepEqual(result.rows[0], ['Done', '14 of 14', '14 of 14']);
  assert.equal(habitName(records, none, 'habit:a'), 'Read');
  const removed = [gone(records[0]), decision];
  assert.deepEqual(comparisonOf(decision, removed, TODAY).results, []);
  assert.equal(habitName(removed, none, 'habit:a'), 'Removed habit');
  assert.equal(habitName([], none, FIRST), 'Custom habit');
  assert.equal(habitName([gone(habit(FIRST, 'x'))], named, FIRST), 'Removed habit');
});

test('habits survive a backup, damaged ones are refused, and older backups restore', () => {
  const restored = (entries, settings = []) => parseBackup(JSON.stringify(buildBackup({ entries, settings })));
  const decision = (trackers) => record('decision', TODAY, { decision: 'd', regret: 'r', revisit: TODAY, trackers }, 'd1');
  const entries = [
    habit('a', 'Read'), habit(FIRST, 'Walk', TODAY, { away: true }), day(TODAY, 'a'), day(TODAY, 'unknown'),
    decision(['habit:a', FIRST]), gone(habit('b', 'x')),
  ];
  assert.deepEqual(restored(entries).entries, entries);
  const older = [first(TODAY), decision([FIRST])];
  const settings = [{ id: FIRST, on: true, name: 'Stretch', editedAt: AT }];
  assert.deepEqual(restored(older, settings), { entries: older, settings });
  const bad = [
    habit('a', ' '), habit('a', ' A'), habit('a', 'x'.repeat(41)), habit('a', 'A', TODAY, { away: false }), habit('a b', 'A'),
    habit('a/b', 'A'), day(TODAY, FIRST), { ...day(TODAY, 'a'), id: 'x' }, { ...day(TODAY, 'a'), date: '2026-12-25' },
    record(HABIT_DONE.id, TODAY, null, habitDoneId(TODAY, 'a')),
  ];
  for (const entry of bad) assert.deepEqual(restored([entry]), { error: DAMAGED }, JSON.stringify(entry));
  for (const id of ['habit:', 'habit:a/b', `habit:${FIRST}`]) assert.deepEqual(restored([decision([id])]), { error: TOO_NEW }, id);
});

test('the Habits pages have addresses', async () => {
  const stub = () => new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => '' : stub()), apply: stub, construct: stub, set: () => true });
  for (const name of ['document', 'ResizeObserver', 'matchMedia', 'addEventListener']) globalThis[name] ??= stub();
  const { trackerPageFor } = await import('../app/trackerpage.js');
  for (const path of ['', '/history', '/patterns']) assert.equal(trackerPageFor(`#/tracker/habits${path}`)?.nav, 'habits', path);
  for (const path of ['/routines', '/routine/a1', '/routine/a1@2026-12-20', '/edit/a1']) {
    assert.equal(trackerPageFor(`#/tracker/habits${path}`)?.nav, 'habits', path);
  }
  for (const path of ['/routine', '/edit', '/routine/a1/x']) assert.equal(trackerPageFor(`#/tracker/habits${path}`), undefined, path);
});

test('the past 4 weeks, month counts and usual days', () => {
  const dates = fourWeeks(TODAY);
  assert.deepEqual([dates.length, dates[0], dates.at(-1)], [28, '2026-11-30', '2026-12-27']);
  const records = ['2026-11-07', '2026-11-14', '2026-11-21', '2026-11-28', '2026-12-05', '2026-12-12', '2026-12-19']
    .map((date) => day(date, 'a'));
  const done = habitDays(records, 'a', TODAY);
  assert.deepEqual(monthCounts(done, TODAY), { thisMonth: 3, lastMonth: 4 });
  assert.deepEqual(usualWeekdays(done, TODAY), [5]);
});
