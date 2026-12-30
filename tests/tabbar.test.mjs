import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.matchMedia = () => ({});
const { tabAt, pillPosition } = await import('../app/tabbar.js');

test('the tab under a finger is the nearest one, the end tabs included', () => {
  const centres = [30, 90, 150];
  assert.deepEqual([-50, 59, 61, 500].map((x) => tabAt(x, centres)), [0, 0, 1, 2]);
});

test('the pill follows the finger and resists past the end tabs', () => {
  assert.deepEqual([50, 20, 170].map((x) => pillPosition(x, 30, 150)), [50, 28, 154]);
});
