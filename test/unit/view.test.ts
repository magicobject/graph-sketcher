// Edge cases of the axes, zoom and fit that the acceptance tests do not pin down.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { axisTicks, fitWindow, withEqualScales, zoomAbout } from '../../src/core/view.ts';
import type { Viewport } from '../../src/core/types.ts';

const PI_SYMBOL = String.fromCharCode(0x03c0);
const labelsOf = (ticks: ReturnType<typeof axisTicks>): readonly string[] => ticks.map((tick) => tick.label);

test('decimal marks drop trailing zeros', () => {
  assert.deepEqual(labelsOf(axisTicks(0, 1, 400, 'decimal', 60)), ['0', '0.2', '0.4', '0.6', '0.8', '1']);
  assert.deepEqual(labelsOf(axisTicks(0, 0.001, 400, 'decimal', 60)), ['0', '0.0002', '0.0004', '0.0006', '0.0008', '0.001']);
});

test('a range with no room for any mark gives no marks, and an empty or backwards range gives none', () => {
  assert.deepEqual(axisTicks(3, 3, 400, 'decimal', 60), []);
  assert.deepEqual(axisTicks(5, 0, 400, 'decimal', 60), []);
});

test('pi marks are written in lowest terms', () => {
  assert.deepEqual(labelsOf(axisTicks(-2 * Math.PI, 2 * Math.PI, 400, 'pi', 60)), [`-2${PI_SYMBOL}`, `-${PI_SYMBOL}`, '0', `${PI_SYMBOL}`, `2${PI_SYMBOL}`]);
  assert.deepEqual(labelsOf(axisTicks(0, Math.PI / 2, 150, 'pi', 60)), ['0', `${PI_SYMBOL}/4`, `${PI_SYMBOL}/2`]);
});

test('below pi/12 the pi style falls back to decimals, and below 1 degree the degrees style does', () => {
  const piTicks = labelsOf(axisTicks(0, 0.01, 400, 'pi', 60));
  assert.ok(piTicks.every((label) => !label.includes(PI_SYMBOL)), piTicks.join(' '));
  const degreeTicks = labelsOf(axisTicks(0, 0.5, 400, 'degrees', 60));
  assert.deepEqual(degreeTicks, ['0', '0.1', '0.2', '0.3', '0.4', '0.5']);
});

test('degree marks above a full turn are whole numbers', () => {
  assert.deepEqual(labelsOf(axisTicks(0, 100000, 400, 'degrees', 60)), ['0', '18000', '36000', '54000', '72000', '90000']);
});

test('zooming at the edge of the plane keeps that edge still', () => {
  const view: Viewport = { left: -10, right: 10, bottom: -5, top: 5, widthPx: 800, heightPx: 600 };
  const zoomed = zoomAbout(view, 4, { x: -10, y: 5 });
  assert.equal(zoomed.left, -10);
  assert.equal(zoomed.top, 5);
  assert.equal(zoomed.right - zoomed.left, 5);
});

test('zooming keeps the aspect ratio of the window', () => {
  const view: Viewport = { left: -10, right: 30, bottom: -5, top: 5, widthPx: 800, heightPx: 600 };
  const zoomed = zoomAbout(view, 3, { x: 7, y: -1 });
  assert.ok(Math.abs((zoomed.right - zoomed.left) / (zoomed.top - zoomed.bottom) - 40 / 10) < 1e-12);
});

test('equal scales widen the axis with the finer scale, not the coarser', () => {
  const view: Viewport = { left: 0, right: 100, bottom: 0, top: 10, widthPx: 100, heightPx: 100 };
  const equal = withEqualScales(view);
  assert.equal(equal.left, 0);
  assert.equal(equal.right, 100);
  assert.equal(equal.bottom, -45);
  assert.equal(equal.top, 55);
});

test('fit with a box that already spans more than the minimum keeps the 15% padding', () => {
  const fitted = fitWindow([{ x: 0, y: 0 }, { x: 100, y: 50 }], 10, 800, 600, false);
  assert.equal(fitted.left, -15);
  assert.equal(fitted.right, 115);
  assert.equal(fitted.bottom, -7.5);
  assert.equal(fitted.top, 57.5);
  assert.equal(fitted.widthPx, 800);
  assert.equal(fitted.heightPx, 600);
});

test('a window far from 0 whose marks cannot be told apart exactly returns none, quickly', () => {
  assert.deepEqual(axisTicks(1e9, 1000000000.000001, 800, 'decimal', 60), []);
  assert.deepEqual(axisTicks(1e15, 1e15 + 1, 800, 'decimal', 60), []);
  assert.deepEqual(axisTicks(1e16, 1e16 + 10, 800, 'decimal', 60), []);
});

test('marks far from 0 that are still exact keep their digits', () => {
  assert.deepEqual(axisTicks(3e9, 3000000000.000005, 800, 'decimal', 60), []);
});

test('a mark exactly on the left edge of a window far from 0 is kept', () => {
  assert.deepEqual(labelsOf(axisTicks(1000.000024, 1000.000033, 800, 'decimal', 60)), [
    '1000.000024', '1000.000025', '1000.000026', '1000.000027', '1000.000028',
    '1000.000029', '1000.00003', '1000.000031', '1000.000032', '1000.000033',
  ]);
});

test('zooming in far from 0 stops at a limit set by the distance from 0, and the marks there are correct', () => {
  let view: Viewport = { left: -10, right: 10, bottom: -5, top: 5, widthPx: 800, heightPx: 600 };
  for (let count = 0; count < 60; count += 1) view = zoomAbout(view, 2, { x: 1e9, y: 0 });
  const widthUnits = view.right - view.left;
  const furthestEdgeUnits = Math.max(Math.abs(view.left), Math.abs(view.right));
  assert.ok(widthUnits >= 1e-9 * furthestEdgeUnits, `width ${widthUnits} against edge ${furthestEdgeUnits}`);
  assert.ok(widthUnits < 2, `width ${widthUnits}`);
  const ticks = axisTicks(view.left, view.right, 800, 'decimal', 60);
  assert.ok(ticks.length >= 2 && ticks.length <= 14, `${ticks.length} marks`);
  for (const tick of ticks) assert.ok(tick.value >= view.left - 1e-6 && tick.value <= view.right + 1e-6, tick.label);
});

test('zooming out of a window already wider than 1e7 leaves it unchanged, and zooming in still works', () => {
  const wide: Viewport = { left: -1e8, right: 1e8, bottom: -1e8, top: 1e8, widthPx: 800, heightPx: 600 };
  const zoomedOut = zoomAbout(wide, 0.5, { x: 0, y: 0 });
  assert.equal(zoomedOut.left, -1e8);
  assert.equal(zoomedOut.right, 1e8);
  const zoomedIn = zoomAbout(wide, 2, { x: 0, y: 0 });
  assert.equal(zoomedIn.right - zoomedIn.left, 1e8);
});

test('fit leaves out points further than 1e6 from 0', () => {
  assert.deepEqual(fitWindow([{ x: 2e6, y: 0 }, { x: 3, y: 4 }], 10, 800, 600, false), fitWindow([{ x: 3, y: 4 }], 10, 800, 600, false));
  assert.deepEqual(fitWindow([{ x: 3, y: -5e6 }, { x: 3, y: 4 }], 10, 800, 600, false), fitWindow([{ x: 3, y: 4 }], 10, 800, 600, false));
});

test('marks are never outside the window, even where numbers run out of digits', () => {
  for (const [from, to] of [[5e8, 500000000.000001], [8e8, 800000000.000001], [1000.000023, 1000.000033]] as const) {
    for (const tick of axisTicks(from, to, 800, 'decimal', 60)) assert.ok(tick.value >= from - 1e-9 && tick.value <= to + 1e-9, `${tick.value}`);
  }
});

test('zooming in a long way up the y-axis stops before the height is lost', () => {
  let view: Viewport = { left: -10, right: 10, bottom: 1e10 - 5, top: 1e10 + 5, widthPx: 800, heightPx: 400 };
  for (let step = 0; step < 30; step += 1) view = zoomAbout(view, 2, { x: 0, y: 1e10 });
  assert.ok(view.top - view.bottom > 1, `${view.top - view.bottom}`);
  assert.ok(axisTicks(view.bottom, view.top, 400, 'decimal', 60).length >= 2);
});
