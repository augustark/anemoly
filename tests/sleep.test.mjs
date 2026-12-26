import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SLEEP_TIMES, sleptMinutes, isTooShort, isTooLong, isSleep, hoursWith, hoursWithout, sleepText,
  splitDay, clockQuantiles, clockMinutes, wallMinutesBetween, timeAxis,
  overlaps, wallClock, sleepFromTimes, hoursAfterSaving,
} from '../app/sleep.js';
import { readingsOf, sleepDays, usualSleepTimes, monthMedians, weekdayAndWeekend, napFacts } from '../app/facts.js';
import { shiftDay } from '../app/trackers.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

process.env.TZ = 'Europe/London';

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

const TODAY = '2026-12-26';
// Local times on 26 December unless a day is given; hours past 23 run into the next day.
const at = (hour, minute = 0, day = 26) => new Date(2026, 11, day, hour, minute).toISOString();
const slept = (from, to) => ({ startedAt: from, wokeAt: to });
const longNight = slept(at(-1), at(6));

test('one timed sleep is the night', () => {
  assert.deepEqual(splitDay([longNight], 7), {
    night: { startedAt: longNight.startedAt, wokeAt: longNight.wokeAt, minutes: 420, sleeps: [longNight] },
    typedMinutes: null,
    naps: [],
  });
});

test('breaks of up to two hours belong to the night, before and after, chained', () => {
  const after = slept(at(7, 30), at(8));
  const chained = slept(at(10), at(10, 30));
  const before = slept(at(-4), at(-3));
  const { night, naps } = splitDay([chained, longNight, after, before], 9);
  assert.deepEqual(night.sleeps, [before, longNight, after, chained]);
  assert.equal(night.startedAt, before.startedAt);
  assert.equal(night.wokeAt, chained.wokeAt);
  assert.equal(night.minutes, 540);
  assert.deepEqual(naps, []);
});

test('a break just over two hours makes a nap', () => {
  const nap = slept(at(8, 1), at(8, 21));
  const { night, naps } = splitDay([nap, longNight], 7.33);
  assert.deepEqual(naps, [nap]);
  assert.equal(night.minutes, 420);
});

test('a night that was only typed leaves every timed sleep a nap', () => {
  const nap = slept(at(13), at(13, 20));
  assert.deepEqual(splitDay([nap], 7.83), { night: null, typedMinutes: 450, naps: [nap] });
  assert.deepEqual(splitDay([], 7), { night: null, typedMinutes: 420, naps: [] });
  assert.deepEqual(splitDay([], null), { night: null, typedMinutes: null, naps: [] });
});

test('equal, identical and overlapping sleeps do not break the split', () => {
  const morning = slept(at(0), at(3));
  const evening = slept(at(14), at(17));
  const equal = splitDay([evening, morning], 6);
  assert.deepEqual(equal.night.sleeps, [morning]);
  assert.deepEqual(equal.naps, [evening]);
  assert.equal(splitDay([longNight, { ...longNight }], 14).night.sleeps.length, 2);
  const inside = slept(at(1), at(2));
  assert.equal(splitDay([longNight, inside], 8).night.wokeAt, longNight.wokeAt);
});

test('hours smaller than the naps fall back to the timed night', () => {
  const nap = slept(at(13), at(14));
  assert.equal(splitDay([longNight, nap], 0.5).night.minutes, 420);
  assert.equal(splitDay([longNight], null).night.minutes, 420);
});

test('clock medians go round midnight and stay in the daytime', () => {
  assert.deepEqual(clockQuantiles([23 * 60 + 50, 10], [0.5]), [0]);
  assert.deepEqual(clockQuantiles([11 * 60 + 50, 12 * 60 + 10], [0.5]), [12 * 60]);
  assert.deepEqual(clockQuantiles([23 * 60, 23 * 60 + 30, 0, 30, 60], [0.25, 0.5, 0.75]), [23 * 60 + 30, 0, 30]);
});

test('the time axis covers nights over midnight and daytime sleep', () => {
  const axis = timeAxis([{ start: 23 * 60, length: 480 }, { start: 30, length: 360 }]);
  assert.deepEqual(axis.place(23 * 60, 480), { left: 0, width: 1 });
  assert.deepEqual(axis.ticks.map(({ clock }) => clock), [0, 180, 360]);
  assert.equal(timeAxis([{ start: 9 * 60, length: 480 }]).place(9 * 60, 480).width, 1);
});

test('a DST night is measured by the wall clock for drawing and by elapsed time for length', () => {
  const night = slept('2026-03-28T23:00:00.000Z', '2026-03-29T06:00:00.000Z');
  assert.equal(sleptMinutes(night), 420);
  assert.equal(wallMinutesBetween(night.startedAt, night.wokeAt), 480);
  assert.equal(clockMinutes(night.wokeAt), 7 * 60);
});

test('typed times cross midnight only when falling asleep is the later clock time', () => {
  assert.deepEqual(sleepFromTimes('2026-12-26', '23:00', '06:00'), longNight);
  assert.deepEqual(sleepFromTimes('2026-12-26', '13:00', '13:20'), slept(at(13), at(13, 20)));
  assert.ok(!isSleep(sleepFromTimes('2026-12-26', '06:00', '06:00')));
});

test('changing one time leaves the other timestamp exactly as it was', () => {
  // 01:30 for the second time, after the clocks went back.
  const original = slept('2026-10-25T01:30:20.000Z', '2026-10-25T07:00:40.000Z');
  assert.deepEqual(wallClock(original.startedAt), { date: '2026-10-25', time: '01:30' });
  assert.deepEqual(sleepFromTimes('2026-10-25', '01:30', '07:00', original), original);
  assert.deepEqual(sleepFromTimes('2026-10-25', '01:30', '08:00', original),
    slept(original.startedAt, '2026-10-25T08:00:00.000Z'));
});

test('sleeps that only touch do not overlap', () => {
  assert.ok(overlaps(longNight, slept(at(5), at(7))));
  assert.ok(overlaps(longNight, slept(at(1), at(2))));
  assert.ok(!overlaps(longNight, slept(at(6), at(7))));
});

test('saving a sleep updates the hours of its day', () => {
  const nap = slept(at(13), at(13, 20));
  const later = slept(at(-1), at(7));
  assert.equal(hoursAfterSaving(null, [], longNight), 7);
  assert.equal(hoursAfterSaving(7, [longNight], nap), 7.33);
  assert.equal(hoursAfterSaving(7.33, [longNight, nap], later, longNight), 8.33);
  assert.equal(hoursAfterSaving(6.5, [longNight], later, longNight), 7.5);
  assert.equal(hoursAfterSaving(0.5, [longNight], slept(at(0), at(6)), longNight), 6);
});

test('times for a night that was only typed replace its hours, and a nap adds to them', () => {
  const nap = slept(at(13), at(13, 20));
  assert.equal(hoursAfterSaving(7.5, [], longNight), 7);
  assert.equal(hoursAfterSaving(7.5, [], nap), 7.83);
  assert.equal(hoursAfterSaving(7.83, [nap], longNight), 7.33);
  const firstPart = slept(at(-1), at(2));
  const secondPart = slept(at(2, 30), at(6, 30));
  assert.equal(hoursAfterSaving(hoursAfterSaving(7.5, [], firstPart), [firstPart], secondPart), 7);
});

const record = (trackerId, date, value, id = `${date}/${trackerId}/${JSON.stringify(value)}`) => ({ id, trackerId, date, value });
const hoursRecords = (entries) => entries.map(([date, hours]) => record('sleep', date, hours));
const timedNight = (daysAgo) => record(SLEEP_TIMES.id, shiftDay(TODAY, -daysAgo),
  slept(at(-1, 0, 26 - daysAgo), at(6, 0, 26 - daysAgo)));
const readings = (entries) => readingsOf(hoursRecords(entries), 'sleep', TODAY);
const back = (count, hours = 7) => Array.from({ length: count }, (_, index) => [shiftDay(TODAY, -index - 1), hours]);

test('usual times need seven timed nights in eight weeks', () => {
  const times = (nights) => usualSleepTimes(sleepDays(nights.map(timedNight), TODAY), TODAY);
  assert.equal(times([0, 1, 2, 3, 4, 5]), null);
  assert.equal(times([0, 1, 2, 3, 4, 5, 70]), null);
  assert.deepEqual(times([0, 1, 2, 3, 4, 5, 6]), { bed: 23 * 60, wake: 6 * 60, bedFrom: 23 * 60, bedTo: 23 * 60 });
});

test('a month needs five logged days', () => {
  const entries = [1, 2, 3, 4, 5].map((day) => [`2026-12-0${day}`, day]);
  const november = [1, 2, 3, 4].map((day) => [`2026-11-0${day}`, 8]);
  assert.deepEqual(monthMedians(readings([...november, ...entries]), TODAY), { thisMonth: 3, lastMonth: null });
  assert.equal(monthMedians(readings(entries.slice(1)), TODAY).thisMonth, null);
});

test('weekdays and weekends go by wake day and need four of each', () => {
  const weekdayDates = [14, 15, 16, 17].map((day) => [`2026-12-${day}`, 6]);
  const weekendDates = [12, 13, 19, 20].map((day) => [`2026-12-${day}`, 9]);
  assert.deepEqual(weekdayAndWeekend(readings([...weekdayDates, ...weekendDates]), TODAY), { weekdays: 6, weekends: 9 });
  assert.deepEqual(weekdayAndWeekend(readings([...weekdayDates.slice(1), ...weekendDates.slice(1)]), TODAY),
    { weekdays: null, weekends: null });
  assert.equal(weekdayAndWeekend(readings(back(3)), TODAY).weekdays, null);
});

test('nap days are counted by month and a usual length needs three timed naps', () => {
  const nap = (date, minutes) => [
    record(SLEEP_TIMES.id, date, slept(at(13), at(13, minutes))),
    record('sleep', date, 7),
  ];
  const two = [...nap('2026-12-20', 20), ...nap('2026-11-20', 30)];
  assert.deepEqual(napFacts(sleepDays(two, TODAY), TODAY), { thisMonth: 1, lastMonth: 1, usualMinutes: null });
  assert.equal(napFacts(sleepDays([...two, ...nap('2026-12-21', 40)], TODAY), TODAY).usualMinutes, 30);
});
