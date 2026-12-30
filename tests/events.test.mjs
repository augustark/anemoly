import test from 'node:test';
import assert from 'node:assert/strict';
import { eventValue, eventProblem, occurrences, eventDetail, splitEvent } from '../app/events.js';
import { clockText } from '../app/sleep.js';

const event = (date, value) => ({ date, value: { name: 'E', ...value } });
const starts = (record, from, to) => occurrences(record, from, to).map(({ start }) => start);

test('monthly and yearly repeats count from the original start, so they clamp without drifting', () => {
  assert.deepEqual(starts(event('2027-01-31', { repeat: 'month' }), '2027-01-01', '2027-04-30'),
    ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  const leap = event('2024-02-29', { repeat: 'year' });
  assert.deepEqual(starts(leap, '2027-02-01', '2027-02-28'), ['2027-02-28']);
  assert.deepEqual(starts(leap, '2028-02-01', '2028-02-29'), ['2028-02-29']);
  assert.deepEqual(starts(event('1900-01-31', { repeat: 'month' }), '2400-02-01', '2400-02-29'), ['2400-02-29']);
});

test('a fortnight crosses the year, and until is inclusive', () => {
  const fortnight = event('2026-12-21', { repeat: '2 weeks' });
  assert.deepEqual(starts(fortnight, '2026-12-01', '2027-01-31'), ['2026-12-21', '2027-01-04', '2027-01-18']);
  assert.deepEqual(starts({ ...fortnight, value: { ...fortnight.value, until: '2027-01-04' } }, '2026-12-01', '2027-01-31'),
    ['2026-12-21', '2027-01-04']);
});

test('an old weekly event keeps its weekday, and a range reaches in from before the window', () => {
  // 1 January 2001 and 7 January 2030 are both Mondays.
  assert.deepEqual(starts(event('2001-01-01', { repeat: 'week' }), '2030-01-01', '2030-01-10'), ['2030-01-07']);
  const trip = event('2026-12-28', { endDate: '2027-01-03' });
  assert.deepEqual(occurrences(trip, '2027-01-01', '2027-01-31'), [{ start: '2026-12-28', end: '2027-01-03' }]);
  assert.deepEqual(occurrences(trip, '2027-02-01', '2027-02-28'), []);
});

test('empty fields are omitted', () => {
  const blank = { name: ' A ', endDate: '2026-12-26', time: '', repeat: '', until: '2027-01-01' };
  assert.deepEqual(eventValue(blank, '2026-12-26'), { name: 'A' });
});

test('each rule has its message, and a repeat may not overlap itself', () => {
  const problem = (value) => eventProblem({ name: 'E', ...value }, '2026-12-26');
  assert.equal(problem({}), undefined);
  assert.equal(problem({ name: '' }), 'Enter a name.');
  assert.equal(problem({ name: 'x'.repeat(81) }), 'Use at most 80 characters.');
  assert.equal(eventProblem({ name: 'E' }, ''), 'Choose a date.');
  assert.equal(eventProblem({ name: 'E' }, '20266-12-26'), 'Choose a date.');
  assert.equal(problem({ endDate: '2026-12-25' }), "The last day can't be before the date.");
  assert.equal(problem({ time: '24:00' }), 'Choose a time.');
  assert.equal(problem({ repeat: 'day' }), 'Choose how often it repeats.');
  assert.equal(problem({ until: '2027-01-01' }), 'Choose a repeat to use "Repeat until".');
  assert.equal(problem({ repeat: 'week', until: '2026-12-25' }), '"Repeat until" can\'t be before the date.');
  assert.equal(problem({ repeat: 'week', until: '2026-12-26' }), undefined);
  assert.equal(problem({ repeat: 'week', endDate: '2027-01-01' }), undefined);
  assert.match(problem({ repeat: 'week', endDate: '2027-01-02' }), /too long/);
  assert.equal(problem({ repeat: 'month', endDate: '2027-01-22' }), undefined);
  assert.match(problem({ repeat: 'month', endDate: '2027-01-23' }), /too long/);
});

test('the detail line', () => {
  assert.equal(eventDetail(event('2026-12-28', {}), '2026-12-28', '2026-12-28'), '');
  const record = event('2026-12-28', { endDate: '2027-01-03', time: '14:30', repeat: 'month', until: '2027-03-03' });
  assert.equal(eventDetail(record, '2026-12-28', '2026-12-29'),
    `${clockText(870)}, 28 Dec 2026 to 3 Jan 2027, day 2 of 7, every month until 3 Mar 2027`);
});

test('end time, place, note, reminder and skipped dates are kept only where they mean something', () => {
  const fields = { name: 'E', time: '23:00', endTime: '01:00', endDate: '2027-01-02', place: ' Hall ', reminder: '10m', repeat: 'week', skipped: ['2027-01-08'] };
  const value = eventValue(fields, '2027-01-01');
  assert.equal(value.place, 'Hall');
  assert.equal(eventProblem(value, '2027-01-01'), undefined);
  assert.deepEqual(starts({ date: '2027-01-01', value }, '2027-01-01', '2027-01-15'), ['2027-01-01', '2027-01-15']);
  assert.equal(eventValue({ name: 'E', endTime: '01:00', skipped: ['2027-01-08'] }, '2027-01-01').endTime, undefined);
  assert.equal(eventProblem({ name: 'E', time: '10:00', endTime: '09:00' }, '2027-01-01'), 'The end must be after the start.');
  assert.equal(eventProblem({ name: 'E', reminder: '10m' }, '2027-01-01'), 'Choose a reminder.');
});

test('splitEvent changes one date or it and later ones', () => {
  const weekly = { id: 'a', trackerId: 'event', date: '2026-12-01', value: { name: 'Class', repeat: 'week', until: '2026-12-29' } };
  const [one, copy] = splitEvent(weekly, '2026-12-08', {}, 'b');
  assert.deepEqual(one.value.skipped, ['2026-12-08']);
  assert.deepEqual(copy, { id: 'b', trackerId: 'event', date: '2026-12-08', value: { name: 'Class' } });
  const [old, rest] = splitEvent(weekly, '2026-12-15', { later: true }, 'c');
  assert.equal(old.value.until, '2026-12-14');
  assert.equal(rest.value.repeat, 'week');
  assert.equal(splitEvent(weekly, '2026-12-01', { later: true })[0].deleted, true);
});
