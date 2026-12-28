import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBackup } from '../app/backup.js';
import { buildDemoSeed } from './demoseed.mjs';

process.env.TZ = 'Europe/London';

test('the demo data restores unchanged', () => {
  const file = buildDemoSeed({ today: '2026-12-28', now: new Date('2026-12-28T20:00:00Z') });
  const { entries, settings } = file;
  assert.deepEqual(parseBackup(JSON.stringify(file)), { entries, settings });
  assert.equal(new Set(entries.map(({ id }) => id)).size, entries.length);
});
