import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.matchMedia = () => ({});
const { timeParts, timeOf, timeText, movedEnd } = await import('../app/pickers.js');

test('a time reads on a 12 hour wheel and back', () => {
  for (const time of ['00:00', '00:05', '11:55', '12:00', '13:05', '23:55']) assert.equal(timeOf(timeParts(time)), time);
  assert.deepEqual(['00:05', '12:00', '19:00'].map(timeText), ['12:05 AM', '12:00 PM', '7:00 PM']);
});

test('moving the start keeps the length, past midnight too', () => {
  assert.equal(movedEnd('09:00', '10:30', '14:00'), '15:30');
  assert.equal(movedEnd('22:00', '23:00', '23:30'), '00:30');
  assert.equal(movedEnd('23:00', '01:00', '01:00'), '03:00');
});
