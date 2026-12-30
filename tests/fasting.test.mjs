import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FAST_TIMES, fastText, startText, fastFromTimes, planSaveFast, planRemoveFast, planRemoveDay, planTapDay,
  fastList, fastLengths, usualFastTimes, weeklyFastCounts,
} from '../app/fasting.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

process.env.TZ = 'Europe/London';

const TODAY = '2026-12-26';
const AT = '2026-12-26T12:00:00.000Z';
const NOW = Date.parse('2027-01-02T12:00:00.000Z');
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
const fast = (from, to) => ({ startedAt: from, endedAt: to });
const timed = (id, date, value) => ({ id, trackerId: FAST_TIMES.id, date, value, editedAt: AT });
const day = (date) => ({ id: `${date}/fasting`, trackerId: 'fasting', date, value: true, editedAt: AT });
const long = fast(at(23, 20), at(24, 12));
const monthEnd = fast('2026-11-30T20:00:00.000Z', '2026-12-02T12:00:00.000Z');

const save = (records, value, id) => planSaveFast(records, value, { id, newId: 'new', now: NOW });
const written = ({ writes }) => writes.map(({ trackerId, date, deleted }) => `${deleted ? '-' : '+'}${trackerId} ${date}`);

test('a fast counts on the day it ends, past 24 hours and over a month end', () => {
  assert.deepEqual(written(save([], long)), ['+fast-times 2026-12-24', '+fasting 2026-12-24']);
  assert.deepEqual(written(save([], monthEnd)), ['+fast-times 2026-12-02', '+fasting 2026-12-02']);
  assert.match(fastText(monthEnd, TODAY), /^Mon 30 Nov, .+ to Wed 2 Dec, .+, 40 h$/);
  assert.match(startText(at(24, 20, 10), TODAY), /^Thu 24 Dec, /);
  assert.doesNotMatch(startText(at(26, 8), TODAY), /Dec/);
});

test('the day reading is kept, moved and removed with its timed fasts', () => {
  const first = timed('a', '2026-12-24', long);
  const second = timed('b', '2026-12-24', fast(at(24, 13), at(24, 20)));
  assert.deepEqual(written(save([day('2026-12-24')], long)), ['+fast-times 2026-12-24']);

  const moved = fast(long.startedAt, at(25, 12));
  assert.deepEqual(written(save([first, day('2026-12-24')], moved, 'a')),
    ['+fast-times 2026-12-25', '+fasting 2026-12-25', '-fasting 2026-12-24']);
  const early = fast(at(22, 8), at(22, 20));
  assert.deepEqual(written(save([first, second, day('2026-12-24')], early, 'a')),
    ['+fast-times 2026-12-22', '+fasting 2026-12-22']);

  assert.deepEqual(written(planRemoveFast([first, second, day('2026-12-24')], 'a')), ['-fast-times 2026-12-24']);
  assert.deepEqual(written(planRemoveFast([first, day('2026-12-24')], 'a')), ['-fast-times 2026-12-24', '-fasting 2026-12-24']);
});

test('refusals write nothing', () => {
  const records = [timed('a', '2026-12-24', long), day('2026-12-24')];
  const refused = (value, message, id) => {
    const plan = save(records, value, id);
    assert.match(plan.problem, message);
    assert.deepEqual(plan.writes, []);
  };
  refused(fast(at(24, 11), at(24, 15)), /overlaps another fast, Wed 23 Dec/);
  refused(fast(at(30, 1), '2027-01-03T12:00:00.000Z'), /still to come/);
  refused(fast(at(25, 1), at(25, 1)), /after the start/);
  refused(fast('2026-11-01T00:00:00.000Z', '2026-12-01T00:01:00.000Z'), /30 days/);
  assert.equal(save(records, fast(at(24, 12), at(24, 15))).problem, undefined);
  assert.equal(save(records, long, 'a').problem, undefined);

  for (const plan of [planRemoveDay(records, '2026-12-24'), planTapDay(records, '2026-12-24')]) {
    assert.equal(plan.problem, 'This day has a timed fast. Remove that first.');
    assert.deepEqual(plan.writes, []);
  }
  assert.deepEqual(written(planTapDay([], '2026-12-25')), ['+fasting 2026-12-25']);
  assert.deepEqual(written(planTapDay([day('2026-12-25')], '2026-12-25')), ['-fasting 2026-12-25']);
});

test('untouched times keep their timestamps', () => {
  // 01:30 for the second time, after the clocks went back.
  const original = fast('2026-10-25T01:30:20.000Z', '2026-10-26T07:00:40.000Z');
  const start = { date: '2026-10-25', time: '01:30' };
  assert.deepEqual(fastFromTimes(start, { date: '2026-10-26', time: '07:00' }, original), original);
  assert.deepEqual(fastFromTimes(start, { date: '2026-10-26', time: '08:00' }, original),
    fast(original.startedAt, '2026-10-26T08:00:00.000Z'));
});

const onDay = (date, hours) => timed(`${date}-${hours}`, `2026-12-${String(date).padStart(2, '0')}`, fast(at(date, 1), at(date, 1 + hours)));

test('lengths need three timed fasts and times need five', () => {
  const two = [onDay(1, 12), onDay(2, 14), day('2026-12-03')];
  assert.deepEqual(fastLengths(two, TODAY), { usual: null, thisMonth: null, lastMonth: null });
  const four = [...two, onDay(4, 18), onDay(5, 16)];
  assert.deepEqual(fastLengths(four, TODAY), { usual: 900, thisMonth: 900, lastMonth: null });
  assert.equal(usualFastTimes(four, TODAY), null);
  assert.deepEqual(usualFastTimes([...four, onDay(6, 16)], TODAY), { start: 60, end: 17 * 60 });
});

test('a week counts every timed fast and an untimed day once', () => {
  const records = [onDay(21, 2), timed('later', '2026-12-21', fast(at(21, 10), at(21, 12))), day('2026-12-21'),
    day('2026-12-22'), day('2026-12-20')];
  assert.deepEqual(weeklyFastCounts(records, TODAY).map(({ count }) => count), [3, 1, 0, 0]);
  assert.deepEqual(fastList(records, TODAY).map(({ date, entry }) => entry?.id ?? date),
    ['2026-12-22', 'later', '21-2', '2026-12-20']);
});

test('timed fasts survive a backup, damaged ones are refused, and older backups restore', () => {
  const restored = (entries) => parseBackup(JSON.stringify(buildBackup({ entries, settings: [] })));
  const entries = [timed('a', '2026-12-24', long), day('2026-12-24')];
  assert.deepEqual(restored(entries).entries, entries);
  assert.deepEqual(restored([day('2026-12-24')]).entries, [day('2026-12-24')]);
  const bad = [null, {}, { startedAt: long.startedAt }, { ...long, endedAt: 'noon' }, fast(long.endedAt, long.startedAt),
    fast('2026-11-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z')];
  for (const value of bad) assert.deepEqual(restored([timed('a', '2026-12-24', value)]), { error: DAMAGED });
  assert.deepEqual(restored([timed('a/b', '2026-12-24', long)]), { error: DAMAGED });
});

test('the fasting pages have routes', async () => {
  globalThis.ResizeObserver = class {};
  globalThis.matchMedia = () => ({});
  globalThis.localStorage = { getItem: () => null };
  globalThis.document = { getElementById: () => ({}), addEventListener() {} };
  const { trackerPageFor } = await import('../app/trackerpage.js');
  for (const path of ['', '/history', '/patterns']) assert.equal(trackerPageFor(`#/tracker/fasting${path}`).nav, 'fasting');
  assert.equal(trackerPageFor('#/tracker/fasting/nope'), undefined);
});
