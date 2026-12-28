import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KG_PER_LB, convertWeight, inShownUnit, planUnit, planSaveWeight, withSetUnit, restoredUnits, preferenceOf, planCurrency,
} from '../app/units.js';
import { STARTERS, lastSets, planLogSet, planRemoveSet, setText } from '../app/workout.js';
import { averagePoints, exerciseCharts, weightChart } from '../app/charts.js';
import { recentMedian, monthMedians, readingsOf, WEIGHT_MONTH_READINGS } from '../app/facts.js';
import { latestReading } from '../app/conditions.js';
import { comparisonOf, measured } from '../app/compare.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';
import { TRACKERS, shiftDay } from '../app/trackers.js';

process.env.TZ = 'Europe/London';

const TODAY = '2026-12-26';
const AT = '2026-12-26T10:00:00.000Z';
const WEIGHT = TRACKERS.find(({ id }) => id === 'weight');
const squat = STARTERS.find(({ name }) => name === 'Squat');

const reading = (date, value) => ({ id: `${date}/weight`, trackerId: 'weight', date, value, editedAt: AT });
const units = (weight, unlabelledWeight = weight) =>
  ({ id: 'units', trackerId: 'units', date: TODAY, value: { weight, unlabelledWeight }, editedAt: AT });
const workout = (id, date, sets, finished = true) => ({
  id, trackerId: 'workout', date, editedAt: AT,
  value: {
    startedAt: `${date}T10:00:00.000Z`, ...(finished && { finishedAt: `${date}T11:00:00.000Z` }),
    exercises: [{ exerciseId: squat.id, name: squat.name, kind: squat.kind, sets }],
  },
});

test('converts both ways and leaves the same unit exactly as saved', () => {
  assert.equal(KG_PER_LB, 0.45359237);
  assert.equal(convertWeight(100, 'lb', 'kg'), 45.4);
  assert.equal(convertWeight(100, 'kg', 'lb'), 220.5);
  assert.equal(convertWeight(72.357, 'kg', 'kg'), 72.357);
});

test('the first choice fixes what unlabelled weights are, through later switches', () => {
  const first = { ...units('lb'), date: '2026-12-01' };
  assert.deepEqual(planUnit([first], 'lb', TODAY), []);
  const [later] = planUnit([first], 'kg', TODAY);
  assert.deepEqual([later.id, later.date, later.value], ['units', '2026-12-01', { weight: 'kg', unlabelledWeight: 'lb' }]);
  const shown = inShownUnit([later, reading(TODAY, 150), reading('2026-12-25', { amount: 70, unit: 'kg' })]);
  assert.deepEqual(shown.slice(1).map(({ value }) => value), [68, 70]);
});

test('with no choice, weights are read as kg and saved records are unchanged', () => {
  const records = [reading(TODAY, 72.35), workout('w', TODAY, [{ weight: 60, reps: 5 }])];
  assert.deepEqual(inShownUnit(records), records);
  assert.equal(latestReading(WEIGHT, records, TODAY).latest.text, '72.35 kg');
  assert.equal(setText({ weight: 60, reps: 8 }, 'reps'), '60 × 8');
  assert.deepEqual(withSetUnit({ weight: 60, reps: 8 }, undefined), { weight: 60, reps: 8 });
});

test('sets in mixed units give the right heaviest and last time', () => {
  const records = inShownUnit([units('kg'),
    workout('w', TODAY, [{ weight: 60, reps: 5 }, { weight: 140, reps: 3, unit: 'lb' }, { reps: 9 }])]);
  assert.deepEqual(lastSets(records, squat.id), [{ weight: 60, reps: 5 }, { weight: 63.5, reps: 3 }, { reps: 9 }]);
  const [heaviest, atHeaviest] = exerciseCharts(records, squat.id, TODAY);
  assert.equal(heaviest.name, 'Heaviest weight, kg');
  assert.deepEqual([heaviest.chart.points[0].value, atHeaviest.chart.points[0].value], [63.5, 3]);
  assert.equal(setText({ weight: 60, reps: 8 }, 'reps', 'kg'), '60 kg × 8');
  assert.deepEqual(withSetUnit({ reps: 8 }, 'kg'), { reps: 8 });
});

test('logging, removing and switching unit leave other sets and saved records unchanged', () => {
  const sets = [{ weight: 140, reps: 3, unit: 'lb' }, { weight: 60, reps: 5 }];
  const open = workout('now', TODAY, sets, false);
  const before = JSON.stringify(open);
  const records = [units('kg'), open];
  inShownUnit(records);
  assert.equal(JSON.stringify(open), before);
  const added = withSetUnit({ weight: 62, reps: 4 }, 'kg');
  const [logged] = planLogSet([open], 'now', squat.id, added, 2);
  assert.equal(JSON.stringify(logged.value.exercises[0].sets), JSON.stringify([...sets, { weight: 62, reps: 4, unit: 'kg' }]));
  const [removed] = planRemoveSet([logged], 'now', squat.id, 2, 3);
  assert.equal(JSON.stringify(removed), before);
  const [switched, ...others] = planUnit(records, 'lb', TODAY);
  assert.deepEqual([switched.id, others], ['units', []]);
});

test('kg is the unit until another is chosen, and a currency survives a backup', () => {
  assert.equal(preferenceOf([]).weight, 'kg');
  assert.deepEqual(planUnit([], 'kg', TODAY), []);
  assert.deepEqual(planUnit([], 'lb', TODAY)[0].value, { weight: 'lb', unlabelledWeight: 'kg' });
  const [chosen] = planCurrency([], 'PHP', TODAY);
  assert.deepEqual(chosen.value, { currency: 'PHP' });
  const entries = [{ ...chosen, editedAt: AT }];
  assert.deepEqual(parseBackup(JSON.stringify(buildBackup({ entries, settings: [] }))).entries, entries);
});

test('average line needs four readings in 14 days, and breaks over long gaps', () => {
  const days = (...ago) => ago.map((back, index) => ({ ...reading(shiftDay(TODAY, -back), 70 + index) }));
  assert.deepEqual(averagePoints(days(20, 15, 10)), []);
  assert.deepEqual(averagePoints(days(14, 9, 5, 1)), [{ date: '2026-12-25', value: 71.5 }]);
  assert.deepEqual(averagePoints(days(14, 9, 5, 0)), []);
  const records = days(60, 57, 54, 51, 48, 12, 9, 6, 3, 0);
  const chart = weightChart(records, TODAY, 90);
  assert.deepEqual(chart.average.map((run) => run.length), [2, 2]);
  assert.deepEqual(chart.runs, []);
  assert.equal(weightChart(days(20, 10, 0), TODAY, 30).average, undefined);
});

test('normal and month medians need enough readings', () => {
  const of = (...dates) => readingsOf(dates.map((date, index) => reading(date, 70 + index)), 'weight', TODAY);
  assert.equal(recentMedian(of('2026-12-01', '2026-12-08', '2026-12-15'), TODAY, 4), null);
  assert.equal(recentMedian(of('2026-10-01', '2026-12-01', '2026-12-08', '2026-12-15'), TODAY, 4), null);
  assert.equal(recentMedian(of('2026-11-01', '2026-12-01', '2026-12-08', '2026-12-15'), TODAY, 4), 71.5);
  assert.deepEqual(monthMedians(of('2026-11-01', '2026-11-08', '2026-12-01', '2026-12-08', '2026-12-15'), TODAY, WEIGHT_MONTH_READINGS),
    { thisMonth: 73, lastMonth: null });
});

test('comparisons word kg and lb without a singular', () => {
  assert.deepEqual([measured(1, 'kg'), measured(1, 'lb'), measured(1, 'hours')], ['1 kg', '1 lb', '1 hour']);
  const weekly = (start, value) => [0, 7, 14, 21].map((ahead) => reading(shiftDay(start, ahead), value));
  const decision = { id: 'd', trackerId: 'decision', date: '2026-11-14', value: { decision: 'Walk', trackers: ['weight'] } };
  const records = inShownUnit([units('kg'), ...weekly('2026-10-10', 71), ...weekly('2026-11-20', 70)]);
  assert.deepEqual(comparisonOf(decision, records, TODAY).results[0].lines,
    ['71 kg before, 70 kg after, on average.', '1 kg less on average after this decision.']);
});

const file = (entries) => JSON.stringify(buildBackup({ entries, settings: [] }));

test('units, labelled weights and labelled sets survive a backup', () => {
  const entries = [units('lb', 'kg'), reading(TODAY, { amount: 150, unit: 'lb' }), reading('2026-12-25', 70),
    workout('w', TODAY, [{ weight: 140, reps: 3, unit: 'lb' }, { weight: 60, reps: 5 }])];
  assert.deepEqual(parseBackup(file(entries)).entries, entries);
});

test('damaged units are refused', () => {
  const bad = [
    { ...units('kg'), id: 'other' }, units('stone'), units('kg', 'g'), { ...units('kg'), value: null },
    reading(TODAY, { amount: 0, unit: 'kg' }), reading(TODAY, { amount: 70 }), reading(TODAY, { amount: 70, unit: 'st' }),
    reading(TODAY, { amount: '70', unit: 'kg' }), workout('w', TODAY, [{ reps: 3, unit: 'kg' }]),
    workout('w', TODAY, [{ weight: 3, reps: 3, unit: 'st' }]),
    { id: `${TODAY}/water`, trackerId: 'water', date: TODAY, value: { amount: 1, unit: 'kg' }, editedAt: AT },
  ];
  for (const entry of bad) assert.deepEqual(parseBackup(file([entry])), { error: DAMAGED }, JSON.stringify(entry));
});

test('history refuses a taken day and moves a weight unchanged', () => {
  const records = [reading('2026-12-03', { amount: 150, unit: 'lb' }), reading('2026-12-10', 70)];
  assert.deepEqual(planSaveWeight(records, { date: '2026-12-03', value: 71 }), { clash: true, writes: [] });
  assert.deepEqual(planSaveWeight(records, { date: '2026-12-03', from: '2026-12-10' }), { clash: true, writes: [] });
  assert.deepEqual(planSaveWeight(records, { date: '2026-12-10', from: '2026-12-10' }).writes, []);
  const [moved, gone] = planSaveWeight(records, { date: '2026-12-04', from: '2026-12-03' }).writes;
  assert.deepEqual([moved.id, moved.value, gone.id, gone.deleted], ['2026-12-04/weight', records[0].value, records[0].id, true]);
});

test('restoring keeps the earliest first unit, whichever record is newer', () => {
  const chosen = (date, weight, unlabelledWeight) => ({ id: 'units', trackerId: 'units', date, value: { weight, unlabelledWeight } });
  const backup = chosen('2026-01-05', 'lb', 'lb');
  const newPhone = chosen('2026-12-26', 'kg', 'kg');
  const expected = chosen('2026-01-05', 'kg', 'lb');
  assert.deepEqual(restoredUnits(newPhone, backup, newPhone), expected);
  assert.deepEqual(restoredUnits(backup, newPhone, newPhone), expected);
  assert.equal(restoredUnits(undefined, backup, backup), backup);
  const other = { id: 'x', date: '2026-01-01', value: 1 };
  assert.equal(restoredUnits(other, other, other), other);
});

test('a corrected weight remembers the first value, and undoing nothing keeps none', () => {
  const [first] = planSaveWeight([], { date: '2026-12-01', value: 70 }).writes;
  assert.equal(first.was, undefined);
  const [second] = planSaveWeight([first], { date: '2026-12-01', from: '2026-12-01', value: 71 }).writes;
  const [third] = planSaveWeight([second], { date: '2026-12-01', from: '2026-12-01', value: 72, note: 'n' }).writes;
  assert.deepEqual([second.was, third.was, third.note], [70, 70, 'n']);
  assert.equal(planSaveWeight([first], { date: '2026-12-01', value: 69, replace: true }).writes[0].was, 70);
});
