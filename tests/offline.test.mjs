import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

const app = new URL('../app/', import.meta.url);
const NOT_CACHED = ['index.html', 'package.json', 'sw.js'];

test('the offline copy lists every app file', async () => {
  const worker = await readFile(new URL('sw.js', app), 'utf8');
  const listed = [...worker.match(/const FILES = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)].map(([, name]) => name);
  const files = (await readdir(app)).filter((name) => !NOT_CACHED.includes(name));
  assert.deepEqual(listed.filter((name) => name !== './').sort(), files.sort());
  assert.ok(listed.includes('./'));
  assert.doesNotMatch(worker, /,\s*,/, 'a gap in the list would stop the whole offline copy');
});
