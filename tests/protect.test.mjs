import test from 'node:test';
import assert from 'node:assert/strict';
import { protect, unprotect, isProtected, WRONG_PASSWORD } from '../app/protect.js';
import { buildBackup, backupFileName, parseBackup, DAMAGED, TOO_NEW } from '../app/backup.js';

const PASSWORD = '  correct horse ﬁle é  ';
const NOTE = 'Quiet day, é ü 漢字 🌬';
const AT = '2026-12-26T10:00:00.000Z';
const entry = { id: 'a', trackerId: 'journal', date: '2026-12-26', value: NOTE, editedAt: AT };
const backup = JSON.stringify(buildBackup({ entries: [entry], settings: [] }));
const large = backup + ' '.repeat(100) + JSON.stringify(NOTE.repeat(150_000));

const base64 = (bytes) => Buffer.from(bytes).toString('base64');

// Built here at the lowest accepted iteration count, so the many decryptions stay quick.
async function quickEnvelope(text, password = PASSWORD) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
  return {
    app: 'anemoly',
    format: 2,
    protection: { kdf: 'PBKDF2-SHA-256', iterations: 100_000, cipher: 'AES-256-GCM', salt: base64(salt), iv: base64(iv) },
    data: base64(new Uint8Array(data)),
  };
}

const first = await protect(large, PASSWORD);
const second = await protect(large, PASSWORD);
const quick = await quickEnvelope(backup);

const withProtection = (changes) => ({ ...quick, protection: { ...quick.protection, ...changes } });

test('the file has exactly the agreed shape and no plaintext', () => {
  assert.ok(large.length > 3_000_000);
  assert.deepEqual(Object.keys(first), ['app', 'format', 'protection', 'data']);
  const { salt, iv, ...fixed } = first.protection;
  assert.deepEqual(fixed, { kdf: 'PBKDF2-SHA-256', iterations: 600_000, cipher: 'AES-256-GCM' });
  assert.equal(Buffer.from(salt, 'base64').length, 16);
  assert.equal(Buffer.from(iv, 'base64').length, 12);
  assert.equal(Buffer.from(first.data, 'base64').length, Buffer.byteLength(large) + 16);
  const sealed = Buffer.from(first.data, 'base64');
  for (const secret of ['Quiet day', 'exportedAt', '2026-12-26', 'journal']) {
    assert.ok(!sealed.includes(secret) && !JSON.stringify(first.protection).includes(secret), secret);
  }
  assert.equal(isProtected(first), true);
  assert.equal(isProtected(JSON.parse(backup)), false);
  assert.equal(isProtected(null), false);
});

test('every file gets its own salt, iv and data', () => {
  assert.notEqual(first.protection.salt, second.protection.salt);
  assert.notEqual(first.protection.iv, second.protection.iv);
  assert.notEqual(first.data, second.data);
});

test('round trip of a large non-ASCII file, spaces kept, non-extractable key', async (t) => {
  const derive = t.mock.method(crypto.subtle, 'deriveKey');
  assert.deepEqual(await unprotect(JSON.parse(JSON.stringify(first)), PASSWORD), { text: large });
  assert.equal(derive.mock.calls[0].arguments[3], false);
});

test('wrong passwords, trimmed ones included', async () => {
  for (const password of ['wrong password', PASSWORD.trim(), PASSWORD.trimEnd(), '']) {
    assert.deepEqual(await unprotect(quick, password), { error: WRONG_PASSWORD }, password);
  }
});

test('NFKC-equivalent passwords open the same file', async () => {
  const equivalent = PASSWORD.replace('ﬁ', 'fi').replace('é', 'e\u0301');
  assert.notEqual(equivalent, PASSWORD);
  assert.deepEqual(await unprotect(quick, equivalent), { text: backup });
});

test('one changed byte in data, salt or iv fails', async () => {
  const flipped = (text) => {
    const bytes = Buffer.from(text, 'base64');
    bytes[0] ^= 1;
    return bytes.toString('base64');
  };
  const changed = [
    { ...quick, data: flipped(quick.data) },
    withProtection({ salt: flipped(quick.protection.salt) }),
    withProtection({ iv: flipped(quick.protection.iv) }),
  ];
  for (const file of changed) assert.deepEqual(await unprotect(file, PASSWORD), { error: WRONG_PASSWORD });
});

test('bad envelopes are rejected before any derivation', async (t) => {
  const imported = t.mock.method(crypto.subtle, 'importKey');
  const derived = t.mock.method(crypto.subtle, 'deriveKey');
  const damaged = [
    ...[99_999, 5_000_001, 1e12, 600_000.5, '600000', -1, undefined].map((iterations) => withProtection({ iterations })),
    ...[base64(new Uint8Array(15)), base64(new Uint8Array(17)), 'not base64!', 5, undefined].map((salt) => withProtection({ salt })),
    ...[base64(new Uint8Array(11)), base64(new Uint8Array(16)), ` ${quick.protection.iv}`, undefined].map((iv) => withProtection({ iv })),
    ...['', 'abc', 'ab=c', 'AAAA', `${quick.data}\n`, 7, undefined].map((data) => ({ ...quick, data })),
    withProtection({ kdf: undefined }),
    withProtection({ cipher: 1 }),
    { ...quick, protection: null },
    { ...quick, app: 'other' },
  ];
  for (const file of damaged) assert.deepEqual(await unprotect(file, PASSWORD), { error: DAMAGED }, JSON.stringify(file.protection));
  const newer = [withProtection({ kdf: 'Argon2id' }), withProtection({ cipher: 'AES-512-GCM' }), { ...quick, format: 3 }];
  for (const file of newer) assert.deepEqual(await unprotect(file, PASSWORD), { error: TOO_NEW });
  assert.equal(imported.mock.callCount() + derived.mock.callCount(), 0);
});

test('a protected file inside another is damaged', async () => {
  const nested = await quickEnvelope(JSON.stringify(quick));
  assert.deepEqual(await unprotect(nested, PASSWORD), { error: DAMAGED });
});

test('a protected backup parses once unprotected, format 6 is newer, and the file name says protected', async () => {
  const { text } = await unprotect(quick, PASSWORD);
  assert.deepEqual(parseBackup(text), { entries: [entry], settings: [] });
  assert.deepEqual(parseBackup(JSON.stringify({ ...quick, format: 6 })), { error: TOO_NEW });
  assert.equal(backupFileName(new Date(2026, 11, 26), true), 'anemoly-backup-2026-12-26-protected.json');
});
