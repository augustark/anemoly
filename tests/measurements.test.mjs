import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PART_KEYS, chosenParts, planTogglePart, readingsOfPart, lastMeasured, parseMeasurements, planMeasure,
  planEditMeasurement, shownLength, measurementId,
} from '../app/measurements.js';
import {
  CM_PER_IN, convertLength, inShownUnit, planUnit, planLength, restoredUnits, savedWeight, shownWeight,
} from '../app/units.js';
import { buildBackup, parseBackup, DAMAGED, TOO_NEW } from '../app/backup.js';

const TODAY = '2026-12-26';
const AT = '2026-12-26T10:00:00.000Z';

const reading = (date, part, length, unit = 'cm') => ({
  id: measurementId(date, part), trackerId: 'measurement', date, value: { part, length, unit }, editedAt: AT,
});
const chosen = (parts) =>
  ({ id: 'measured-parts', trackerId: 'measured-parts', date: TODAY, value: { parts }, editedAt: AT });
const units = (value, date = TODAY) => ({ id: 'units', trackerId: 'units', date, value, editedAt: AT });
const file = (entries) => JSON.stringify(buildBackup({ entries, settings: [] }));

test('converts to a tenth, and leaves the same unit as saved', () => {
  assert.equal(CM_PER_IN, 2.54);
  assert.equal(convertLength(32, 'in', 'cm'), 81.3);
  assert.equal(convertLength(81.3, 'cm', 'in'), 32);
  assert.equal(shownLength({ length: 81.27, unit: 'cm' }, 'cm'), 81.27);
});

test('saving stores only filled fields, replacing that part of that day', () => {
  const { lengths } = parseMeasurements({ waist: '80,5', hips: '  ' }, 'cm');
  assert.deepEqual(planMeasure(TODAY, lengths).map(({ id, value }) => [id, value]),
    [[`${TODAY}-measurement-waist`, { part: 'waist', length: 80.5, unit: 'cm' }]]);
  assert.deepEqual(parseMeasurements({}, 'cm'), { lengths: [] });
  assert.deepEqual(parseMeasurements({ waist: '80', neck: '201' }, 'in'),
    { error: 'Neck: Enter a number from 0 to 200.', part: 'neck' });
  assert.match(parseMeasurements({ hips: '0' }, 'cm').error, /^Hips: /);
});

test('editing refuses a taken day and moves an untouched value with its unit', () => {
  const records = [reading('2026-12-03', 'waist', 32, 'in'), reading('2026-12-10', 'waist', 80),
    reading('2026-12-04', 'hips', 90)];
  const id = records[0].id;
  assert.deepEqual(planEditMeasurement(records, { id, date: '2026-12-10' }), { clash: true, writes: [] });
  assert.deepEqual(planEditMeasurement(records, { id, date: '2026-12-03' }).writes, []);
  const [moved, gone] = planEditMeasurement(records, { id, date: '2026-12-04' }).writes;
  assert.deepEqual([moved.value, moved.date, gone.id, gone.deleted], [records[0].value, '2026-12-04', id, true]);
});

test('a part turned off keeps its readings and does not count as last measured', () => {
  const [on] = planTogglePart([], 'waist', '2026-12-01');
  const [both] = planTogglePart([on], 'hips', TODAY);
  const records = [both, reading('2026-12-03', 'waist', 80), reading('2026-12-20', 'hips', 90)];
  assert.equal(lastMeasured(records, chosenParts(records), TODAY), '2026-12-20');
  const [off] = planTogglePart(records, 'hips', TODAY);
  const after = [off, ...records.slice(1)];
  assert.deepEqual([off.date, chosenParts(after)], ['2026-12-01', ['waist']]);
  assert.equal(lastMeasured(after, chosenParts(after), TODAY), '2026-12-03');
  assert.equal(readingsOfPart(after, 'hips', TODAY).length, 1);
  assert.equal(lastMeasured(after, [], TODAY), undefined);
});

test('a length choice alone leaves weights without a unit', () => {
  const [length] = planLength([], 'in', '2026-12-01');
  assert.deepEqual(length.value, { length: 'in' });
  const weight = { id: `${TODAY}/weight`, trackerId: 'weight', date: TODAY, value: 70 };
  const records = [length, weight];
  assert.equal(inShownUnit(records), records);
  assert.equal(shownWeight(70, length.value), 70);
  assert.equal(savedWeight(70, length.value), 70);
  const [both] = planUnit(records, 'lb', TODAY);
  assert.deepEqual([both.date, both.value], [TODAY, { length: 'in', weight: 'lb', unlabelledWeight: 'lb' }]);
  const [switched] = planLength([both], 'cm', TODAY);
  assert.deepEqual(switched.value, { length: 'cm', weight: 'lb', unlabelledWeight: 'lb' });
});

test('restoring keeps the weight choice when only one side has one', () => {
  const lengthOnly = units({ length: 'in' }, '2026-01-01');
  const weightOnly = units({ weight: 'kg', unlabelledWeight: 'lb' }, '2026-06-01');
  const expected = units({ weight: 'kg', unlabelledWeight: 'lb', length: 'in' }, '2026-06-01');
  assert.deepEqual(restoredUnits(lengthOnly, weightOnly, lengthOnly), expected);
  assert.deepEqual(restoredUnits(weightOnly, lengthOnly, lengthOnly), expected);
});

test('parts, readings and unit choices survive a backup', () => {
  const entries = [units({ length: 'in' }), chosen([]), reading(TODAY, 'left-calf', 15.25, 'in'),
    { ...reading('2026-12-01', 'waist', 1), value: null, deleted: true }];
  assert.deepEqual(parseBackup(file(entries)).entries, entries);
  const older = [units({ weight: 'kg', unlabelledWeight: 'lb' })];
  assert.deepEqual(parseBackup(file(older)).entries, older);
  assert.deepEqual(parseBackup(file([chosen([...PART_KEYS])])).entries, [chosen(PART_KEYS)]);
});

test('damaged or newer measurements are refused', () => {
  const good = reading(TODAY, 'waist', 80);
  const damaged = [
    { ...good, id: 'other' }, { ...good, date: '2026-12-25' }, reading(TODAY, 'waist', 0),
    reading(TODAY, 'waist', 501), reading(TODAY, 'waist', 201, 'in'), reading(TODAY, 'waist', '80'),
    reading(TODAY, 'waist', 80, 'm'), { ...good, value: null }, { ...chosen([]), id: 'other' },
    chosen(['waist', 'waist']), chosen('waist'), units({}), units({ length: 'm' }),
    units({ weight: 'kg', length: 'cm' }), units({ unlabelledWeight: 'kg', length: 'cm' }),
  ];
  for (const entry of damaged) assert.deepEqual(parseBackup(file([entry])), { error: DAMAGED }, JSON.stringify(entry));
  for (const entry of [chosen(['wrist']), reading(TODAY, 'wrist', 17)]) {
    assert.deepEqual(parseBackup(file([entry])), { error: TOO_NEW });
  }
});

test('Weight and Training both open Measurements', async () => {
  globalThis.ResizeObserver = class {};
  globalThis.localStorage = { getItem: () => null };
  globalThis.document = { getElementById: () => ({}), addEventListener() {} };
  const { trackerPageFor } = await import('../app/trackerpage.js');
  assert.equal(trackerPageFor('#/tracker/weight/measurements').nav, 'weight');
  assert.equal(trackerPageFor('#/tracker/training/measurements').nav, 'training');
});
