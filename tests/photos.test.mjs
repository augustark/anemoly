import test from 'node:test';
import assert from 'node:assert/strict';
import { fittedSize } from '../app/photos.js';
import { buildPhotoFile, isPhotoFile, photoFileName, photoRestoreSummary, readPhotoHeader, readPhotos } from '../app/photofile.js';
import { DAMAGED, TOO_NEW, buildBackup, parseBackup } from '../app/backup.js';
import { WRONG_PASSWORD } from '../app/protect.js';

const NOW = new Date('2026-12-27T10:00:00.000Z');
const PASSWORD = 'correct horse';
const picture = (...bytes) => new Blob([Uint8Array.of(0xff, 0xd8, 0xff, ...bytes)], { type: 'image/jpeg' });
const photo = (id, image) => ({ id, noteId: `note ${id}`, createdAt: NOW.toISOString(), image });
const photos = [photo('a', picture(1, 2, 3)), photo('b', picture(4, 0, 255, 6))];

const plain = async (list) => Promise.all(list.map(async ({ image, ...rest }) =>
  ({ ...rest, type: image.type, bytes: [...new Uint8Array(await image.arrayBuffer())] })));

async function read(file, password) {
  const header = await readPhotoHeader(file);
  return header.error ? header : readPhotos(file, header, password);
}

const bytesOf = async (file) => new Uint8Array(await file.arrayBuffer());
const replaced = async (file, from, to) => {
  const text = Buffer.from(await bytesOf(file)).toString('latin1');
  assert.ok(text.includes(from));
  return new Blob([Buffer.from(text.replace(from, to), 'latin1')]);
};

test('a picture fits within 1600 px and is never made larger', () => {
  assert.deepEqual(fittedSize(4000, 3000), { width: 1600, height: 1200 });
  assert.deepEqual(fittedSize(900, 1800), { width: 800, height: 1600 });
  assert.deepEqual(fittedSize(300, 200), { width: 300, height: 200 });
  assert.deepEqual(fittedSize(10_000, 1), { width: 1600, height: 1 });
});

test('photos come back from their file byte for byte, with and without a password', async () => {
  for (const password of ['', PASSWORD]) {
    const file = await buildPhotoFile(photos, NOW, password);
    assert.equal(await isPhotoFile(file), true);
    const back = await read(file, password);
    assert.deepEqual(await plain(back.photos), await plain(photos));
  }
  assert.equal(await isPhotoFile(new Blob([JSON.stringify(buildBackup({ entries: [], settings: [] }))])), false);
  assert.equal(photoFileName(new Date(2026, 11, 27), true), 'anemoly-photos-2026-12-27-protected.bin');
});

test('a protected photo file hides the pictures, needs its password, and notices a moved photo', async () => {
  const file = await buildPhotoFile(photos, NOW, PASSWORD);
  assert.equal(Buffer.from(await bytesOf(file)).includes(Buffer.from([0xff, 0xd8, 0xff])), false);
  assert.deepEqual(await read(file, 'wrong horse'), { error: WRONG_PASSWORD });
  assert.deepEqual(await read(await replaced(file, 'note a', 'note b'), PASSWORD), { error: WRONG_PASSWORD });
  assert.deepEqual(await read(await replaced(file, '"iterations":600000', '"iterations":100   '), PASSWORD), { error: DAMAGED });
});

test('damaged photo files are refused, and newer ones say so', async () => {
  const file = await buildPhotoFile(photos, NOW);
  const damaged = [
    file.slice(0, 15), file.slice(0, 40), file.slice(0, file.size - 1), new Blob([file, 'x']),
    await replaced(file, '"id":"b"', '"id":"a"'), await replaced(file, '"size":6', '"size":5'),
    await replaced(file, '"app":"anemoly"', '"app":"another"'), await replaced(file, '2026-12-27T10:00:00.000Z","size', '2026-99-27T10:00:00.000Z","size'),
    await buildPhotoFile([photo('a', new Blob(['<svg/>']))], NOW),
  ];
  for (const [index, bad] of damaged.entries()) assert.deepEqual(await read(bad), { error: DAMAGED }, String(index));
  assert.deepEqual(await read(await replaced(file, '"format":1', '"format":2')), { error: TOO_NEW });
});

test('a backup says how many photos it leaves out, and a restore says which notes are missing', () => {
  const parsed = (photosLeftOut) => parseBackup(JSON.stringify(buildBackup({ entries: [], settings: [], photosLeftOut }))).photosLeftOut;
  assert.deepEqual([parsed(3), parsed(0), parsed(undefined), parsed('3')], [3, undefined, undefined, undefined]);
  assert.equal(photoRestoreSummary({ restored: 0, withoutNote: 0 }), 'Nothing new to restore.');
  assert.equal(photoRestoreSummary({ restored: 2, withoutNote: 0 }), 'Restored 2 photos.');
  assert.match(photoRestoreSummary({ restored: 2, withoutNote: 1 }), /1 photo will show once its note is here/);
});
