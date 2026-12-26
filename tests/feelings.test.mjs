import test from 'node:test';
import assert from 'node:assert/strict';
import { FEELINGS, feelingDays, reasonChoices, matchReason, planDetails, planClearing } from '../app/feelings.js';
import { commonLevels, levelsByWeekday, levelsByTag, reasonsByLevel, readingsOf } from '../app/facts.js';
import { shiftDay } from '../app/trackers.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

const TODAY = '2026-12-26';
const AT = '2026-12-26T10:00:00.000Z';
const [mood, , stress] = FEELINGS;

const record = (trackerId, date, value) => ({ id: `${date}/${trackerId}`, trackerId, date, value, editedAt: AT });
const restored = (...entries) => parseBackup(JSON.stringify(buildBackup({ entries, settings: [] })));

test('reasons and notes survive a backup, and one without them still reads', () => {
  const entries = [
    record('stress', TODAY, 'High'),
    record('stress-details', TODAY, { reasons: ['Work', 'Commute'], note: 'Late train' }),
    record('mood-details', TODAY, { note: 'Fine' }),
    record('energy-details', TODAY, { reasons: ['Sleep'] }),
    { ...record('mood-details', '2026-12-25', null), deleted: true },
  ];
  assert.deepEqual(restored(...entries).entries, entries);
  assert.deepEqual(restored(record('mood', TODAY, 'Good')).entries, [record('mood', TODAY, 'Good')]);
});

test('damaged details are refused', () => {
  const bad = [
    null, 'Work', {}, { reasons: [] }, { reasons: 'Work' }, { reasons: ['Work', 'Work'] }, { reasons: [' '] },
    { reasons: [3] }, { reasons: ['x'.repeat(41)] }, { note: '  ' }, { note: 'x'.repeat(501) }, { reasons: [], note: 'a' },
  ];
  for (const value of bad) assert.deepEqual(restored(record('mood-details', TODAY, value)), { error: DAMAGED }, JSON.stringify(value));
});

test('own reasons come from saved details, sorted, and match ignoring case and spaces', () => {
  const records = [
    record('mood', TODAY, 'Good'),
    record('mood-details', TODAY, { reasons: ['Commute', 'Work'] }),
    record('stress-details', TODAY, { reasons: ['Orphaned'] }),
  ];
  const choices = reasonChoices(records, TODAY);
  assert.deepEqual(choices, ['Commute', 'Health', 'Money', 'People', 'Sleep', 'Work']);
  assert.equal(matchReason(choices, '  commute '), 'Commute');
  assert.equal(matchReason(choices, ' Garden '), 'Garden');
  assert.equal(matchReason(choices, '   '), null);
});

test('details change the saved record, and go with the reading', () => {
  const saved = record('mood-details', TODAY, { reasons: ['Work'], note: 'a' });
  const [kept] = planDetails(mood, TODAY, [saved], (current) => ({ ...current, note: '  ' }));
  assert.deepEqual(kept.value, { reasons: ['Work'] });
  assert.equal(planDetails(mood, TODAY, [saved], () => ({ reasons: [] }))[0].deleted, true);
  assert.deepEqual(planDetails(mood, TODAY, [], () => ({})), []);
  assert.deepEqual(planClearing(mood, TODAY, [saved]).map(({ trackerId, deleted }) => [trackerId, deleted]),
    [['mood', true], ['mood-details', true]]);
  assert.equal(planClearing(mood, TODAY, []).length, 1);
});

const monthOf = (levels, month = '2026-12') =>
  new Map(levels.map((level, index) => [`${month}-${String(index + 1).padStart(2, '0')}`, level]));

test('most common reading needs five days and lists ties', () => {
  const readings = new Map([...monthOf(['Low', 'Low', 'Low', 'Low'], '2026-11'), ...monthOf(['Good', 'Good', 'Flat', 'Flat', 'Low'])]);
  assert.deepEqual(commonLevels(mood, readings, TODAY), { thisMonth: ['Flat', 'Good'], lastMonth: null });
});

test('weekday counts appear after four weeks and cover eight', () => {
  const readingsFrom = (daysAgo) => new Map(daysAgo.map((days) => [shiftDay(TODAY, -days), 'High']));
  assert.equal(levelsByWeekday(stress, readingsFrom([27, 1]), TODAY), null);
  const counts = levelsByWeekday(stress, readingsFrom([63, 28, 7, 0]), TODAY);
  assert.deepEqual(counts.flatMap((row, day) => (row[2] ? [[day, row]] : [])), [[5, [0, 0, 2]]]);
});

test('tagged days are counted by tag', () => {
  const readings = monthOf(['Low', 'High', 'High']);
  const tags = new Map([['2026-12-01', 'Travel'], ['2026-12-02', 'Sick'], ['2026-12-03', 'Travel'], ['2026-12-09', 'Event']]);
  assert.deepEqual(levelsByTag(stress, readings, tags), [{ tag: 'Sick', counts: [0, 0, 1] }, { tag: 'Travel', counts: [1, 0, 1] }]);
});

test('reasons are counted over days that have one, from three such days', () => {
  const day = (number, level, reasons) => [
    record('stress', `2026-12-0${number}`, level),
    ...(reasons ? [record('stress-details', `2026-12-0${number}`, { reasons })] : []),
  ];
  const records = [
    ...day(1, 'High', ['Work']), ...day(2, 'High', ['Money', 'Work']), ...day(3, 'High', ['Health']), ...day(4, 'High'),
    ...day(5, 'Low', ['Sleep']), ...day(6, 'Low', ['Sleep']),
    record('stress-details', '2026-12-07', { reasons: ['Work'] }),
  ];
  const days = feelingDays(records, stress, TODAY);
  assert.equal(readingsOf(records, 'stress', TODAY).size, 6);
  assert.deepEqual(reasonsByLevel(stress, days), [{
    level: 'High',
    days: 3,
    reasons: [{ reason: 'Work', count: 2 }, { reason: 'Health', count: 1 }, { reason: 'Money', count: 1 }],
  }]);
});
