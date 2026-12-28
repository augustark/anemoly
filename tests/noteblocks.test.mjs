import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanBlocks, linkedIds, readBlocks, safeHref, textOf } from '../app/noteblocks.js';
import { planAddNote, planSetKind, planWrite, todoGroups, askLater, wishesToLookAt } from '../app/notes.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';
import { buildPhotoFile, readPhotoHeader, readPhotos } from '../app/photofile.js';

const TODAY = '2026-12-28';
const AT = '2026-12-28T10:00:00.000Z';
const record = (value, id = 'n') => ({ id, trackerId: 'note', date: TODAY, value, editedAt: AT });
const restored = (value) => parseBackup(JSON.stringify(buildBackup({ entries: [record(value)], settings: [] })));

// Enough of a DOM node for readBlocks.
const text = (content) => ({ nodeType: 3, textContent: content, nodeValue: content });
function tag(tagName, attributes = {}, ...childNodes) {
  return {
    nodeType: 1, nodeName: tagName, childNodes,
    getAttribute: (name) => attributes[name] ?? null,
    hasAttribute: (name) => name in attributes,
    classList: { contains: (name) => (attributes.class ?? '').split(' ').includes(name) },
    style: {},
    get textContent() {
      return childNodes.map((child) => child.textContent).join('');
    },
  };
}

const BLOCKS = [
  { type: 'heading', runs: [{ text: 'Trip' }] },
  { runs: [{ text: 'Bring ' }, { text: 'boots', bold: true, italic: true }] },
  { type: 'check', done: true, runs: [{ text: 'Map', strike: true }] },
  { type: 'bullet', runs: [{ text: 'site', href: 'https://example.com/a' }] },
  { type: 'quote', runs: [{ text: 'see', note: 'other' }] },
  { type: 'photo', id: 'p1' },
  { type: 'file', id: 'f1', name: 'plan.pdf' },
];
const NOTE_VALUE = { kind: 'note', createdAt: AT, title: 'Hills', blocks: BLOCKS, text: textOf('Hills', BLOCKS) };

test('the page is read through an allowlist, and nothing else gets in', () => {
  const root = tag('DIV', {},
    tag('P', {}, text('a '), tag('B', {}, text('b'))),
    tag('SCRIPT', {}, text('alert(1)')),
    tag('P', { onclick: 'x' }, tag('A', { href: 'javascript:alert(1)' }, text('bad')), tag('IMG', { onerror: 'x', src: 'x' }),
      tag('A', { href: '#/notes/note/other' }, text(' link'))),
    tag('UL', {}, tag('LI', { class: 'check done' }, text('done'))),
    tag('P', {}, tag('BR')));
  assert.deepEqual(readBlocks(root), [
    { runs: [{ text: 'a ' }, { text: 'b', bold: true }] },
    { runs: [{ text: 'bad' }, { text: ' link', note: 'other' }] },
    { type: 'check', done: true, runs: [{ text: 'done' }] },
  ]);
});

test('damaged blocks, unknown kinds, long text and bad links are refused', () => {
  assert.deepEqual(cleanBlocks(BLOCKS), BLOCKS);
  for (const blocks of [
    [], 'x', [null], [{ type: 'table' }], [{ runs: [{ text: 5 }] }], [{ runs: [{ text: 'a', href: 'javascript:alert(1)' }] }],
    [{ type: 'photo' }], [{ type: 'file', id: 'f' }], Array.from({ length: 2001 }, () => ({})),
  ]) assert.equal(cleanBlocks(blocks), null, JSON.stringify(blocks)?.slice(0, 80));
  assert.equal(safeHref('data:text/html,x'), undefined);
  assert.equal(safeHref('https://example.com'), 'https://example.com');
  assert.deepEqual(linkedIds(NOTE_VALUE), ['other']);
});

test('saved writing derives its plain text, and changing the plain text drops the formatting', () => {
  const [made] = planWrite([], 'n', { title: 'Hills', blocks: BLOCKS }, TODAY, { kind: 'note', createdAt: AT }).writes;
  assert.equal(made.value.text, 'Hills\nTrip\nBring boots\nMap\nsite\nsee\nplan.pdf');
  assert.deepEqual(planWrite([record(made.value)], 'n', { title: 'Hills' }, TODAY).writes, []);
  const plain = planWrite([record(made.value)], 'n', { text: 'new' }, TODAY).writes[0].value;
  assert.deepEqual([plain.blocks, plain.title], [undefined, undefined]);
  assert.deepEqual(planSetKind([record(made.value)], 'n', 'todo').writes[0].value.blocks, BLOCKS);
});

test('old records and every new field survive a restore', () => {
  const old = [{ kind: 'note', text: 'two\nlines', createdAt: AT }, { kind: 'todo', text: 'a', createdAt: AT, due: TODAY },
    { kind: 'wish', text: 'Lamp', createdAt: AT, need: true, price: 5 }, { kind: 'inbox', text: 'b', createdAt: AT }];
  const later = {
    kind: 'wish', text: 'Boat', createdAt: AT, wishKind: 'dream', ...askLater({}, TODAY), waitsFor: 'money', urls: ['https://example.com'],
  };
  const ended = { kind: 'wish', text: 'Car', createdAt: AT, endedAs: 'let-go', endedOn: TODAY };
  const step = { kind: 'todo', text: 'Save up', createdAt: AT, stepFor: 'w' };
  for (const value of [...old, NOTE_VALUE, later, ended, step]) assert.deepEqual(restored(value).entries[0].value, value);
  for (const value of [
    { ...NOTE_VALUE, text: 'other words' }, { ...NOTE_VALUE, title: 'x'.repeat(121) }, { ...NOTE_VALUE, blocks: [{ type: 'table' }] },
    { ...later, urls: ['javascript:alert(1)'] }, { ...later, wishKind: 'x' }, { ...later, lookAgain: 'soon' },
    { kind: 'note', text: 'a', createdAt: AT, waitsFor: 'x' }, { kind: 'note', text: 'a', createdAt: AT, stepFor: 'w' },
  ]) assert.deepEqual(restored(value), { error: DAMAGED }, JSON.stringify(value).slice(0, 120));
});

test('to-dos are grouped and filtered, and one wish comes back on its day', () => {
  const add = (id, fields) => planAddNote({ text: id, kind: 'todo', ...fields }, TODAY, id, AT).writes[0];
  const records = [add('high', { priority: 'high' }), add('dated', { due: '2027-01-02' }), add('plain', {})];
  const shown = (filter) => todoGroups(records, TODAY, filter).groups.map(([name, entries]) => [name, entries.map(({ id }) => id)]);
  assert.deepEqual(shown(), [['Do first', ['high']], ['Coming up', ['dated']], ['Any time', ['plain']]]);
  assert.equal(todoGroups(records, TODAY, { priority: 'high' }).matching, 1);
  const wish = record({ kind: 'wish', text: 'w', createdAt: AT, notYet: true, askEvery: 30, lookAgain: TODAY }, 'w');
  assert.deepEqual(wishesToLookAt([wish], TODAY).map(({ id }) => id), ['w']);
  assert.deepEqual(wishesToLookAt([wish], '2026-12-27'), []);
});

test('files travel in the photo file beside photos, and the older format still restores', async () => {
  const image = new Blob([Uint8Array.of(0xff, 0xd8, 0xff, 1)], { type: 'image/jpeg' });
  const items = [
    { id: 'a', noteId: 'n', createdAt: AT, image },
    { id: 'b', noteId: 'n', createdAt: AT, image: new Blob(['<script>']), name: 'x.html', type: 'text/html' },
  ];
  for (const password of ['', 'correct horse']) {
    const file = await buildPhotoFile(items, new Date(AT), password);
    const { photos } = await readPhotos(file, await readPhotoHeader(file), password);
    assert.deepEqual(photos.map(({ name, type, image: saved }) => [name, type, saved.type]),
      [[undefined, undefined, 'image/jpeg'], ['x.html', 'text/html', 'application/octet-stream']]);
  }
  const old = Buffer.from(await (await buildPhotoFile(items.slice(0, 1), new Date(AT))).arrayBuffer()).toString('latin1');
  const file = new Blob([Buffer.from(old.replace('"format":2', '"format":1'), 'latin1')]);
  assert.equal((await readPhotos(file, await readPhotoHeader(file))).photos.length, 1);
});
