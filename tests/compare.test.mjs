import test from 'node:test';
import assert from 'node:assert/strict';
import { comparisonOf, comparedWords, comparisonSince, periodsOf, trackersToRead, CAVEAT } from '../app/compare.js';
import { parseBackup } from '../app/backup.js';
import { shiftDay, formatAmount } from '../app/trackers.js';
import { buildSeed, SLEEP_EFFECT_MINUTES } from './seed.mjs';

process.env.TZ = 'Europe/London';

const TODAY = '2026-12-26';
const MADE = '2026-11-14';
const BEFORE = '2026-10-10';
const AFTER = '2026-11-20';
const FEW_BEFORE = "There aren't enough readings from before this decision to compare.";
const FEW_SO_FAR = 'This compares once there are enough readings after the decision.';
const FEW_AFTER = "There aren't enough readings from after this decision to compare.";

const reading = (trackerId, date, value, extra = {}) => ({ id: `${date}/${trackerId}`, trackerId, date, value, ...extra });
const run = (trackerId, start, count, valueAt) =>
  Array.from({ length: count }, (_, index) => reading(trackerId, shiftDay(start, index), typeof valueAt === 'function' ? valueAt(index) : valueAt));
const decision = (trackers, date = MADE, extra = {}, value = {}) =>
  ({ id: 'd1', trackerId: 'decision', date, value: { decision: 'Stop at 8', trackers, ...value }, ...extra });
const closed = (on, date = MADE, trackers = ['sleep']) => decision(trackers, date, {}, { answers: [{ on, choice: 'drop' }] });
const resultOf = (id, records, record = decision([id]), today = TODAY) => comparisonOf(record, records, today).results[0];
const linesOf = (...args) => resultOf(...args).lines;
const sides = (id, before, after) => [...run(id, BEFORE, 14, before), ...run(id, AFTER, 14, after)];

test('period boundaries: decision day and today excluded, 42 days, closed end', () => {
  assert.deepEqual(periodsOf(decision([]), TODAY), {
    before: { start: '2026-10-03', end: '2026-11-13' }, after: { start: '2026-11-15', end: '2026-12-25' }, canGrow: true,
  });
  assert.equal(comparisonOf(decision([]), [], TODAY).periodText,
    'Before: 3 Oct to 13 Nov 2026. After: 15 Nov to 25 Dec 2026.');
  // 14 Nov plus 42 days is 26 Dec, complete only once it is yesterday.
  assert.deepEqual([periodsOf(decision([]), '2026-12-27').after.end, periodsOf(decision([]), '2026-12-27').canGrow], ['2026-12-26', false]);
  assert.equal(periodsOf(decision([]), '2027-03-01').after.end, '2026-12-26');
  assert.deepEqual([periodsOf(closed('2026-12-01'), TODAY).after.end, periodsOf(closed('2026-12-01'), TODAY).canGrow], ['2026-11-30', false]);
  assert.equal(periodsOf(decision([], MADE, {}, { answers: [{ on: '2026-12-01', choice: 'keep' }] }), TODAY).after.end, '2026-12-25');
  assert.equal(comparisonOf(decision([], TODAY), [], TODAY).periodText,
    'Before: 14 Nov to 25 Dec 2026. After: no full days yet.');
});

test('year crossing and DST change', () => {
  assert.equal(comparisonOf(decision([], '2027-01-01'), [], '2027-03-01').periodText,
    'Before: 20 Nov to 31 Dec 2026. After: 2 Jan to 12 Feb 2027.');
  assert.equal(comparisonOf(decision([], '2026-12-10'), [], '2027-03-01').periodText,
    'Before: 29 Oct to 9 Dec 2026. After: 11 Dec 2026 to 21 Jan 2027.');
  // The clocks change on 28 March 2027.
  const { before, after } = periodsOf(decision([], '2027-03-28'), '2027-06-01');
  assert.deepEqual([before.start, before.end, after.start, after.end], ['2027-02-14', '2027-03-27', '2027-03-29', '2027-05-09']);
});

test('number trackers: averages and differences', () => {
  assert.deepEqual(linesOf('sleep', sides('sleep', 6.5, 7.5)),
    ['6.5 hours before, 7.5 hours after, on average.', 'You slept 1 hour longer on average after this decision.']);
  assert.equal(linesOf('sleep', sides('sleep', 8, 6.75))[1], 'You slept 1 hour 15 minutes shorter on average after this decision.');
  assert.equal(linesOf('work', sides('work', 8, 8.5))[1], '30 minutes more on average after this decision.');
  assert.deepEqual(linesOf('water', sides('water', (i) => 4 + (i % 2), 6)),
    ['4.5 glasses before, 6 glasses after, on average.', '1.5 glasses more on average after this decision.']);
  assert.equal(linesOf('water', sides('water', 6, 5))[1], '1 glass fewer on average after this decision.');
  assert.equal(linesOf('learning', sides('learning', 30, 20))[1], '10 minutes less on average after this decision.');
  assert.equal(linesOf('sleep', sides('sleep', 7, 7.005))[1], 'About the same on average.');
  assert.equal(linesOf('water', sides('water', 6, (i) => (i ? 6 : 6.5)))[1], 'About the same on average.');
});

test('a date instead of a decision: says date, marks what is waiting, lists decisions as also', () => {
  const records = [...sides('sleep', 6.5, 7.5), decision([], '2026-11-20')];
  const { results, also } = comparisonSince(MADE, ['sleep', 'water'], records, TODAY);
  assert.equal(results[0].lines[1], 'You slept 1 hour longer on average after this date.');
  assert.equal(results[0].waiting, undefined);
  assert.deepEqual(results[1], { id: 'water', lines: ["There aren't enough readings from before this date to compare."], waiting: true });
  assert.equal(also, 'Also in this time: Stop at 8, 20 Nov.');
  assert.deepEqual(comparisonSince(MADE, ['sleep'], run('sleep', BEFORE, 14, 7), TODAY).results[0].lines,
    ['This compares once there are enough readings after this date.']);
  assert.equal(linesOf('water', records)[0], FEW_BEFORE);
});

test('readings outside the periods and deleted records are ignored', () => {
  const noise = [
    reading('sleep', '2026-10-02', 1), reading('sleep', MADE, 1), reading('sleep', TODAY, 1),
    reading('sleep', '2026-12-10', 1, { deleted: true, value: null }),
  ];
  assert.equal(linesOf('sleep', [...sides('sleep', 7, 7), ...noise])[0], '7 hours before, 7 hours after, on average.');
  const edges = [reading('sleep', '2026-10-03', 6), ...run('sleep', '2026-11-01', 13, 6), ...run('sleep', '2026-12-12', 13, 8),
    reading('sleep', '2026-12-25', 8)];
  assert.equal(linesOf('sleep', edges)[0], '6 hours before, 8 hours after, on average.');
});

test('thresholds at 13 and 14, and the three messages', () => {
  const sleep = (before, after) => [...run('sleep', BEFORE, before, 7), ...run('sleep', AFTER, after, 7)];
  assert.deepEqual(linesOf('sleep', sleep(13, 14)), [FEW_BEFORE]);
  assert.deepEqual(linesOf('sleep', sleep(13, 0)), [FEW_BEFORE]);
  assert.deepEqual(linesOf('sleep', sleep(14, 13)), [FEW_SO_FAR]);
  assert.equal(linesOf('sleep', sleep(14, 14)).length, 2);
  assert.deepEqual(linesOf('sleep', sleep(14, 13), undefined, '2027-02-01'), [FEW_AFTER]);
  assert.deepEqual(linesOf('sleep', sleep(14, 13), closed('2026-12-20')), [FEW_AFTER]);

  const weekly = (id, start, count) => Array.from({ length: count }, (_, i) => reading(id, shiftDay(start, i * 7), 70));
  const weight = (before, after) => [...weekly('weight', '2026-10-10', before), ...weekly('weight', AFTER, after)];
  assert.deepEqual(linesOf('weight', weight(3, 4)), [FEW_BEFORE]);
  assert.deepEqual(linesOf('weight', weight(4, 3)), [FEW_SO_FAR]);
  assert.deepEqual(linesOf('weight', weight(4, 4)), ['70 kg before, 70 kg after, on average.', 'About the same on average.']);

  for (const [id, value] of [['training', true], ['people', ['Family']], ['income', 5]]) {
    const logged = (before, after) => [...run('mood', BEFORE, before, 'Okay'), ...run('mood', AFTER, after, 'Okay'), reading(id, BEFORE, value)];
    assert.deepEqual(linesOf(id, logged(13, 14)), [FEW_BEFORE], id);
    assert.deepEqual(linesOf(id, logged(14, 13)), [FEW_SO_FAR], id);
    const enough = resultOf(id, logged(14, 14));
    assert.ok(enough.rows || enough.lines.length === 2, id);
  }
});

test('choice table: days with a reading as denominator, removed options kept', () => {
  const records = [
    ...run('mood', BEFORE, 14, (i) => (i < 12 ? 'Good' : 'Ecstatic')),
    ...run('mood', AFTER, 15, (i) => (i < 5 ? 'Low' : 'Good')),
    ...run('training', AFTER, 30, true),
  ];
  assert.deepEqual(resultOf('mood', records).rows, [
    ['Low', '0 of 14', '5 of 15'], ['Flat', '0 of 14', '0 of 15'], ['Okay', '0 of 14', '0 of 15'],
    ['Good', '12 of 14', '10 of 15'], ['Great', '0 of 14', '0 of 15'], ['Ecstatic', '2 of 14', '0 of 15'],
  ]);
});

test('multi and done: logged days as denominator, missing days left out', () => {
  // Before: 10 mood days, 4 day tags, and on days with nothing else 1 journal note. A bill and a workout do not count.
  const logged = [
    ...run('mood', '2026-10-10', 10, 'Okay'), ...run('day-tag', '2026-10-20', 4, 'Sick'),
    reading('journal', '2026-10-24', 'Line'),
    reading('bills', '2026-10-26', { name: 'Rent' }), reading('workout', '2026-10-27', {}), reading('debt', '2026-11-01', 1),
    ...run('mood', AFTER, 20, 'Okay'),
  ];
  const trained = [...run('training', '2026-10-10', 3, true), ...run('training', AFTER, 9, true)];
  assert.deepEqual(resultOf('training', [...logged, ...trained]).rows, [['Trained', '3 of 15', '9 of 20']]);
  const people = [reading('people', '2026-10-10', ['Family', 'Friends']), reading('people', AFTER, ['Club'])];
  assert.deepEqual(resultOf('people', [...logged, ...people]).rows, [
    ['Family', '1 of 15', '0 of 20'], ['Friends', '1 of 15', '0 of 20'], ['Partner', '0 of 15', '0 of 20'],
    ['Community', '0 of 15', '0 of 20'], ['Club', '0 of 15', '1 of 20'],
  ]);
});

test('money: average per logged day in whole cents', () => {
  const logged = [...run('mood', BEFORE, 20, 'Okay'), ...run('mood', AFTER, 20, 'Okay')];
  const spend = (id, date, amount) => reading('spending', date, { amount, category: 'Food' }, { id });
  const records = [...logged, spend('a', BEFORE, 2000), spend('b', BEFORE, 410), spend('c', AFTER, 1900),
    spend('d', AFTER, 0.1), spend('e', AFTER, 0.2)];
  // 2410.00 / 20 = 120.50; 1900.30 / 20 = 95.015, which rounds to 95.02 (difference 25.48).
  assert.deepEqual(linesOf('spending', records), [
    `${formatAmount(120.5)} a day before, ${formatAmount(95.02)} a day after, on average.`,
    `${formatAmount(25.48)} a day less on average after this decision.`,
  ]);
  const income = [...logged, reading('income', BEFORE, 20, { id: 'i' }), reading('income', AFTER, 20, { id: 'j' })];
  assert.equal(linesOf('income', income)[1], 'About the same on average.');
});

test('monthly: latest values across a year end', () => {
  const made = decision(['debt'], '2026-12-05');
  const debt = [reading('debt', '2026-10-01', 9500), reading('debt', '2026-11-01', 9000),
    reading('debt', '2027-01-01', 5000), reading('debt', '2027-02-01', 1)];
  assert.deepEqual(linesOf('debt', debt, made, '2027-03-01'),
    [`${formatAmount(9000)} in November 2026, ${formatAmount(5000)} in January 2027.`]);
  // The after period has not reached January yet.
  assert.deepEqual(linesOf('debt', debt, made, '2027-01-01'), ['No later month to compare yet.']);
  assert.deepEqual(linesOf('debt', debt.slice(2), made, '2027-03-01'), [FEW_BEFORE]);
});

test('linked order, other decisions, and what is read', () => {
  const made = decision(['mood', 'sleep']);
  const other = (id, date, extra) => decision([], date, { id, ...extra }, { decision: id });
  const records = [made, other('Cook', '2026-11-20'), other('Walk', '2026-10-03'), other('Same day', MADE),
    other('Early', '2026-10-02'), other('Today', TODAY), other('Gone', '2026-11-21', { deleted: true })];
  const { results, also } = comparisonOf(made, records, TODAY);
  assert.deepEqual(results.map(({ id }) => id), ['mood', 'sleep']);
  assert.equal(also, 'Also in this time: Walk, 3 Oct; Cook, 20 Nov.');
  assert.equal(comparisonOf(made, [made], TODAY).also, null);
  assert.ok(['mood', 'sleep', 'day-tag', 'journal', 'decision'].every((id) => trackersToRead(made).includes(id)));
  assert.ok(!trackersToRead(made).includes('workout'));
  assert.equal(CAVEAT, 'This shows what changed, not why.');
});

test('seed: accepted, repeatable, and 40 minutes longer', () => {
  for (const today of [TODAY, '2027-01-20', '2027-04-10']) {
    const text = JSON.stringify(buildSeed({ today }));
    assert.equal(text, JSON.stringify(buildSeed({ today })));
    const { entries, error } = parseBackup(text);
    assert.equal(error, undefined);
    const made = entries.find(({ id }) => id === 'test-decision-sleep');
    assert.equal(made.date, shiftDay(today, -42));
    const meanOf = (from, to) => {
      const hours = entries.filter((entry) => entry.trackerId === 'sleep' && entry.date >= from && entry.date <= to)
        .map(({ value }) => value);
      return hours.reduce((sum, value) => sum + value, 0) / hours.length;
    };
    const change = meanOf(shiftDay(today, -41), shiftDay(today, -1)) - meanOf(shiftDay(today, -84), shiftDay(today, -43));
    assert.ok(Math.abs(change * 60 - SLEEP_EFFECT_MINUTES) < 1e-9, String(change * 60));
    assert.equal(SLEEP_EFFECT_MINUTES, 40);
    assert.equal(resultOf('sleep', entries, made, today).lines[1], 'You slept 40 minutes longer on average after this decision.');
    for (const { value } of entries.filter(({ trackerId }) => trackerId === 'decision')) assert.match(value.decision, /^Test:/);
  }
});

test('before and after in a few words, with the good levels of a choice added up', () => {
  assert.deepEqual(comparedWords('sleep', { bars: { rows: [{ text: '6 h' }, { text: '7 h' }] } }), ['6 h', '7 h']);
  assert.deepEqual(comparedWords('mood', { rows: [['Low', '9 of 30', '1 of 31'], ['Good', '3 of 30', '4 of 31'], ['Great', '2 of 30', '6 of 31']] }), ['5 of 30', '10 of 31']);
  assert.deepEqual(comparedWords('training', { rows: [['Trained', '3 of 20', '8 of 21']] }), ['3 of 20', '8 of 21']);
  assert.equal(comparedWords('sleep', { lines: ['Too few'], waiting: true }), null);
});
