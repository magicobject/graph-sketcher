// The phone sheet's arithmetic: which arrangement a screen gets, how high the three heights are, and where a drag ends.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heightAfterDrag, layoutFor, nextHeight, sheetHeights } from '../../src/ui/sheet.ts';

test('the arrangement follows the size of the screen and of its text', () => {
  const at = (widthPx: number, heightPx: number, textPx = 16): string => layoutFor({ widthPx, heightPx, textPx });
  assert.equal(at(900, 700), 'wide');
  assert.equal(at(1280, 400), 'wide');
  assert.equal(at(899, 700), 'sheet');
  assert.equal(at(320, 568), 'sheet');
  assert.equal(at(844, 390), 'side');
  assert.equal(at(667, 375), 'side');
  // Too little room for three heights, so the page scrolls: large text, or a screen zoomed to 400%.
  assert.equal(at(320, 568, 32), 'page');
  assert.equal(at(844, 390, 32), 'page');
  assert.equal(at(320, 256), 'page');
});

test('the three heights keep their order on any screen', () => {
  assert.deepEqual(sheetHeights({ appPx: 844, peekPx: 176, stripPx: 60, isChoosing: false }), { peek: 176, half: 388, full: 784 });
  // The choice of level and its examples need more room.
  assert.equal(sheetHeights({ appPx: 844, peekPx: 176, stripPx: 60, isChoosing: true }).half, 464);
  const small = sheetHeights({ appPx: 300, peekPx: 176, stripPx: 200, isChoosing: false });
  assert.ok(small.peek <= small.half && small.half <= small.full);
});

const HEIGHTS = { peek: 176, half: 354, full: 784 };

test('a drag ends at the nearest height', () => {
  const still = (releasedPx: number): string => heightAfterDrag(HEIGHTS, releasedPx, 0);
  assert.equal(still(200), 'peek');
  assert.equal(still(300), 'half');
  assert.equal(still(400), 'half');
  assert.equal(still(700), 'full');
});

test('a flick goes one further, in its direction', () => {
  assert.equal(heightAfterDrag(HEIGHTS, 230, 1), 'half');
  assert.equal(heightAfterDrag(HEIGHTS, 380, 1), 'full');
  assert.equal(heightAfterDrag(HEIGHTS, 340, -1), 'peek');
  assert.equal(heightAfterDrag(HEIGHTS, 700, -1), 'half');
  assert.equal(heightAfterDrag(HEIGHTS, 790, 1), 'full');
  assert.equal(heightAfterDrag(HEIGHTS, 170, -1), 'peek');
});

test('the grab bar goes to the next height, and round again', () => {
  assert.deepEqual([nextHeight('peek'), nextHeight('half'), nextHeight('full')], ['half', 'full', 'peek']);
});
