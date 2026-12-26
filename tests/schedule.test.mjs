import test from 'node:test';
import assert from 'node:assert/strict';
import { STARTERS, planProblem, planSavePlan, plansLeftOn, weekdaysText } from '../app/workout.js';
import { exerciseCharts } from '../app/charts.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

const AT = '2026-12-26T10:00:00.000Z';
const [MONDAY, SATURDAY, SUNDAY] = ['2026-12-28', '2026-12-26', '2026-12-27'];
const [squat] = STARTERS;
const exercises = [{ exerciseId: squat.id, name: squat.name, kind: squat.kind, sets: 3 }];
const plan = (name, days) => ({ ...planSavePlan([], name, { name, exercises, days }, SATURDAY)[0], editedAt: AT });
const workout = (date, sets, extra = {}) => ({
  id: `${date}-${JSON.stringify(sets)}`, trackerId: 'workout', date, editedAt: AT,
  value: { startedAt: `${date}T10:00:00.000Z`, finishedAt: `${date}T11:00:00.000Z`, exercises: [{ ...squat, exerciseId: squat.id, sets }], ...extra },
});
const values = ({ chart }) => chart.points.map(({ date, value }) => [date, value]);

test('plans fall on their weekdays until done that day', () => {
  const records = [plan('Push', [5, 0]), plan('Pull', [6]), plan('Any', [])];
  const names = (date, extra = []) => plansLeftOn([...records, ...extra], date).map(({ value }) => value.name);
  assert.deepEqual([names(MONDAY), names(SATURDAY), names(SUNDAY), names('2026-12-29')], [['Push'], ['Push'], ['Pull'], []]);
  const done = workout(SATURDAY, [{ reps: 5 }], { planName: 'Push' });
  assert.deepEqual([names(SATURDAY, [done]), names(MONDAY, [done])], [[], ['Push']]);
  assert.equal(weekdaysText(records[0].value.days), 'Mon, Sat');
  assert.equal('days' in records[2].value, false);
  assert.ok(planProblem([], 'n', { name: 'x', exercises, days: [7] }));
});

test('scheduled days survive a backup and bad ones are rejected', () => {
  const parse = (entry) => parseBackup(JSON.stringify(buildBackup({ entries: [entry], settings: [] })));
  const good = plan('Push', [0, 5]);
  assert.deepEqual(parse(good).entries, [good]);
  for (const days of [[], [7], [-1], [1, 1], ['1'], 1, null]) {
    assert.deepEqual(parse({ ...good, value: { ...good.value, days } }), { error: DAMAGED }, JSON.stringify(days));
  }
});

test('exercise charts: heaviest weight, and reps at it, once a day', () => {
  const records = [
    workout('2026-12-01', [{ weight: 60, reps: 8 }, { weight: 70, reps: 3 }, { weight: 70, reps: 4 }, { reps: 20 }]),
    workout('2026-12-10', [{ reps: 15 }]),
    workout('2026-12-20', [{ weight: 72.5, reps: 5 }]),
    workout('2026-12-20', [{ weight: 65, reps: 9 }]),
    workout('2026-01-01', [{ weight: 200, reps: 1 }]),
  ];
  const [weight, reps] = exerciseCharts(records, squat.id, SATURDAY);
  assert.deepEqual(values(weight), [['2026-12-01', 70], ['2026-12-20', 72.5]]);
  assert.deepEqual(values(reps), [['2026-12-01', 4], ['2026-12-20', 5]]);
  assert.equal(weight.chart.runs.length, 2);
});

test('exercise charts without weights, and with nothing recent', () => {
  const [reps, none] = exerciseCharts([workout('2026-12-20', [{ reps: 9 }, { reps: 12 }])], squat.id, SATURDAY);
  assert.deepEqual([values(reps), none], [[['2026-12-20', 12]], undefined]);
  assert.deepEqual(exerciseCharts([workout('2026-01-01', [{ reps: 9 }])], squat.id, SATURDAY), []);
});
