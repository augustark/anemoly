import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKERS } from '../app/trackers.js';
import { latestReading } from '../app/conditions.js';

const TODAY = '2027-01-02';
const tracker = (id) => TRACKERS.find((candidate) => candidate.id === id);
const entry = (trackerId, date, value, extra = {}) => ({ trackerId, date, value, editedAt: `${date}T12:00:00.000Z`, ...extra });

test('the latest reading comes with the one before it, whatever the gap or the order saved', () => {
  const records = [entry('sleep', '2027-01-01', 7.5), entry('sleep', '2026-12-20', 6), entry('sleep', '2026-12-28', 8), entry('mood', TODAY, 'Good')];
  assert.deepEqual(latestReading(tracker('sleep'), records, TODAY), {
    latest: { text: '7.5 hours', when: 'Yesterday' },
    previous: { text: '8 hours', when: 'Mon 28 Dec 2026' },
  });
  assert.deepEqual(latestReading(tracker('mood'), records, TODAY), { latest: { text: 'Good', when: 'Today' }, previous: undefined });
});

test('no readings, removed readings and future dates give nothing', () => {
  assert.equal(latestReading(tracker('sleep'), [], TODAY), null);
  assert.equal(latestReading(tracker('sleep'), [entry('sleep', TODAY, null, { deleted: true }), entry('sleep', '2027-01-03', 7)], TODAY), null);
});

test('spending is one total per day', () => {
  const spent = (date, amount) => entry('spending', date, { amount, category: 'Food' });
  const { latest, previous } = latestReading(tracker('spending'), [spent(TODAY, 0.1), spent(TODAY, 0.2), spent('2027-01-01', 5)], TODAY);
  assert.equal(latest.text, '0.30');
  assert.deepEqual(previous, { text: '5', when: 'Yesterday' });
});

test('taps, lists, notes and monthly balances read as they were logged', () => {
  const read = (id, date, value) => latestReading(tracker(id), [entry(id, date, value)], TODAY).latest;
  assert.deepEqual(read('training', TODAY, true), { text: 'Trained', when: 'Today' });
  assert.equal(read('people', TODAY, ['Family', 'Friends']).text, 'Family, Friends');
  assert.equal(read('journal', TODAY, 'Quiet day').text, 'Quiet day');
  assert.deepEqual(read('debt', '2027-01-01', 9000), { text: '9,000', when: 'January 2027' });
});
