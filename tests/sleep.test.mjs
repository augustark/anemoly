import test from 'node:test';
import assert from 'node:assert/strict';
import { SLEEP_TIMES, sleptMinutes, isTooShort, isTooLong, isSleep, hoursWith, hoursWithout, sleepText } from '../app/sleep.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

const night = { startedAt: '2026-12-26T23:10:00.000Z', wokeAt: '2026-12-27T06:40:00.000Z' };
const nap = { startedAt: '2026-12-27T13:00:00.000Z', wokeAt: '2026-12-27T13:20:00.000Z' };
const lasting = (ms) => ({ startedAt: night.startedAt, wokeAt: new Date(Date.parse(night.startedAt) + ms).toISOString() });
const HOUR = 3_600_000;

test('a night is counted across midnight', () => {
  assert.equal(sleptMinutes(night), 450);
  assert.equal(hoursWith(null, night), 7.5);
  assert.match(sleepText(night), /, 7 h 30 min$/);
  assert.match(sleepText(nap), /, 20 min$/);
  assert.match(sleepText(lasting(8 * HOUR)), /, 8 h$/);
});

test('a nap adds to the day, and removing it takes only the nap away', () => {
  assert.equal(hoursWith(7.5, nap), 7.83);
  assert.equal(hoursWithout(7.83, nap), 7.5);
  assert.equal(hoursWithout(7.5, night), null);
  assert.equal(hoursWithout(null, night), null);
  assert.equal(hoursWith(20, night), 24);
});

test('a mistaken tap, a forgotten timer and a clock set back are not sleeps', () => {
  assert.ok(isTooShort(lasting(10_000)));
  assert.ok(isTooShort(lasting(-HOUR)));
  assert.ok(isTooLong(lasting(25 * HOUR)));
  assert.ok(isSleep(lasting(24 * HOUR)));
  for (const bad of [lasting(0), lasting(-HOUR), lasting(25 * HOUR)]) assert.ok(!isSleep(bad));
});

test('sleep times survive a backup, and damaged ones are refused', () => {
  const entry = (value) => ({ id: 'a', trackerId: SLEEP_TIMES.id, date: '2026-12-27', value, editedAt: night.wokeAt });
  const restored = (value) => parseBackup(JSON.stringify(buildBackup({ entries: [entry(value)], settings: [] })));
  assert.deepEqual(restored(night).entries, [entry(night)]);
  for (const bad of [null, 7.5, {}, { startedAt: night.startedAt }, { ...night, wokeAt: 'morning' }, lasting(-HOUR), lasting(25 * HOUR)]) {
    assert.deepEqual(restored(bad), { error: DAMAGED });
  }
});
