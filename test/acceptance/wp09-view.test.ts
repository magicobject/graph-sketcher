import assert from 'node:assert/strict';
import { axisTicks, fitWindow, withEqualScales, zoomAbout } from '../../src/core/view.ts';
import type { Viewport } from '../../src/core/types.ts';
import { packageTest } from '../support/package-test.ts';
import { assertClose } from '../support/helpers.ts';

const VIEW: Viewport = { left: -10, right: 10, bottom: -5, top: 5, widthPx: 800, heightPx: 600 };

packageTest('WP9', 'whole-number marks', () => {
  assert.deepEqual(axisTicks(0, 5, 500, 'decimal', 60).map((tick) => tick.label), ['0', '1', '2', '3', '4', '5']);
  assert.deepEqual(axisTicks(-0.2, 0.2, 400, 'decimal', 60).map((tick) => tick.label), ['-0.2', '-0.1', '0', '0.1', '0.2']);
});

packageTest('WP9', 'marks in multiples of π, and in degrees', () => {
  assert.deepEqual(axisTicks(-Math.PI, Math.PI, 400, 'pi', 60).map((tick) => tick.label), ['-π', '-π/2', '0', 'π/2', 'π']);
  assert.deepEqual(axisTicks(0, 360, 400, 'degrees', 60).map((tick) => tick.label), ['0', '90', '180', '270', '360']);
});

packageTest('WP9', 'marks keep their distance at every zoom', () => {
  for (let exponent = -6; exponent <= 6; exponent += 0.25) {
    const width = 10 ** exponent;
    for (const style of ['decimal', 'pi', 'degrees'] as const) {
      const ticks = axisTicks(-width / 3, width, 800, style, 60);
      assert.ok(ticks.length <= 14, `${style} ${width}`);
      if (style === 'decimal') assert.ok(ticks.length >= 3, `${style} ${width}`);
      ticks.slice(1).forEach((tick, index) => assert.ok(((tick.value - (ticks[index]?.value ?? 0)) / (width * 4 / 3)) * 800 >= 59.9));
      assert.ok(ticks.every((tick) => tick.label !== '-0'));
      // 0.30000000000000004 has 17 significant digits; a real mark needs at most 3.
      if (style === 'decimal') assert.ok(ticks.every((tick) => tick.label.replace(/\D/g, '').replace(/^0+|0+$/g, '').length <= 3), `${width}`);
    }
  }
});

packageTest('WP9', 'zooming keeps the point under the finger still', () => {
  const zoomed = zoomAbout(VIEW, 2, { x: 4, y: 1 });
  assertClose(zoomed.right - zoomed.left, 10, 1e-12, 'width');
  assertClose((4 - zoomed.left) / (zoomed.right - zoomed.left), 14 / 20, 1e-12, 'x stays put');
  assertClose((1 - zoomed.bottom) / (zoomed.top - zoomed.bottom), 6 / 10, 1e-12, 'y stays put');
  let view = VIEW;
  for (let count = 0; count < 200; count += 1) view = zoomAbout(view, 2, { x: 0, y: 0 });
  assert.ok(view.right - view.left >= 1e-6);
  for (let count = 0; count < 400; count += 1) view = zoomAbout(view, 0.5, { x: 0, y: 0 });
  assert.ok(view.right - view.left <= 1e7);
});

packageTest('WP9', 'equal scales only ever show more', () => {
  const equal = withEqualScales(VIEW);
  assertClose((equal.right - equal.left) / equal.widthPx, (equal.top - equal.bottom) / equal.heightPx, 1e-12, 'one unit is one length');
  assert.ok(equal.left <= VIEW.left && equal.right >= VIEW.right && equal.bottom <= VIEW.bottom && equal.top >= VIEW.top);
});

packageTest('WP9', 'fit', () => {
  const edges = ({ left, right, bottom, top }: Viewport) => [left, right, bottom, top];
  assert.deepEqual(edges(fitWindow([], 20, 800, 800, false)), [-10, 10, -10, 10]);
  assert.deepEqual(edges(fitWindow([{ x: 0, y: 0 }], 10, 800, 800, false)), [-5, 5, -5, 5]);
  edges(fitWindow([{ x: 20, y: -40 }], 10, 800, 800, false)).forEach((edge, index) => assertClose(edge, [-3, 23, -46, 6][index] ?? NaN, 1e-12, 'the origin is always included'));
  const equal = fitWindow([{ x: 20, y: 0 }], 10, 800, 400, true);
  assertClose((equal.right - equal.left) / 800, (equal.top - equal.bottom) / 400, 1e-12, 'equal scales');
});
