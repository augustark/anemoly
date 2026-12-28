import test from 'node:test';
import assert from 'node:assert/strict';
import { againstUsual, usualRange, weightFacts, habitState, weekMarks } from '../app/daily.js';
import { setWeekStart, columnOf, startOfWeek, weekdaysText, weekOrder } from '../app/workout.js';
import { appearanceOf, planAppearance } from '../app/appearance.js';

const weight = (date, value) => ({ id: `${date}/weight`, trackerId: 'weight', date, value });

test('sleep is compared with the usual, or says when the usual appears', () => {
  assert.equal(againstUsual(7, 7.25), '15 min less than usual');
  assert.equal(againstUsual(8, 7), '1 h more than usual');
  assert.equal(againstUsual(7, 7), 'Same as usual');
  assert.equal(againstUsual(7, null), 'Your usual appears after 4 weeks.');
});

test('the usual range needs enough readings', () => {
  assert.equal(usualRange([1, 2, 3, 4], 5), null);
  assert.deepEqual(usualRange([5, 1, 3, 2, 4], 5), { low: 2, high: 4 });
});

test('weight is compared with the 7-day average only with four readings in the week', () => {
  const few = [weight('2026-12-26', 70), weight('2026-12-27', 70.4)];
  assert.equal(weightFacts(few, '2026-12-27', 'kg').detail.endsWith('0.4 kg over the reading before'), true);
  const many = [24, 25, 26].map((day) => weight(`2026-12-${day}`, 71)).concat(weight('2026-12-27', 70.6));
  assert.equal(weightFacts(many, '2026-12-27', 'kg').detail.endsWith('0.3 kg under your 7-day average'), true);
  assert.equal(weightFacts([], '2026-12-27', 'kg').value, null);
});

test('a week starts on Monday or Sunday everywhere', () => {
  try {
    assert.equal(startOfWeek('2026-12-27'), '2026-12-21');
    assert.equal(weekdaysText([6, 0]), 'Mon, Sun');
    setWeekStart(6);
    assert.equal(startOfWeek('2026-12-27'), '2026-12-27');
    assert.equal(columnOf('2026-12-28'), 1);
    assert.equal(weekOrder()[0], 6);
    assert.equal(weekdaysText([0, 6]), 'Sun, Mon');
    assert.deepEqual(weekMarks('2026-12-28', () => 1), [1, 1, 0, 0, 0, 0, 0]);
  } finally {
    setWeekStart(0);
  }
});

test('a day with some habits done is half', () => {
  const habits = [{ id: 'a' }, { id: 'b' }];
  assert.equal(habitState(habits, new Set()), 0);
  assert.equal(habitState(habits, new Set(['a'])), 'half');
  assert.equal(habitState(habits, new Set(['a', 'b'])), 1);
});

test('the appearance settings default to Monday and names always shown', () => {
  assert.deepEqual(appearanceOf([]), { weekStart: 'monday', barNames: 'always' });
  assert.deepEqual(planAppearance([], { weekStart: 'monday' }, '2026-12-28'), []);
  const [saved] = planAppearance([], { weekStart: 'sunday' }, '2026-12-28');
  assert.deepEqual(saved.value, { weekStart: 'sunday' });
  assert.equal(appearanceOf([saved]).weekStart, 'sunday');
});
