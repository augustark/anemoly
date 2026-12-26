import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DECISION, defaultRevisit, isOpenDecision, canEdit, decisionProblem, planAnswer, planChange, planEdit, planRemove,
  openDecisions, closedDecisions, dueForRevisit,
} from '../app/decisions.js';
import {
  CHARTED, chartFor, dayAxis, monthAxis, segments, median, normalOf, niceTicks, dailyTotals,
} from '../app/charts.js';
import { TRACKERS, DAY_TAG, shiftDay } from '../app/trackers.js';
import { buildBackup, parseBackup, DAMAGED, TOO_NEW } from '../app/backup.js';

process.env.TZ = 'Europe/London';

const AT = '2026-12-26T10:00:00.000Z';
const TODAY = '2026-12-26';
const tracker = (id) => TRACKERS.find((candidate) => candidate.id === id);
const fields = { decision: 'Stop at 8', regret: 'Slower projects', revisit: '2027-02-06', trackers: [] };
const decision = (value = {}, extra = {}) => ({
  id: 'd1', trackerId: DECISION.id, date: TODAY, editedAt: AT,
  value: { decision: 'Stop at 8', regret: 'Slower projects', revisit: '2027-02-06', ...value }, ...extra,
});
const reading = (trackerId, date, value) => ({ id: `${date}/${trackerId}`, trackerId, date, value, editedAt: AT });
const answered = (choice, on = TODAY) => ({ answers: [{ on, choice }] });

test('a decision is open until its last answer is change or drop', () => {
  assert.equal(isOpenDecision(decision()), true);
  assert.equal(isOpenDecision(decision(answered('keep'))), true);
  assert.equal(isOpenDecision(decision(answered('change'))), false);
  assert.equal(isOpenDecision(decision(answered('drop'))), false);
  assert.equal(isOpenDecision(decision({}, { deleted: true, value: null })), false);
  assert.equal(canEdit(decision()), true);
  assert.equal(canEdit(decision(answered('keep'))), false);
  assert.deepEqual(planEdit(decision(answered('keep')), fields), []);
  assert.equal(planRemove(decision())[0].deleted, true);
  assert.equal(defaultRevisit(TODAY), '2027-02-06');
});

test('keep, drop and change', () => {
  const [kept] = planAnswer(decision(), { choice: 'keep', note: 'Worth it', revisit: '2027-03-01' }, 0, TODAY);
  assert.equal(kept.value.revisit, '2027-03-01');
  assert.deepEqual(kept.value.answers, [{ on: TODAY, choice: 'keep', note: 'Worth it' }]);
  const [dropped] = planAnswer(kept, { choice: 'drop', note: '' }, 1, TODAY);
  assert.equal(dropped.value.revisit, '2027-03-01');
  assert.deepEqual(dropped.value.answers.at(-1), { on: TODAY, choice: 'drop' });

  const [closed, next] = planChange(decision(), { note: '', fields, newId: 'd2' }, 0, TODAY);
  assert.equal(closed.value.answers[0].choice, 'change');
  assert.deepEqual([next.id, next.trackerId, next.date, next.value.previousId], ['d2', 'decision', TODAY, 'd1']);
});

test('nothing is written for a closed decision or a second tap', () => {
  const closed = decision(answered('drop'));
  assert.deepEqual(planAnswer(closed, { choice: 'keep', revisit: '2027-03-01' }, 1, TODAY), []);
  assert.deepEqual(planChange(closed, { note: '', fields, newId: 'd2' }, 1, TODAY), []);
  const [kept] = planAnswer(decision(), { choice: 'keep', revisit: '2027-03-01' }, 0, TODAY);
  assert.deepEqual(planAnswer(kept, { choice: 'keep', revisit: '2027-03-01' }, 0, TODAY), []);
});

test('form rules, three trackers at most', () => {
  assert.equal(decisionProblem(fields, TODAY), undefined);
  assert.equal(decisionProblem({ ...fields, trackers: ['mood', 'sleep', 'water'] }, TODAY), undefined);
  assert.ok(decisionProblem({ ...fields, trackers: ['mood', 'sleep', 'water', 'work'] }, TODAY));
  assert.ok(decisionProblem({ ...fields, decision: '  ' }, TODAY));
  assert.ok(decisionProblem({ ...fields, regret: 'x'.repeat(201) }, TODAY));
  assert.ok(decisionProblem({ ...fields, revisit: TODAY }, TODAY));
  assert.ok(decisionProblem({ ...fields, revisit: '20270-01-01' }, TODAY));
  assert.equal(decisionProblem({ ...fields, revisit: TODAY }), undefined);
});

test('due for revisit and ordering', () => {
  const at = (id, revisit) => decision({ revisit }, { id });
  const records = [at('later', '2026-12-27'), at('today', TODAY), at('earlier', '2026-12-01')];
  assert.deepEqual(dueForRevisit(records, TODAY).map(({ id }) => id), ['earlier', 'today']);
  assert.equal(openDecisions(records).at(-1).id, 'later');
  const closed = [decision(answered('drop', '2026-12-01'), { id: 'old' }), decision(answered('drop'), { id: 'new' })];
  assert.deepEqual(closedDecisions(closed).map(({ id }) => id), ['new', 'old']);
});

test('days and gaps across DST and year end', () => {
  for (const [first, second] of [['2027-03-28', '2027-03-29'], ['2027-10-31', '2027-11-01'], ['2026-12-31', '2027-01-01']]) {
    const axis = dayAxis(second, 30);
    assert.equal(axis.slot(second) - axis.slot(first), 1, first);
  }
  const runs = segments([{ slot: 0 }, { slot: 1 }, { slot: 3 }, { slot: 4 }], 1);
  assert.deepEqual(runs.map((run) => run.length), [2, 2]);
  const weights = [reading('weight', '2026-12-01', 70), reading('weight', '2026-12-11', 71), reading('weight', '2026-12-22', 72)];
  assert.deepEqual(chartFor(tracker('weight'), weights, [], TODAY, 30).runs.map((run) => run.length), [2, 1]);
});

test('normal needs 14 days passed and 7 readings in them', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  const sleep = Array.from({ length: 7 }, (_, index) => reading('sleep', shiftDay('2026-12-01', index * 2), 6 + index));
  assert.equal(normalOf(sleep, '2026-12-14'), null);
  assert.equal(normalOf(sleep, '2026-12-15'), 9);
  assert.equal(normalOf(sleep.slice(1), '2026-12-20'), null);
  const outside = [...sleep.slice(0, 6), reading('sleep', '2026-12-15', 9)];
  assert.equal(normalOf(outside, TODAY), null);
  assert.equal(chartFor(tracker('sleep'), sleep, [], TODAY, 30).normalText,
    'Dashed line: your normal, 9 hours, from your first two weeks.');
  const weights = sleep.map((entry) => ({ ...entry, trackerId: 'weight' }));
  assert.equal(chartFor(tracker('weight'), weights, [], TODAY, 30).normal, null);
});

test('round ticks', () => {
  assert.deepEqual(niceTicks(6, 9), [6, 7, 8, 9]);
  assert.deepEqual(niceTicks(70.2, 70.8), [70.2, 70.4, 70.6, 70.8]);
  assert.deepEqual(niceTicks(7, 7), [6, 7, 8]);
  assert.deepEqual(niceTicks(0, 0), [0, 0.5, 1]);
  assert.deepEqual(niceTicks(6, 7, { integer: true }), [6, 7]);
  const single = chartFor(tracker('sleep'), [reading('sleep', TODAY, 7.5)], [], TODAY, 30);
  assert.ok(single.ticks[0] < 7.5 && single.ticks.at(-1) > 7.5);
});

test('daily money totals', () => {
  const spend = (id, value) => ({ ...reading('spending', TODAY, { amount: value, category: 'Food' }), id });
  assert.deepEqual(dailyTotals([spend('a', 0.1), spend('b', 0.2)]), [{ date: TODAY, value: 0.3 }]);
  assert.equal(chartFor(tracker('spending'), [spend('a', 5)], [], TODAY, 30).ticks[0], 0);
});

test('grid rows: highest level on top, removed options still charted', () => {
  const mood = chartFor(tracker('mood'), [reading('mood', TODAY, 'Ecstatic')], [], TODAY, 30);
  assert.deepEqual(mood.rows, ['Great', 'Good', 'Okay', 'Flat', 'Low', 'Ecstatic']);
  assert.deepEqual(mood.cells, [{ slot: 29, row: 5 }]);
  const tag = chartFor(DAY_TAG, [reading('day-tag', TODAY, 'Sick')], [], TODAY, 30);
  assert.equal(tag.cells[0].row, 1);
  assert.deepEqual(chartFor(tracker('training'), [reading('training', TODAY, true)], [], TODAY, 30).rows, ['Trained']);
  assert.ok(!CHARTED.some(({ type }) => type === 'note' || type === 'due'));
});

test('range, markers and the monthly year end', () => {
  const old = [reading('sleep', shiftDay(TODAY, -30), 7)];
  assert.equal(chartFor(tracker('sleep'), old, [], TODAY, 30), null);
  assert.ok(chartFor(tracker('sleep'), old, [], TODAY, 90));
  const watching = decision({ trackers: ['sleep'] });
  assert.equal(chartFor(tracker('sleep'), old, [watching], TODAY, 90).markers[0].slot, 89);

  assert.equal(monthAxis('2027-01-15').start, '2026-02-01');
  const debt = ['2026-01-01', '2026-02-01', '2026-12-01', '2027-01-01'].map((month) => reading('debt', month, 100));
  const chart = chartFor(tracker('debt'), debt, [], '2027-01-15', 30);
  assert.deepEqual(chart.points.map(({ slot }) => slot), [0, 10, 11]);
  assert.deepEqual(chart.runs.map((run) => run.length), [1, 2]);
  assert.equal(chart.readings[0].text, '100');
});

test('decisions survive a backup and bad ones are rejected', () => {
  const file = (entry) => JSON.stringify(buildBackup({ entries: [entry], settings: [] }));
  const full = decision({
    trackers: ['mood', 'sleep'], previousId: 'd0', answers: [{ on: TODAY, choice: 'keep', note: 'Fine' }],
  });
  assert.deepEqual(parseBackup(file(full)).entries, [full]);
  assert.deepEqual(parseBackup(file({ ...decision(), value: null, deleted: true })).entries[0].value, null);
  assert.deepEqual(parseBackup(file(decision({ extra: 1 }))).entries, [decision()]);
  const bad = [
    { decision: ' ' }, { regret: 'x'.repeat(201) }, { revisit: '2027-02-30' }, { trackers: ['mood', 'mood'] },
    { trackers: ['mood', 'sleep', 'water', 'work'] }, { answers: {} }, { answers: [{ on: 'x', choice: 'keep' }] },
    { answers: [{ on: TODAY, choice: 'maybe' }] }, { answers: [{ on: TODAY, choice: 'keep', note: 'x'.repeat(501) }] },
    { previousId: '' },
  ];
  for (const value of bad) assert.deepEqual(parseBackup(file(decision(value))), { error: DAMAGED }, JSON.stringify(value));
  assert.deepEqual(parseBackup(file(decision({ trackers: ['no-such'] }))), { error: TOO_NEW });
});
