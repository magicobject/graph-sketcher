// Implicit curves and regions made of many small loops: every loop must be drawn, however the window falls on them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutIntoCells } from '../../src/core/sample-cells.ts';
import { fieldOver } from '../../src/core/sample-field.ts';
import { screenOf } from '../../src/core/sample-trace.ts';
import { shortestWavePx, valueIfNeverZero } from '../../src/core/sample-waves.ts';
import { sampleImplicit, sampleRegion, type RegionDrawing } from '../../src/core/sample.ts';
import type { CurvePiece, Expr, Point, Viewport } from '../../src/core/types.ts';
import { statementOf } from '../support/helpers.ts';

const PHONE: Viewport = { left: -10, right: 10, bottom: -17.33, top: 17.33, widthPx: 390, heightPx: 676 };
const STRETCHED_PHONE: Viewport = { ...PHONE, bottom: -3, top: 3 };
const FLAT_PHONE: Viewport = { ...PHONE, bottom: -60, top: 60 };
const SQUARE: Viewport = { left: -10, right: 10, bottom: -10, top: 10, widthPx: 800, heightPx: 800 };
const DESKTOP: Viewport = { left: -20, right: 20, bottom: -12.86, top: 12.86, widthPx: 1400, heightPx: 900 };
/** Fractions of a pixel, so that the loops fall differently on the first cells. */
const SHIFTS_PX = [0, 0.37, 1.3];
/** How far the drawing of a loop may stop short of its ends. */
const TOLERANCE_PX = 2;

const pxPerUnitAcross = (view: Viewport): number => view.widthPx / (view.right - view.left);
const pxPerUnitUp = (view: Viewport): number => view.heightPx / (view.top - view.bottom);

function movedBy(view: Viewport, px: number): Viewport {
  const [across, up] = [px / pxPerUnitAcross(view), px / pxPerUnitUp(view)];
  return { ...view, left: view.left + across, right: view.right + across, bottom: view.bottom + up, top: view.top + up };
}

function curveOf(text: string, view: Viewport): readonly CurvePiece[] {
  const statement = statementOf(text);
  assert.ok(statement.kind === 'implicit', text);
  return sampleImplicit(statement.left, statement.right, {}, view);
}

interface Box { readonly left: number; readonly right: number; readonly bottom: number; readonly top: number }

function boxOf(points: readonly Point[]): Box {
  const [across, up] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  return { left: Math.min(...across), right: Math.max(...across), bottom: Math.min(...up), top: Math.max(...up) };
}

const inPixels = ({ x, y }: Point, view: Viewport): Point => ({ x: (x - view.left) * pxPerUnitAcross(view), y: (y - view.bottom) * pxPerUnitUp(view) });

const isNear = (one: Point, other: Point): boolean => Math.hypot(one.x - other.x, one.y - other.y) <= 1;
const isBeside = (one: Box, other: Box): boolean =>
  one.left <= other.right + 1 && other.left <= one.right + 1 && one.bottom <= other.top + 1 && other.bottom <= one.top + 1;

interface DrawnLoop { readonly points: readonly Point[]; readonly ends: readonly Point[]; readonly box: Box }

/** A box round each loop drawn, in pixels. A piece that ends less than a pixel from another looks like part of it. */
function loopsDrawn(pieces: readonly CurvePiece[], view: Viewport): readonly Box[] {
  const isJoined = (one: DrawnLoop, other: DrawnLoop): boolean =>
    isBeside(one.box, other.box) && (one.ends.some((end) => other.points.some((point) => isNear(end, point))) || other.ends.some((end) => one.points.some((point) => isNear(end, point))));
  let loops: readonly DrawnLoop[] = [];
  for (const { points: line } of pieces) {
    const points = line.map((point) => inPixels(point, view));
    const [first, last] = [points[0], points.at(-1)];
    const ends = first !== undefined && last !== undefined && line[0] !== line.at(-1) ? [first, last] : [];
    const piece: DrawnLoop = { points, ends, box: boxOf(points) };
    const parts = [piece, ...loops.filter((loop) => isJoined(loop, piece))];
    const all = parts.flatMap((part) => part.points);
    loops = [...loops.filter((loop) => !parts.includes(loop)), { points: all, ends: parts.flatMap((part) => part.ends), box: boxOf(all) }];
  }
  return loops.map(({ box }) => box);
}

/** Where the loops of y^2 = sin(kx) - level are, those cut by the edge of the window left out, in pixels. */
function trueLoops(frequency: number, level: number, view: Viewport): readonly Box[] {
  const start = Math.asin(level) / frequency;
  const end = Math.PI / frequency - start;
  const turn = (2 * Math.PI) / frequency;
  const height = Math.sqrt(1 - level);
  const loops: Box[] = [];
  for (let first = Math.floor(view.left / turn) - 1; first * turn < view.right; first += 1) {
    const [lowest, highest] = [inPixels({ x: first * turn + start, y: -height }, view), inPixels({ x: first * turn + end, y: height }, view)];
    if (lowest.x > 1 && highest.x < view.widthPx - 1) loops.push({ left: lowest.x, right: highest.x, bottom: lowest.y, top: highest.y });
  }
  return loops;
}

const isSameBox = (one: Box, other: Box): boolean =>
  [one.left - other.left, one.right - other.right, one.bottom - other.bottom, one.top - other.top].every((difference) => Math.abs(difference) <= TOLERANCE_PX);

function assertEveryLoop(drawn: readonly Box[], expected: readonly Box[], view: Viewport, message: string): void {
  const missing = expected.filter((loop) => drawn.filter((box) => isSameBox(box, loop)).length !== 1);
  assert.equal(missing.length, 0, `${message}: ${missing.length} of ${expected.length} loops missing, cut short or drawn twice, the first at ${JSON.stringify(missing[0])}`);
  const isWhole = ({ left, right }: Box): boolean => left > 2 * TOLERANCE_PX && right < view.widthPx - 2 * TOLERANCE_PX;
  assert.ok(drawn.filter(isWhole).length <= expected.length, `${message}: ${drawn.filter(isWhole).length} loops drawn, not ${expected.length}`);
}

test('y^2 = sin(10x) on a phone has all 32 of its loops', () => {
  // The loops start where 10x is a whole number of turns. That is from -15 to 15 turns, and one cut by each side.
  const loops = loopsDrawn(curveOf('y^2 = sin(10x)', PHONE), PHONE);
  assert.equal(trueLoops(10, 0, PHONE).length, 31);
  assert.equal(loops.length, 32);
});

test('every loop of y^2 = sin(kx) is drawn, down to 8 or 10 pixels from one to the next', () => {
  const windows: readonly { readonly name: string; readonly view: Viewport; readonly wavesPx: readonly number[] }[] = [
    { name: 'phone', view: PHONE, wavesPx: [31, 23, 17, 16, 15, 13, 12, 11, 10, 9, 8] },
    { name: 'flat phone', view: FLAT_PHONE, wavesPx: [24, 15, 12, 10, 9, 8] },
    { name: 'stretched phone', view: STRETCHED_PHONE, wavesPx: [24, 16, 13, 12, 10] },
    { name: 'square', view: SQUARE, wavesPx: [24, 16, 13, 11, 10, 8] },
    { name: 'desktop', view: DESKTOP, wavesPx: [24, 16, 12, 10] },
  ];
  for (const { name, view, wavesPx } of windows) {
    for (const wavePx of wavesPx) {
      const frequency = Number(((2 * Math.PI * pxPerUnitAcross(view)) / wavePx).toFixed(3));
      for (const level of [0, 0.8]) {
        for (const shiftPx of view.widthPx === PHONE.widthPx ? SHIFTS_PX : [0.37]) {
          const moved = movedBy(view, shiftPx);
          const text = level === 0 ? `y^2 = sin(${frequency}x)` : `y^2 = sin(${frequency}x) - ${level}`;
          assertEveryLoop(loopsDrawn(curveOf(text, moved), moved), trueLoops(frequency, level, moved), moved, `${text}, ${name} moved by ${shiftPx} px`);
        }
      }
    }
  }
});

test('the same with x and y swapped', () => {
  const swapped = (box: Box): Box => ({ left: box.bottom, right: box.top, bottom: box.left, top: box.right });
  const onItsSide: Viewport = { left: PHONE.bottom, right: PHONE.top, bottom: PHONE.left, top: PHONE.right, widthPx: PHONE.heightPx, heightPx: PHONE.widthPx };
  for (const frequency of [6, 8, 10, 12, 15]) {
    for (const shiftPx of SHIFTS_PX) {
      const [moved, asIfUpright] = [movedBy(onItsSide, shiftPx), movedBy(PHONE, shiftPx)];
      const drawn = loopsDrawn(curveOf(`x^2 = sin(${frequency}y)`, moved), moved).map(swapped);
      assertEveryLoop(drawn, trueLoops(frequency, 0, asIfUpright), asIfUpright, `x^2 = sin(${frequency}y) moved by ${shiftPx} px`);
    }
  }
});

test('loops all over the window: sin x sin y = 0.5 and 0.9 zoomed out', () => {
  for (const { size, wavePx, levels } of [
    { size: PHONE, wavePx: 28, levels: [0.5, 0.9] }, { size: PHONE, wavePx: 20, levels: [0.5, 0.9] }, { size: PHONE, wavePx: 14, levels: [0.5] },
    { size: SQUARE, wavePx: 28, levels: [0.5, 0.9] }, { size: SQUARE, wavePx: 20, levels: [0.5] },
  ]) {
    const { widthPx, heightPx } = size;
    const [right, top] = [(Math.PI * widthPx) / wavePx, (Math.PI * heightPx) / wavePx];
    const view = movedBy({ left: -right, right, bottom: -top, top, widthPx, heightPx }, 0.37);
    for (const level of levels) {
      const reach = Math.PI / 2 - Math.asin(level);
      const drawn = loopsDrawn(curveOf(`sin x sin y = ${level}`, view), view);
      let expected = 0;
      let missing = 0;
      // Round each point where both sines are 1, or both are -1.
      for (let column = Math.ceil(view.left / Math.PI); column * Math.PI < view.right; column += 1) {
        for (let row = Math.ceil(view.bottom / Math.PI); row * Math.PI < view.top; row += 1) {
          if ((column + row) % 2 !== 0) continue;
          const [x, y] = [(column + 0.5) * Math.PI, (row + 0.5) * Math.PI];
          const [low, high] = [inPixels({ x: x - reach, y: y - reach }, view), inPixels({ x: x + reach, y: y + reach }, view)];
          if (low.x < 1 || low.y < 1 || high.x > view.widthPx - 1 || high.y > view.heightPx - 1) continue;
          expected += 1;
          if (!drawn.some((box) => isSameBox(box, { left: low.x, right: high.x, bottom: low.y, top: high.y }))) missing += 1;
        }
      }
      assert.ok(expected > 100);
      assert.equal(missing, 0, `sin x sin y = ${level} at ${widthPx} px, ${wavePx} px to a wave: ${missing} of ${expected} loops missing`);
    }
  }
});

test('waves inside waves, multiplied together and squared are found too', () => {
  // Each of these is another way to write y^2 = sin(10x) - level, or repeats as often.
  for (const text of ['y^2 = 2sin(5x) cos(5x)', 'y^2 = 1 - 2(sin(5x - \u03c0/4))^2', 'y^2 + sin(-10x) = 0']) {
    const moved = movedBy(PHONE, 0.37);
    assertEveryLoop(loopsDrawn(curveOf(text, moved), moved), trueLoops(10, 0, moved), moved, text);
  }
});

const areaOf = (polygon: readonly Point[]): number => Math.abs(polygon.reduce((twice, point, index) => {
  const next = polygon[(index + 1) % polygon.length] ?? point;
  return twice + point.x * next.y - next.x * point.y;
}, 0)) / 2;

/** The points of the outline of a region that are not beside a corner of its fill, those at the sides of the window left out. */
function looseOutline({ inside, boundary }: RegionDrawing, view: Viewport): readonly Point[] {
  const corners = inside.flat().map((point) => inPixels(point, view));
  const outline = boundary.flatMap(({ points }) => points.map((point) => inPixels(point, view)));
  return outline.filter((point) => point.x > 1 && point.x < view.widthPx - 1 && !corners.some((corner) => isNear(corner, point)));
}

test('regions of fine waves: the fill has every loop and stops at the outline', () => {
  /** The integral of the square root of sin x from 0 to pi. */
  const HALF_AREA_OF_A_LOOP = 2.3962804694711844;
  for (const frequency of [8, 10, 13]) {
    for (const shiftPx of SHIFTS_PX) {
      const view = movedBy(PHONE, shiftPx);
      const region = statementOf(`y^2 < sin(${frequency}x)`);
      assert.ok(region.kind === 'region');
      const sampled = sampleRegion(region.left, region.relation, region.right, {}, view);
      const { inside, boundary } = sampled;
      const message = `y^2 < sin(${frequency}x) moved by ${shiftPx} px`;
      const expected = trueLoops(frequency, 0, view);
      assertEveryLoop(loopsDrawn(boundary, view), expected, view, message);
      const trueArea = ((2 * HALF_AREA_OF_A_LOOP) / frequency) * pxPerUnitAcross(view) * pxPerUnitUp(view);
      const filled = inside.map((polygon) => polygon.map((point) => inPixels(point, view)));
      for (const loop of expected) {
        const within = filled.filter((polygon) => polygon.every(({ x }) => x > loop.left - 1 && x < loop.right + 1));
        const area = within.reduce((sum, polygon) => sum + areaOf(polygon), 0);
        assert.ok(Math.abs(area - trueArea) < 0.04 * trueArea, `${message}: the loop at ${loop.left} px has ${area} square pixels filled, not ${trueArea}`);
      }
      assert.deepEqual(looseOutline(sampled, view), [], `${message}: points of the outline that are not on the fill`);
      const outside = sampleRegion(region.left, 'greater', region.right, {}, view).inside.reduce((sum, polygon) => sum + areaOf(polygon), 0);
      const both = outside + inside.reduce((sum, polygon) => sum + areaOf(polygon), 0);
      const whole = (view.right - view.left) * (view.top - view.bottom);
      assert.ok(Math.abs(both - whole) < 0.001 * whole, `${message}: the two sides make ${both}, not ${whole}`);
    }
  }
});

/** How far from the x-axis the drawing goes in each stretch of this width, above it and below it: the nearest and the furthest, in pixels. */
function reachByStretch(text: string, width: number, view: Viewport): ReadonlyMap<string, { readonly nearest: number; readonly furthest: number }> {
  const reach = new Map<string, { nearest: number; furthest: number }>();
  for (const { x, y } of curveOf(text, view).flatMap(({ points }) => points)) {
    const name = `${Math.floor(x / width)} ${y > 0 ? 'above' : 'below'}`;
    const heightPx = Math.abs(y) * pxPerUnitUp(view);
    const { nearest, furthest } = reach.get(name) ?? { nearest: Infinity, furthest: 0 };
    reach.set(name, { nearest: Math.min(nearest, heightPx), furthest: Math.max(furthest, heightPx) });
  }
  return reach;
}

/** The numbers of the stretches of this width that are wholly in the window. */
const wholeStretches = (width: number, view: Viewport): readonly number[] => {
  const first = Math.ceil(view.left / width);
  return Array.from({ length: Math.floor(view.right / width) - first }, (_, index) => first + index);
};

test('every U of y sin(kx) = 1 goes all the way to its tip, 1 from the x-axis', () => {
  const WIDE_SQUARE: Viewport = { ...SQUARE, left: -15, right: 15, bottom: -15, top: 15 };
  for (const { name, view, frequencies } of [
    { name: 'phone', view: PHONE, frequencies: [6, 9, 10, 12] },
    { name: 'square', view: SQUARE, frequencies: [8, 10, 12] },
    { name: 'wide square', view: WIDE_SQUARE, frequencies: [8, 10, 12] },
    { name: 'desktop', view: DESKTOP, frequencies: [8, 9, 10] },
  ]) {
    for (const frequency of frequencies) {
      for (const shiftPx of SHIFTS_PX) {
        const moved = movedBy(view, shiftPx);
        const width = Math.PI / frequency;
        const reach = reachByStretch(`y sin(${frequency}x) = 1`, width, moved);
        const stretches = wholeStretches(width, moved);
        const isTipDrawn = (stretch: number): boolean => {
          const side = stretch % 2 === 0 ? 'above' : 'below';
          return Math.abs((reach.get(`${stretch} ${side}`)?.nearest ?? Infinity) - pxPerUnitUp(moved)) <= TOLERANCE_PX;
        };
        const cutShort = stretches.filter((stretch) => !isTipDrawn(stretch));
        assert.ok(stretches.length > 30);
        assert.deepEqual(cutShort, [], `y sin(${frequency}x) = 1, ${name} moved by ${shiftPx} px: ${cutShort.length} of ${stretches.length} tips cut off`);
      }
    }
  }
});

test('equal peaks of y^2 = 1/(1.1 - sin(kx)) are drawn at nearly equal heights', () => {
  // The narrower peaks cannot all be drawn to their ends with the work allowed. docs/later.md says how far short they stop.
  for (const { view, frequency, tolerancePx } of [{ view: PHONE, frequency: 6, tolerancePx: 1 }, { view: SQUARE, frequency: 10, tolerancePx: 6 }]) {
    for (const shiftPx of SHIFTS_PX) {
      const moved = movedBy(view, shiftPx);
      const width = (2 * Math.PI) / frequency;
      const reach = reachByStretch(`y^2 = 1/(1.1 - sin(${frequency}x))`, width, moved);
      const peakPx = Math.sqrt(1 / 0.1) * pxPerUnitUp(moved);
      for (const stretch of wholeStretches(width, moved)) {
        for (const side of ['above', 'below']) {
          const shortByPx = peakPx - (reach.get(`${stretch} ${side}`)?.furthest ?? 0);
          assert.ok(Math.abs(shortByPx) <= tolerancePx, `k = ${frequency} at ${view.widthPx} px moved by ${shiftPx} px: peak ${stretch} ${side} is ${shortByPx} px short`);
        }
      }
    }
  }
});

test('a break in a part of the window with nothing else in it is not passed over', () => {
  // Near x = 1 the curve goes up beside the break, far above the waves, and less than a pixel from it.
  for (const shiftPx of SHIFTS_PX) {
    const view = movedBy(PHONE, shiftPx);
    const heightsPx = curveOf('y^2 = sin(10x) + 1/(x - 1)', view).flatMap(({ points }) => points)
      .filter(({ x, y }) => Math.abs(x - 1) < 1 / pxPerUnitAcross(view) && y > 0).map((point) => inPixels(point, view).y).sort((one, other) => one - other);
    const [lowest, highest] = [heightsPx[0], heightsPx.at(-1)];
    assert.ok(lowest !== undefined && highest !== undefined && highest > view.heightPx - 2, `moved by ${shiftPx} px: the curve stops at ${highest} px, not the top`);
    const widestGapPx = Math.max(...heightsPx.slice(1).map((height, index) => height - (heightsPx[index] ?? height)));
    assert.ok(widestGapPx <= 32, `moved by ${shiftPx} px: a gap of ${widestGapPx} px beside the break`);
  }
});

test('the work done stays near the allowance, however hard the curve', () => {
  // Work is counted as it is done, so the last cells looked at can go over it, but not by more than a quarter of the 8 million
  // steps allowed for fine waves.
  const LARGEST_OVERSPEND = 2_000_000;
  for (const text of ['y sin(10x) = 1', 'y^2 = 1/(1.1 - sin(10x))', 'y tan(5x) = 1', 'sin(4x) = sin(4y)']) {
    for (const view of [PHONE, SQUARE, DESKTOP]) {
      const field = fieldOf(text, view);
      cutIntoCells(field, false);
      assert.ok(field.work.left > -LARGEST_OVERSPEND, `${text} at ${view.widthPx} px: ${field.work.left} left`);
    }
  }
});

test('a ridge a pixel or two wide is found where a corner of a cell of the usual size is near it', () => {
  // It runs slanting up from the waves. In some positions of the window it is still missed: docs/later.md.
  const size = 600;
  for (const shiftPx of [0, 0.37]) {
    const view = movedBy({ ...SQUARE, widthPx: size, heightPx: size }, shiftPx);
    const [lowest, highest] = [0.5, 9.5];
    const heights = curveOf('cos(13.6x) + 5.1y = 55.1e^(-2026(x + y)^2)', view).flatMap(({ points }) => points)
      .filter(({ x, y }) => Math.abs(x + y) < 0.1 && y > lowest && y < highest).map(({ y }) => y);
    const inOrder = [lowest, ...heights, highest].sort((one, other) => one - other);
    const widestGapPx = Math.max(...inOrder.slice(1).map((height, index) => height - (inOrder[index] ?? height))) * pxPerUnitUp(view);
    assert.ok(widestGapPx <= 32, `moved by ${shiftPx} px: a gap of ${widestGapPx} px in the ridge`);
  }
});

test('a thin spike that runs into a part of the window with nothing else in it is on the edge of the fill all the way', () => {
  const region = statementOf('cos(14x) + 5y < 30e^(-1000(x + y)^2)');
  assert.ok(region.kind === 'region');
  const sampled = sampleRegion(region.left, region.relation, region.right, {}, PHONE);
  assert.ok(sampled.boundary.length > 0);
  assert.deepEqual(looseOutline(sampled, PHONE), []);
});

const differenceOf = (text: string): Expr => {
  const statement = statementOf(text);
  assert.ok(statement.kind === 'implicit' || statement.kind === 'region', text);
  return { kind: 'binary', operator: 'subtract', left: statement.left, right: statement.right };
};

function fieldOf(text: string, view: Viewport) {
  const difference = differenceOf(text);
  const screen = screenOf(view);
  assert.ok(screen !== null && difference.kind === 'binary');
  return fieldOver(difference.left, difference.right, {}, screen);
}

test('curves with no fine waves are drawn from the same first cells as before, so they come out the same', () => {
  const USUAL_PARTS = 16;
  for (const text of [
    'x^2 + y^2 = 25', 'x^2 + y^2 = 0.001', 'x y = 0.001', 'x y = 1', 'x^2 - y^2 = 4', 'x^2 = y^2', 'x^3 + y^3 = 6xy', '(x^2 + y^2 - 9)(x^2 + y^2 - 1) = 0',
    'x^2 + y^2 < 25', 'y (x^2 - 1)/(x - 1) = 2', 'sin x = cos y', 'y^2 = sin x', 'y^2 = sin(3x)', 'tan x = y^2', 'x sin y = 1',
  ]) {
    for (const view of [PHONE, SQUARE]) assert.equal(fieldOf(text, view).cellParts, USUAL_PARTS, `${text} at ${view.widthPx} px`);
  }
  assert.equal(curveOf('x y = 0.001', PHONE).length, 2);
});

test('where smaller cells are tried and do not fit, the usual ones have the whole allowance', () => {
  const field = fieldOf('sin(16x) sin(16y) = 0.5', DESKTOP);
  const left = field.work.left;
  assert.equal(field.cellParts, 16);
  const stepsForFirstGrid = (field.columns + 3) * (field.rows + 3) * field.stepsPerPlace;
  assert.equal(left, 4_000_000 - stepsForFirstGrid);
});

test('the length of the shortest waves on the screen', () => {
  const screen = screenOf(PHONE);
  assert.ok(screen !== null);
  const lengthOf = (text: string): number | null => shortestWavePx(differenceOf(text), screen);
  const pxPerTurn = 2 * Math.PI * pxPerUnitAcross(PHONE);
  for (const [text, frequency] of [
    ['y^2 = sin(10x)', 10], ['x^2 = cos(10y)', 10], ['y^2 = sin(4x) cos(6x)', 10], ['sin(4x) + sin(6x) = y', 6], ['sin(4x) = sin(6y)', 6], ['y^2 = (sin(5x))^3', 15],
    ['y = tan(5x) + 0y^2', 10], ['y^2 = |sin(5x)|', 10], ['y^2 = e^(sin(5x))', 5],
  ] as const) {
    const lengthPx = lengthOf(text);
    assert.ok(lengthPx !== null && Math.abs(lengthPx - pxPerTurn / frequency) < 0.01, `${text}: ${lengthPx}, not ${pxPerTurn / frequency}`);
  }
  assert.equal(lengthOf('x^2 + y^2 = 25'), null);
  assert.equal(lengthOf('y^2 = x + sin 3'), null);
  assert.equal(lengthOf('y^2 = sin(1000x)'), null, 'too short for any screen');
  // Inside another wave, the waves are shortest where the inner one is steepest.
  const nestedPx = lengthOf('y^2 = sin(5sin(3x))');
  assert.ok(nestedPx !== null && nestedPx > 0.99 * (pxPerTurn / 15) && nestedPx < 1.1 * (pxPerTurn / 15), `${nestedPx}`);
});

test('whether a function may be 0 near the places looked at', () => {
  assert.equal(valueIfNeverZero([5, 6, 7]), 5);
  assert.equal(valueIfNeverZero([-7, -5, -6]), -5);
  assert.equal(valueIfNeverZero([1, 5]), null, 'the values change by more than is left before 0');
  assert.equal(valueIfNeverZero([-1, 2]), null);
  assert.equal(valueIfNeverZero([5, NaN, 6]), null, 'there may be a break');
});
