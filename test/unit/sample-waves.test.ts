// Implicit curves and regions made of many small loops: every loop must be drawn, however the window falls on them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldOver } from '../../src/core/sample-field.ts';
import { screenOf } from '../../src/core/sample-trace.ts';
import { shortestWavePx, valueIfNeverZero } from '../../src/core/sample-waves.ts';
import { sampleImplicit, sampleRegion } from '../../src/core/sample.ts';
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

test('regions of fine waves: the fill has every loop and stops at the outline', () => {
  /** The integral of the square root of sin x from 0 to pi. */
  const HALF_AREA_OF_A_LOOP = 2.3962804694711844;
  for (const frequency of [8, 10, 13]) {
    for (const shiftPx of SHIFTS_PX) {
      const view = movedBy(PHONE, shiftPx);
      const region = statementOf(`y^2 < sin(${frequency}x)`);
      assert.ok(region.kind === 'region');
      const { inside, boundary } = sampleRegion(region.left, region.relation, region.right, {}, view);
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
      const corners = filled.flat();
      const outline = boundary.flatMap(({ points }) => points.map((point) => inPixels(point, view)));
      const loose = outline.filter((point) => point.x > 1 && point.x < view.widthPx - 1 && !corners.some((corner) => isNear(corner, point)));
      assert.deepEqual(loose, [], `${message}: points of the outline that are not on the fill`);
      const outside = sampleRegion(region.left, 'greater', region.right, {}, view).inside.reduce((sum, polygon) => sum + areaOf(polygon), 0);
      const both = outside + inside.reduce((sum, polygon) => sum + areaOf(polygon), 0);
      const whole = (view.right - view.left) * (view.top - view.bottom);
      assert.ok(Math.abs(both - whole) < 0.001 * whole, `${message}: the two sides make ${both}, not ${whole}`);
    }
  }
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
