import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weekStory, usualFacts, loggedByMonth } from '../app/insights.js';
import { hiddenRecord, visibleFindings, HIDDEN_FINDING } from '../app/findings.js';
import { buildBackup, parseBackup } from '../app/backup.js';
import { shiftDay } from '../app/trackers.js';

const reading = (trackerId, date, value) => ({ id: `${date}/${trackerId}`, trackerId, date, value, editedAt: `${date}T08:00:00.000Z` });
const TODAY = '2026-12-30';

test('the week story covers the last full week only', () => {
  const records = [
    reading('sleep', '2026-12-21', 6), reading('sleep', '2026-12-27', 8), reading('sleep', '2026-12-28', 1),
    reading('training', '2026-12-22', true), reading('weight', '2026-12-20', 90), reading('weight', '2026-12-23', 72.3),
  ];
  const story = weekStory(records, TODAY);
  assert.deepEqual(story, { start: '2026-12-21', end: '2026-12-27', sleepMinutes: 420, trained: 1, weight: 72.3 });
});

test('nothing is usual without enough readings', () => {
  assert.deepEqual(usualFacts([reading('sleep', TODAY, 7)], TODAY, 'kg'), []);
});

test('usual sleep and weight appear after enough weeks', () => {
  const records = Array.from({ length: 40 }, (_, ago) => shiftDay(TODAY, -ago))
    .flatMap((date) => [reading('sleep', date, 7), reading('weight', date, 72)]);
  const facts = usualFacts(records, TODAY, 'kg');
  assert.deepEqual(facts.map(({ id }) => id), ['sleep', 'weight']);
  assert.equal(facts[1].value, '72.0 to 72.0 kg');
});

test('days logged are counted by month, at most twelve months back', () => {
  assert.equal(loggedByMonth(new Set(), TODAY), null);
  const year = loggedByMonth(new Set(['2024-01-01', '2026-11-30', '2026-12-01', '2026-12-02']), TODAY);
  assert.equal(year.months.length, 12);
  assert.equal(year.total, 3);
  assert.equal(year.since, '2026-11-30');
  assert.deepEqual(year.months.at(-1), { month: '2026-12-01', count: 2 });
});

test('a finding marked not useful stays hidden and is kept in a backup', () => {
  const found = [{ key: 'training sleep' }, { key: 'fasting weight' }];
  const record = { ...hiddenRecord('training sleep', TODAY), editedAt: `${TODAY}T08:00:00.000Z` };
  assert.deepEqual(visibleFindings(found, [record]), [found[1]]);
  assert.deepEqual(visibleFindings(found, [{ ...record, deleted: true, value: null }]), found);
  const text = JSON.stringify(buildBackup({ entries: [record], settings: [] }));
  assert.deepEqual(parseBackup(text).entries, [record]);
  assert.equal(record.trackerId, HIDDEN_FINDING.id);
  const wrong = text.replace('"key":"training sleep"', '"key":"other"');
  assert.ok(parseBackup(wrong).error);
});
