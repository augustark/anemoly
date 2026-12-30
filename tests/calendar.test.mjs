import test from 'node:test';
import { layoutLanes } from '../app/calendar.js';
import { moveEvent } from '../app/events.js';
import assert from 'node:assert/strict';
import { calendarItems, calendarList, calendarOptions, hiddenKinds, describeItem, monthWeek, usualTime } from '../app/calendar.js';
import { STARTERS, planSavePlan, planSaveProgram, comingWorkouts } from '../app/workout.js';
import { TRACKERS } from '../app/trackers.js';

const AT = '2026-12-26T10:00:00.000Z';
// A Saturday; 2026-12-28 is a Monday.
const TODAY = '2026-12-26';
const trackers = TRACKERS.filter(({ type, id }) => type === 'due' || ['people', 'training'].includes(id));
const record = (trackerId, date, value, id = 'r') => ({ id, trackerId, date, value, editedAt: AT });
const on = (records, month, options) => calendarItems(records, { trackers, month, today: TODAY, ...options });
const dates = (byDate) => [...byDate.keys()].sort();

test('a repeating bill is projected from its open date, clamping day 31', () => {
  const rent = [record('bills', '2027-01-31', { name: 'Rent', repeat: 'month', repeatDay: 31 })];
  assert.deepEqual(dates(on(rent, '2026-12-01')), []);
  assert.ok(on(rent, '2027-01-01').get('2027-01-31')[0].open);
  assert.equal(on(rent, '2027-01-01').get('2027-01-31').length, 1);
  assert.deepEqual(dates(on(rent, '2027-02-01')), ['2027-02-28']);
  assert.deepEqual(dates(on(rent, '2027-03-01')), ['2027-03-31']);
});

test('an overdue item sits on its due date, and other repeats are not projected', () => {
  const records = [record('cleaning', '2026-12-10', { name: 'Windows', repeat: 'week' })];
  assert.deepEqual(dates(on(records, '2026-12-01')), ['2026-12-10']);
  assert.deepEqual(dates(on(records, '2027-01-01')), []);
});

test('done and skipped items are on the day they were done, and deleted records are ignored', () => {
  const records = [
    record('cleaning', '2026-12-01', { name: 'Oven', doneOn: '2026-12-03' }, 'a'),
    record('bills', '2026-12-05', { name: 'Gym', doneOn: '2026-12-04', skipped: true }, 'b'),
    { ...record('bills', '2026-12-06', null, 'c'), deleted: true },
    { ...record('people', '2026-12-07', null, 'd'), deleted: true },
  ];
  const byDate = on(records, '2026-12-01');
  assert.deepEqual(dates(byDate), ['2026-12-03', '2026-12-04']);
  assert.equal(byDate.get('2026-12-04')[0].text, 'Gym, skipped');
});

test('an important date comes round every year from its own, 29 February included', () => {
  const records = [record('important-dates', '2024-02-29', { name: 'Ann' })];
  assert.deepEqual(dates(on(records, '2023-02-01')), []);
  assert.deepEqual(dates(on(records, '2024-02-01')), ['2024-02-29']);
  assert.equal(on(records, '2026-02-01').get('2026-02-28')[0].text, 'Ann');
  assert.ok(on(records, '2027-02-01').get('2027-02-28')[0].open);
  assert.equal(on(records, '2028-02-01').get('2028-02-29')[0].text, 'Ann');
});

test('time with people, open decisions only, and hidden kinds left out', () => {
  const decision = { decision: 'Move', regret: 'x', revisit: '2026-12-09' };
  const records = [
    record('people', '2026-12-07', ['Family', 'Friends'], 'p'),
    record('decision', '2026-12-01', decision, 'open'),
    record('decision', '2026-12-01', { ...decision, answers: [{ on: TODAY, choice: 'drop' }] }, 'closed'),
    record('cleaning', '2026-12-09', { name: 'Oven' }, 'c'),
  ];
  const byDate = on(records, '2026-12-01');
  assert.equal(byDate.get('2026-12-07')[0].text, 'With Family, Friends');
  assert.deepEqual(byDate.get('2026-12-09').map(({ id }) => id), ['c', 'open']);
  assert.deepEqual(dates(on(records, '2026-12-01', { hidden: new Set(['people', 'decision']) })), ['2026-12-09']);
});

const [squat] = STARTERS;
const exercises = [{ exerciseId: squat.id, name: squat.name, kind: squat.kind, sets: 3 }];
const stamped = ([saved]) => ({ ...saved, editedAt: AT });
const plan = (name, days) => stamped(planSavePlan([], name, { name, exercises, days }, TODAY));
const named = (days) => days.map(({ date, plans }) => [date, plans.map(({ value }) => value.name).join()]);

test('planned workouts follow plan weekdays, or the running program turn by turn, never in the past', () => {
  const plans = [plan('A', [5]), plan('B', [])];
  assert.deepEqual(named(comingWorkouts(plans, TODAY, '2027-01-02')), [[TODAY, 'A'], ['2027-01-02', 'A']]);
  assert.deepEqual(comingWorkouts(plans, TODAY, '2026-12-25'), []);
  const program = stamped(planSaveProgram([], 'p', { name: 'P', planIds: ['A', 'B'], days: [0, 2], weeks: 8 }, TODAY));
  const running = { ...program, value: { ...program.value, startedAt: AT } };
  assert.deepEqual(named(comingWorkouts([...plans, running], TODAY, '2027-01-04')),
    [['2026-12-28', 'A'], ['2026-12-30', 'B'], ['2027-01-04', 'A']]);
  assert.deepEqual(dates(on([...plans, running], '2026-11-01')), []);
});

test('a damaged hidden value hides nothing', () => {
  for (const saved of [null, '', '{', '3', '{"a":1}']) assert.equal(hiddenKinds(saved).size, 0);
  assert.deepEqual([...hiddenKinds('["people"]')], ['people']);
});

const event = (id, date, value) => record('event', date, { name: id, ...value }, id);
const ids = (byDate, date) => byDate.get(date).map(({ id }) => id);

test('a range shows on every day it covers, in both months it touches', () => {
  const records = [event('trip', '2026-12-30', { endDate: '2027-01-02' })];
  assert.deepEqual(dates(on(records, '2026-12-01')), ['2026-12-30', '2026-12-31']);
  assert.deepEqual(dates(on(records, '2027-01-01')), ['2027-01-01', '2027-01-02']);
  assert.equal(on(records, '2027-01-01').get('2027-01-01')[0].event.start, '2026-12-30');
});

test('events follow open due items, all-day first then by time and name, before other lines', () => {
  const records = [
    record('people', '2026-12-09', ['Family'], 'p'),
    event('b', '2026-12-09', { time: '09:00' }),
    event('z', '2026-12-09'),
    event('a', '2026-12-09', { time: '09:00' }),
    event('c', '2026-12-09', { time: '08:00' }),
    record('cleaning', '2026-12-09', { name: 'Oven' }, 'due'),
    { ...record('event', '2026-12-09', null, 'gone'), deleted: true },
  ];
  assert.deepEqual(ids(on(records, '2026-12-01'), '2026-12-09'), ['due', 'z', 'c', 'a', 'b', undefined]);
  assert.deepEqual(ids(on(records, '2026-12-01', { hidden: new Set(['event']) }), '2026-12-09'), ['due', undefined]);
});

test('time with people gives the names, leaving out removed people', () => {
  const records = [
    record('people', '2026-12-07', ['Family', 'Friends'], 'p'),
    record('people-details', '2026-12-07', { people: ['s', 'gone', 'a'] }, 'n'),
    record('person', TODAY, { name: 'Sam' }, 's'),
    record('person', TODAY, { name: 'Ana' }, 'a'),
  ];
  assert.equal(on(records, '2026-12-01').get('2026-12-07')[0].text, 'With Family, Friends: Ana, Sam');
});

test('a dated to-do is on its date while open and on the day it was done after', () => {
  const todo = (id, value) => record('note', TODAY, { kind: 'todo', text: id, createdAt: AT, ...value }, id);
  const byDate = on([
    todo('open', { due: '2026-12-09' }),
    todo('done', { due: '2026-12-09', doneOn: '2026-12-11' }),
    todo('undated', {}),
  ], '2026-12-01');
  assert.deepEqual(dates(byDate), ['2026-12-09', '2026-12-11']);
  assert.equal(byDate.get('2026-12-09')[0].text, 'open');
  assert.equal(byDate.get('2026-12-11')[0].text, 'Done: done');
});

const readable = TRACKERS.filter(({ id }) => ['mood', 'spending', 'journal'].includes(id));
const past = [
  record('mood', '2026-12-20', 'Good', 'm'),
  record('mood', '2026-12-28', 'Low', 'future'),
  record('spending', '2026-12-20', { amount: 2, category: 'Food' }, 's1'),
  record('spending', '2026-12-20', { amount: 3, category: 'Fun' }, 's2'),
  record('journal', '2026-12-21', 'One', 'j1'),
  record('journal', '2026-12-21', 'Two', 'j2'),
  { ...record('mood', '2026-12-22', null, 'gone'), deleted: true },
];
const history = { trackers: readable, records: past };
const texts = (byDate, date) => byDate.get(date).map(({ text }) => text);

test('past readings show only when asked for, up to today, with a day total for amounts', () => {
  assert.equal(on([], '2026-12-01').size, 0);
  const byDate = on([], '2026-12-01', { history });
  assert.deepEqual(dates(byDate), ['2026-12-20', '2026-12-21']);
  assert.deepEqual(texts(byDate, '2026-12-20'), ['Mood: Good', 'Spending: 5']);
  assert.deepEqual(texts(byDate, '2026-12-21'), ['Journal: One', 'Journal: Two']);
  assert.equal(new Set(byDate.get('2026-12-21').map(({ key }) => key)).size, 2);
});

test('choosing one tracker leaves out the rest and overrides what is hidden', () => {
  const records = [record('cleaning', '2026-12-10', { name: 'Windows' })];
  const hidden = new Set(['cleaning']);
  assert.equal(on(records, '2026-12-01', { hidden }).size, 0);
  assert.deepEqual(dates(on(records, '2026-12-01', { hidden, only: 'cleaning', history })), ['2026-12-10']);
  assert.deepEqual(dates(on(records, '2026-12-01', { only: 'mood', history })), ['2026-12-20']);
});

test('the list sorts by date or by tracker, and lists a long event once', () => {
  const records = [record('event', '2026-11-29', { name: 'Trip', endDate: '2026-12-02' }, 'e')];
  const byDate = on(records, '2026-12-01', { history });
  const list = (sort) => calendarList(byDate, {
    month: '2026-12-01', sort, kinds: [{ kind: 'journal', label: 'Journal' }, { kind: 'event', label: 'Events' }],
  });
  assert.deepEqual(list('earliest').map(({ date, rows }) => [date, rows.length]), [['2026-12-01', 1], ['2026-12-20', 2], ['2026-12-21', 2]]);
  assert.deepEqual(list('latest').map(({ date }) => date), ['2026-12-21', '2026-12-20', '2026-12-01']);
  assert.deepEqual(list('tracker').map(({ label, rows }) => [label, rows.length]), [['Journal', 2], ['Events', 1]]);
});

test('unreadable or unknown calendar options fall back to the month view', () => {
  const usual = { view: 'month', sort: 'earliest', history: false };
  for (const saved of [null, '{', '5', '{"view":"x","sort":"toString","history":1}']) assert.deepEqual(calendarOptions(saved), usual);
  assert.deepEqual(calendarOptions('{"view":"list","sort":"tracker","history":true}'), { view: 'list', sort: 'tracker', history: true });
});

test('a range of days can cross two months', () => {
  const records = [record('event', '2026-12-31', { name: 'Trip', endDate: '2027-01-02' }, 'e')];
  const byDate = on(records, '2026-12-01', { from: '2026-12-28', to: '2027-01-03' });
  assert.deepEqual(dates(byDate), ['2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(describeItem(byDate.get('2027-01-01')[0]).end, '2027-01-02');
});

test('each item is described with its mark, name and detail', () => {
  const records = [
    record('event', TODAY, { name: 'Dinner', time: '18:00', endTime: '19:30', repeat: 'week' }, 'e'),
    record('bills', TODAY, { name: 'Rent', amount: 750, repeat: 'month' }, 'b'),
    record('cleaning', '2026-12-01', { name: 'Windows', doneOn: TODAY }, 'c'),
  ];
  const described = on(records, '2026-12-01').get(TODAY).map(describeItem)
    .map(({ mark, name, detail }) => [mark, name, detail]);
  assert.deepEqual(described.sort(), [
    ['due', 'Rent, 750', 'Bill'],
    ['due', 'Windows', 'Cleaning, done'],
    ['event', 'Dinner', '6:00 PM to 7:30 PM, every week'],
  ]);
});

test('the usual workout time is the middle of the recent start times', () => {
  const at = (day, hour) => record('workout', `2026-12-0${day}`, { startedAt: new Date(2026, 11, day, hour).toISOString() }, `w${day}`);
  assert.equal(usualTime([at(1, 7), at(2, 18), at(3, 17)]), '17:00');
  assert.equal(usualTime([]), undefined);
});

test('overlapping blocks take separate lanes and a free lane is reused', () => {
  const { placed, count } = layoutLanes([{ from: 600, long: 60 }, { from: 540, long: 90 }, { from: 660, long: 30 }]);
  assert.equal(count, 2);
  assert.deepEqual(placed.map(({ lane }) => lane), [0, 1, 0]);
});

test('moving an event shifts its dates and drops an end time it is not given', () => {
  const record = { id: 'a', date: '2026-12-01', value: { name: 'Swim', time: '09:00', endTime: '10:00', repeat: 'week', until: '2026-12-29', skipped: ['2026-12-08'] } };
  const moved = moveEvent(record, { days: 1, time: '11:00', endTime: '' });
  assert.equal(moved.date, '2026-12-02');
  assert.deepEqual(moved.value, { name: 'Swim', time: '11:00', repeat: 'week', until: '2026-12-30', skipped: ['2026-12-09'] });
});

test('a week of a wide month keeps an event on one row, and counts what does not fit', () => {
  const week = Array.from({ length: 7 }, (_, day) => `2026-12-${21 + day}`);
  const trip = { event: { record: { id: 'trip', date: '2026-12-23', value: { name: 'Trip', endDate: '2026-12-25' } }, start: '2026-12-23' } };
  const item = (text) => ({ key: text, kind: 'note', text });
  const byDate = new Map([
    ['2026-12-22', [item('one')]],
    ['2026-12-23', [item('a'), trip]],
    ['2026-12-24', [trip, item('b'), item('c'), item('d')]],
    ['2026-12-25', [trip]],
  ]);
  const { placed, hiddenOn } = monthWeek(week, byDate, 3);
  const [first, ...others] = placed;
  assert.deepEqual([first.item, first.from, first.to, first.row], [trip, 2, 4, 0]);
  assert.deepEqual(others.map(({ item: { text }, from, row }) => [text, from, row]), [['one', 1, 0], ['a', 2, 1], ['b', 3, 1]]);
  assert.deepEqual(hiddenOn, [0, 0, 0, 2, 0, 0, 0]);
});
