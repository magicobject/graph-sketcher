import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findZeros } from '../../src/core/analyse.ts';
import { restrictTo } from '../../src/core/references.ts';
import { cutIntoCells } from '../../src/core/sample-cells.ts';
import { fieldOver } from '../../src/core/sample-field.ts';
import { isCrowded } from '../../src/core/sample-sides.ts';
import { screenOf, traceStretches, type Stretch } from '../../src/core/sample-trace.ts';
import { defaultRange, sampleCartesian, sampleImplicit, sampleParametric, samplePolar, sampleRegion, sampleSideways } from '../../src/core/sample.ts';
import type { CurvePiece, Interval, Point, Viewport } from '../../src/core/types.ts';
import { between, bodyOf, functionOf, statementOf } from '../support/helpers.ts';

const VIEW: Viewport = { left: -10, right: 10, bottom: -10, top: 10, widthPx: 800, heightPx: 800 };
const PIXEL = 20 / 800;
const draw = (text: string, view: Viewport = VIEW, domain: Interval | null = null) => sampleCartesian(restrictTo(bodyOf(text), domain), {}, view);
const points = (pieces: readonly CurvePiece[]): readonly Point[] => pieces.flatMap((piece) => piece.points);
const segments = (pieces: readonly CurvePiece[]) =>
  pieces.flatMap((piece) => piece.points.slice(1).map((end, index) => ({ start: piece.points[index] ?? end, end })));
const isJoinedAcross = (pieces: readonly CurvePiece[], x: number) => segments(pieces).some(({ start, end }) => start.x < x && end.x > x);

/** Every coordinate finite, and never more than one screen beyond the window. */
function assertSafe(pieces: readonly CurvePiece[], view: Viewport, message: string): void {
  const width = view.right - view.left;
  const height = view.top - view.bottom;
  const slack = 1e-9 * Math.max(width, height, Math.abs(view.left), Math.abs(view.top));
  for (const piece of pieces) assert.ok(piece.points.length >= 2, `${message}: a piece of one point draws nothing`);
  for (const { x, y } of points(pieces)) {
    assert.ok(Number.isFinite(x) && Number.isFinite(y), `${message}: not finite`);
    assert.ok(x >= view.left - width - slack && x <= view.right + width + slack, `${message}: x = ${x}`);
    assert.ok(y >= view.bottom - height - slack && y <= view.top + height + slack, `${message}: y = ${y}`);
  }
  assert.ok(points(pieces).length <= 20_000, `${message}: ${points(pieces).length} points`);
}

/** How far, in pixels, the true height at a point of the curve is from the nearest drawn segment. */
function distanceFromDrawing(pieces: readonly CurvePiece[], x: number, y: number): number {
  let nearest = Infinity;
  for (const { start, end } of segments(pieces)) {
    if (Math.min(start.x, end.x) - 2 * PIXEL > x || Math.max(start.x, end.x) + 2 * PIXEL < x) continue;
    const [dx, dy] = [(end.x - start.x) / PIXEL, (end.y - start.y) / PIXEL];
    const [px, py] = [(x - start.x) / PIXEL, (y - start.y) / PIXEL];
    const along = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
    nearest = Math.min(nearest, Math.hypot(px - along * dx, py - along * dy));
  }
  return nearest;
}

const HARD = ['tan x', '1/x', 'ln x', 'x^x', 'sin(1/x)', 'e^(e^x)', '1/(x^2)', 'sin(1000x)', 'tan(100x)', '1/sin(e^x)', 'x^0.01', 'coth x', '10^10 x', 'sqrt(-1 - x^2)', '7'];

test('every drawing is finite, clipped and within the point limit', () => {
  for (const text of HARD) assertSafe(draw(text), VIEW, text);
});

test('empty, reversed and broken windows draw nothing and do not throw', () => {
  const windows: readonly Viewport[] = [
    { ...VIEW, right: -10 }, { ...VIEW, left: 10, right: -10 }, { ...VIEW, top: -10 }, { ...VIEW, widthPx: 0 },
    { ...VIEW, heightPx: -1 }, { ...VIEW, left: NaN }, { ...VIEW, right: Infinity },
  ];
  const circle = statementOf('x^2 + y^2 = 25');
  assert.ok(circle.kind === 'implicit');
  for (const view of windows) {
    assert.deepEqual(draw('x', view), []);
    assert.deepEqual(sampleImplicit(circle.left, circle.right, {}, view), []);
    assert.deepEqual(sampleRegion(circle.left, 'less', circle.right, {}, view), { inside: [], boundary: [] });
  }
  assert.deepEqual(samplePolar(bodyOf('r = 1'), {}, between(1, 1), VIEW), []);
  assert.deepEqual(samplePolar(bodyOf('r = 1'), {}, between(0, Infinity), VIEW), []);
});

test('tiny and huge windows are drawn safely', () => {
  const windows: readonly Viewport[] = [
    { left: -5e-7, right: 5e-7, bottom: -5e-7, top: 5e-7, widthPx: 800, heightPx: 800 },
    { left: -5e6, right: 5e6, bottom: -5e6, top: 5e6, widthPx: 800, heightPx: 800 },
    { left: 1000, right: 1000.000002, bottom: 999999, top: 1000001, widthPx: 400, heightPx: 700 },
  ];
  for (const view of windows) for (const text of ['x^2', '1/x', 'sin x', 'ln x', 'tan x']) assertSafe(draw(text, view), view, text);
});

test('a window a long way out still draws the curve', () => {
  const view = { left: -1, right: 1, bottom: 9999, top: 10001, widthPx: 400, heightPx: 400 };
  assert.ok(points(draw('x + 10000', view)).length > 100);
});

test('no line joins the two sides of a jump or a pole', () => {
  for (const text of ['|x|/x', 'atan(1/x)', '1/x^2', 'coth x', 'e^(1/x)', 'ln|x|']) assert.ok(!isJoinedAcross(draw(text), 0), text);
  assert.ok(!isJoinedAcross(draw('1/(x - 1/3)'), 1 / 3), 'a pole that is not a round number');
});

test('a curve with a hole or a corner reaches it, and a corner stays one piece', () => {
  const corner = draw('|x - 1/3|');
  assert.equal(corner.length, 1);
  assert.ok(points(corner).some(({ x, y }) => x === 1 / 3 && y === 0));
  const hole = draw('(x^2 - 1)/(x - 1)');
  assert.ok(distanceFromDrawing(hole, 1, 2) < 0.1);
});

test('a curve ends exactly at the edge of where it has values', () => {
  const ends = points(draw('\u221a(4 - x^2)'));
  assert.ok(Math.abs((ends[0]?.x ?? 0) + 2) < 1e-9 && Math.abs(ends[0]?.y ?? 1) < 1e-4);
  assert.ok(Math.abs((ends.at(-1)?.x ?? 0) - 2) < 1e-9 && Math.abs(ends.at(-1)?.y ?? 1) < 1e-4);
  const open = points(draw('x^2', VIEW, { from: 1, to: 2, includesFrom: false, includesTo: false })).map(({ x }) => x);
  assert.ok(Math.min(...open) > 1 && Math.min(...open) < 1 + 0.01 * PIXEL && Math.max(...open) < 2 && Math.max(...open) > 2 - 0.01 * PIXEL);
  const slowly = points(draw('x^0.01'))[0];
  assert.ok(slowly !== undefined && slowly.x === 0 && slowly.y === 0, 'x^0.01 starts at a root, however steeply');
});

test('a narrow spike is drawn to its full height', () => {
  for (const [text, x] of [['5e^(-100000(x - 0.3137)^2)', 0.3137], ['1/(10000(x - 2.01717)^2 + 0.125)', 2.01717]] as const) {
    const height = functionOf(text)(x);
    assert.ok(distanceFromDrawing(draw(text), x, height) < 0.5, `${text} has height ${height}`);
  }
});

test('a fast wave is followed, not aliased to a flat line', () => {
  // 5 sin(k x) with k chosen to repeat exactly every 128th of the window.
  for (const text of ['5sin(40.21238596594935x)', '5sin(100x)', '5cos(80.4247719318987x)']) {
    const pieces = draw(text);
    const f = functionOf(text);
    for (let x = -9.99; x < 10; x += 0.0137) assert.ok(distanceFromDrawing(pieces, x, f(x)) < 1, `${text} at ${x}`);
  }
});

test('a wave too fast for the points still fills its band, unbroken', () => {
  const pieces = draw('5sin(1000x)');
  assert.equal(pieces.length, 1);
  const ys = points(pieces).map(({ y }) => y);
  assert.ok(Math.max(...ys) > 4.9 && Math.min(...ys) < -4.9);
});

test('tan seen from very far out is never joined across a break', () => {
  const view = { left: -5000, right: 5000, bottom: -10, top: 10, widthPx: 800, heightPx: 800 };
  const pieces = draw('tan x', view);
  assertSafe(pieces, view, 'tan x from far out');
  for (const { start, end } of segments(pieces)) {
    // Lines wholly above or below the window are not seen.
    if (Math.min(start.y, end.y) > view.top || Math.max(start.y, end.y) < view.bottom) continue;
    const poleBefore = Math.floor(start.x / Math.PI - 0.5);
    assert.equal(Math.floor(end.x / Math.PI - 0.5), poleBefore, `joined across a pole from ${start.x} to ${end.x}`);
  }
});

test('sliders are used', () => {
  const ys = points(sampleCartesian(bodyOf('a x^2 + c'), { a: 0, c: 3 }, VIEW)).map(({ y }) => y);
  assert.ok(ys.every((y) => y === 3));
});

test('sideways curves have the same care with x and y swapped', () => {
  const inverse = statementOf('x = 1/y');
  const rootOfY = statementOf('x = \u221ay');
  assert.ok(inverse.kind === 'sideways' && rootOfY.kind === 'sideways');
  const pieces = sampleSideways(inverse.body, {}, null, VIEW);
  assert.ok(segments(pieces).every(({ start, end }) => Math.sign(start.y) === Math.sign(end.y)));
  const start = points(sampleSideways(rootOfY.body, {}, null, VIEW))[0];
  assert.ok(start !== undefined && start.x === 0 && start.y === 0);
  const limited = points(sampleSideways(rootOfY.body, {}, between(1, 4), VIEW)).map(({ y }) => y);
  assert.equal(Math.min(...limited), 1);
  assert.equal(Math.max(...limited), 4);
});

const FULL_TURN = between(0, 2 * Math.PI);

test('polar pieces change at r = 0 exactly', () => {
  const pieces = samplePolar(bodyOf('r = 1 + 2cos \u03b8'), {}, FULL_TURN, VIEW);
  assert.deepEqual(pieces.map((piece) => piece.part), ['normal', 'negative-r', 'normal']);
  for (const [before, after] of [[pieces[0], pieces[1]], [pieces[1], pieces[2]]]) {
    assert.deepEqual(before?.points.at(-1), { x: 0, y: 0 });
    assert.deepEqual(after?.points[0], { x: 0, y: 0 });
  }
  const rose = samplePolar(bodyOf('r = 5cos(2\u03b8)'), {}, FULL_TURN, VIEW);
  assert.deepEqual(rose.map((piece) => piece.part), ['normal', 'negative-r', 'normal', 'negative-r', 'normal']);
});

test('polar and parametric curves with poles are not joined across them', () => {
  const parabola = samplePolar(bodyOf('r = 1/(1 - cos \u03b8)'), {}, FULL_TURN, VIEW);
  assertSafe(parabola, VIEW, 'a parabola in polars');
  const pair = statementOf('(t, 1/t)');
  assert.ok(pair.kind === 'parametric');
  const hyperbola = sampleParametric(pair.x, pair.y, {}, between(-10, 10), VIEW);
  assertSafe(hyperbola, VIEW, 'a hyperbola in t');
  assert.ok(!isJoinedAcross(hyperbola, 0));
});

test('a fast parametric figure is followed', () => {
  const pair = statementOf('(8cos t, 8sin(64t))');
  assert.ok(pair.kind === 'parametric');
  const pieces = sampleParametric(pair.x, pair.y, {}, FULL_TURN, VIEW);
  for (let t = 0.001; t < 6.28; t += 0.00731) assert.ok(distanceFromDrawing(pieces, 8 * Math.cos(t), 8 * Math.sin(64 * t)) < 1, `t = ${t}`);
});

test('how far an angle runs', () => {
  const end = (text: string) => defaultRange('polar', [bodyOf(text)], 'radians').to / Math.PI;
  assert.equal(end('r = 3'), 2);
  assert.equal(end('r = cos(\u03b8/3)'), 6);
  assert.equal(end('r = cos(\u03b8/6)'), 12);
  assert.equal(end('r = cos(\u03b8/40)'), 12);
  assert.equal(end('r = cos(3\u03b8)'), 2);
  assert.equal(end('r = 1 + sin \u03b8 + \u03b8'), 4);
  assert.deepEqual(defaultRange('parametric', [bodyOf('r = 1')], 'radians'), between(-10, 10));
});

const implicitOf = (text: string, view: Viewport = VIEW) => {
  const statement = statementOf(text);
  assert.ok(statement.kind === 'implicit', text);
  return sampleImplicit(statement.left, statement.right, {}, view);
};

test('implicit: saddle cells join the right corners', () => {
  // Two branches a fraction of a cell apart at the centre of a cell.
  for (const nudge of [0.001, -0.001]) {
    const view = { left: -10.1, right: 9.9, bottom: -10.1, top: 9.9, widthPx: 800, heightPx: 800 };
    const pieces = implicitOf(`x y = ${nudge}`, view);
    for (const piece of pieces) {
      const signs = new Set(piece.points.map(({ x }) => Math.sign(x)));
      assert.equal(signs.size, 1, `x y = ${nudge}: one branch crosses x = 0`);
      for (const { x, y } of piece.points) assert.equal(Math.sign(y), Math.sign(x) * Math.sign(nudge));
    }
    assert.equal(pieces.length, 2);
  }
});

test('implicit: a jump through infinity is not a curve', () => {
  assert.deepEqual(implicitOf('y/x = y/x + 1'), []);
  for (const { x } of points(implicitOf('1/(x - 0.012) = y - y'))) assert.fail(`drew a line at x = ${x}`);
  const pieces = implicitOf('y - 1/x = 0');
  assert.ok(segments(pieces).every(({ start, end }) => Math.sign(start.x) === Math.sign(end.x)));
  assert.deepEqual(implicitOf('tan x + y = y').filter((piece) => piece.points.some(({ x }) => Math.abs(x - Math.PI / 2) < 0.1)), []);
});

test('implicit: lines through grid points stay in one piece, and a tight curve is refined', () => {
  assert.equal(implicitOf('y = x + 0y').length, 1);
  const small = implicitOf('x^2 + y^2 = 0.04');
  for (const { start, end } of segments(small)) {
    const radius = Math.hypot((start.x + end.x) / 2, (start.y + end.y) / 2);
    assert.ok(Math.abs(radius - 0.2) <= 0.5 * PIXEL, `${(radius - 0.2) / PIXEL} px out`);
  }
  assert.equal(small.length, 1);
});

const areaOf = (polygons: readonly (readonly Point[])[]) =>
  polygons.reduce((sum, polygon) => sum + Math.abs(polygon.reduce((twice, point, index) => {
    const next = polygon[(index + 1) % polygon.length] ?? point;
    return twice + point.x * next.y - next.x * point.y;
  }, 0)) / 2, 0);

const regionOf = (text: string, view: Viewport = VIEW) => {
  const statement = statementOf(text);
  assert.ok(statement.kind === 'region', text);
  return sampleRegion(statement.left, statement.relation, statement.right, {}, view);
};

test('regions: the true part of cut cells', () => {
  for (const [text, area] of [
    ['x^2 + y^2 < 25', 25 * Math.PI], ['x^2 + y^2 >= 25', 400 - 25 * Math.PI], ['y <= x', 200], ['x y > 0.001', 200],
    ['y < ln x', 0], ['y > \u221ax', 0],
  ] as const) {
    const { inside } = regionOf(text);
    assert.ok(inside.flat().every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)), text);
    if (area > 0) assert.ok(Math.abs(areaOf(inside) - area) < 0.5, `${text}: ${areaOf(inside)}, not ${area}`);
  }
  // Below ln x, only to the right of 0. Above \u221ax likewise.
  for (const text of ['y < ln x', 'y > \u221ax']) assert.ok(regionOf(text).inside.flat().every(({ x }) => x >= -1e-6), text);
});

test('regions: nothing true, and everything true', () => {
  assert.deepEqual(regionOf('y > 100').inside, []);
  assert.ok(Math.abs(areaOf(regionOf('y < 100').inside) - 400) < 1e-6);
  assert.ok(regionOf('y < 100').inside.length <= 100, 'whole cells are joined');
});

test('regions: across an asymptote the fill is on the true side', () => {
  const { inside, boundary } = regionOf('y < 1/x');
  for (const polygon of inside) {
    const x = polygon.reduce((sum, point) => sum + point.x, 0) / polygon.length;
    const y = polygon.reduce((sum, point) => sum + point.y, 0) / polygon.length;
    if (Math.abs(x) > 0.5 && Math.abs(y) < 9) assert.ok(y < 1 / x + 0.3, `(${x}, ${y}) is filled`);
  }
  assert.ok(boundary.length > 0 && segments(boundary).every(({ start, end }) => Math.sign(start.x) === Math.sign(end.x)));
});

test('a loop with negative r is marked even where r touches 0 halfway round', () => {
  for (const text of ['r = -(1 + cos \u03b8)', 'r = -(sin \u03b8)^2']) {
    const pieces = samplePolar(bodyOf(text), {}, FULL_TURN, VIEW);
    assert.ok(pieces.length > 0 && pieces.every((piece) => piece.part === 'negative-r'), text);
  }
});

test('with more breaks than there are points for, what is left out is at the sides, not one side', () => {
  // The first runs out of points while starting, the second while splitting.
  for (const text of ['tan(300x)', 'tan(1000x)']) {
    const xs = points(draw(text)).map(({ x }) => x);
    assert.ok(Math.min(...xs) < -0.5 && Math.max(...xs) > 0.5, `${text} drawn from ${Math.min(...xs)} to ${Math.max(...xs)}`);
    assert.ok(Math.abs(Math.min(...xs) + Math.max(...xs)) < 2, `${text} is centred on the window`);
  }
});

test('the tracer alone, with no spike tops to start from, is not fooled by a wave in step with its starting points', () => {
  const screen = screenOf(VIEW);
  assert.ok(screen !== null);
  // Four whole waves between one evenly spaced starting point and the next: every test point would be at height 0.
  const waveNumber = (4 * 2 * Math.PI * 127) / 20;
  const stretch: Stretch = { from: -10, to: 10, fromKind: null, toKind: null, startCount: 128, seeds: [], narrowestStep: 0, isNegativeR: () => false };
  const traced = traceStretches((x) => ({ x, y: 5 * Math.sin(waveNumber * (x + 10)) }), screen, [stretch], true);
  assert.ok(Math.max(...traced.flatMap((piece) => piece.points.map(({ y }) => y))) > 4.5);
});

test('implicit: a finite jump across zero is not a curve either', () => {
  assert.deepEqual(implicitOf('|x - 0.012|/(x - 0.012) + y = y'), []);
});

test('implicit: past the point limit the whole window is still drawn, only less finely', () => {
  const ys = points(implicitOf('sin(12x) = cos(12y)')).map(({ y }) => y);
  assert.ok(Math.min(...ys) < -9.5 && Math.max(...ys) > 9.5, `drawn from y = ${Math.min(...ys)} to ${Math.max(...ys)}`);
});

test('points are not spent on detail finer than the screen', () => {
  const count = points(draw('sin(1/x)')).length;
  assert.ok(count < 3_000, `${count} points`);
});

/** Windows that put a crossing at 0 on a corner of the grid, then at different places inside a cell. */
const MOVED_VIEWS = [[0, 0], [0.13, 0.07], [0.05, -0.11], [-0.083, 0.021], [0.1, 0.1]].map(([across = 0, up = 0]): Viewport =>
  ({ ...VIEW, left: VIEW.left + across, right: VIEW.right + across, bottom: VIEW.bottom + up, top: VIEW.top + up }));

test('implicit: lines that cross on and off the grid lines all run through the crossing', () => {
  for (const view of MOVED_VIEWS) {
    const corner = implicitOf('(x - 1)(y + 2) = 0', view);
    const star = implicitOf('x y (x - y) = 0', view);
    for (let t = -3; t <= 3; t += 0.01) {
      for (const [x, y] of [[1, -2 + t], [1 + t, -2]] as const) assert.ok(distanceFromDrawing(corner, x, y) <= 1, `(x - 1)(y + 2) = 0 at (${x}, ${y})`);
      for (const [x, y] of [[t, 0], [0, t], [t, t]] as const) assert.ok(distanceFromDrawing(star, x, y) <= 1, `x y (x - y) = 0 at (${x}, ${y}), window from ${view.left}`);
    }
  }
});

test('implicit: a crossing away from the origin, between curved branches', () => {
  // A folium moved off the grid: its crossing is at (0.3137, -1.2071).
  const pieces = implicitOf('(x - 0.3137)^3 + (y + 1.2071)^3 = 6(x - 0.3137)(y + 1.2071)');
  for (let t = -0.3; t <= 0.3; t += 0.001) {
    const [near, far] = [(6 * t) / (1 + t ** 3), (6 * t * t) / (1 + t ** 3)];
    for (const [x, y] of [[near, far], [far, near]] as const) assert.ok(distanceFromDrawing(pieces, x + 0.3137, y - 1.2071) <= 1, `t = ${t}`);
  }
});

/** How many ends of pieces are inside the window and on no other piece: places where a line stops short. */
function looseEnds(pieces: readonly CurvePiece[], view: Viewport): number {
  const named = pieces.flatMap((piece) => piece.points.map(({ x, y }) => `${x},${y}`));
  const ends = pieces.flatMap((piece) => [piece.points[0], piece.points.at(-1)]);
  return ends.filter((end) => end !== undefined && end.x > view.left + 0.1 && end.x < view.right - 0.1 && end.y > view.bottom + 0.1 && end.y < view.top - 0.1 &&
    named.filter((name) => name === `${end.x},${end.y}`).length === 1).length;
}

test('implicit: cells of different sizes join up', () => {
  for (const view of MOVED_VIEWS) {
    for (const text of ['x^3 + y^3 = 6x y', 'x^2 = y^2', 'sin x = cos y']) assert.equal(looseEnds(implicitOf(text, view), view), 0, `${text}, window from ${view.left}`);
  }
});

test('implicit: a curve that does not cross itself gains no points', () => {
  for (const [text, most] of [['x^2 + y^2 = 25', 200], ['x^2 - y^2 = 4', 380], ['x y = 3', 200], ['x^2 + y^2 = 0.04', 40]] as const) {
    const count = points(implicitOf(text)).length;
    assert.ok(count <= most, `${text}: ${count} points`);
  }
});

test('implicit: where very many branches nearly meet, they still join the right corners', () => {
  // Over a thousand such places, more than there is work for in the smallest cells.
  const drawn = segments(implicitOf('sin(6x) sin(6y) = 0.08'));
  const offCurve = drawn.filter(({ start, end }) => {
    const [x, y] = [(start.x + end.x) / 2, (start.y + end.y) / 2];
    const value = Math.sin(6 * x) * Math.sin(6 * y) - 0.08;
    const gradient = 6 * Math.hypot(Math.cos(6 * x) * Math.sin(6 * y), Math.sin(6 * x) * Math.cos(6 * y));
    return Math.abs(value) / (gradient + 1e-9) > 2 * PIXEL;
  });
  // A few long chords far from the middle are a little out. Joined the wrong way round, one in ten is.
  assert.ok(offCurve.length < drawn.length / 100, `${offCurve.length} of ${drawn.length} segments are not on the curve`);
});

test('implicit: lines crossing at a narrow angle are unbroken through the crossing', () => {
  // About 8 degrees apart. In the last window no grid corner near the crossing is between the two lines.
  for (const view of [...MOVED_VIEWS, { ...VIEW, left: -9.9932, right: 10.0068, bottom: -10.006, top: 9.994 }]) {
    const pieces = implicitOf('(y - 3x)(y - 2x) = 0', view);
    for (let x = -0.3; x <= 0.3; x += 0.002) {
      for (const slope of [2, 3]) {
        const gap = distanceFromDrawing(pieces, x, slope * x);
        assert.ok(gap <= 1.5, `y = ${slope}x at x = ${x}: ${gap} px, window from ${view.left}`);
      }
    }
  }
});

test('polar: a sign change that is flat, as at the start of r = theta cubed, still starts a new piece', () => {
  const pieces = samplePolar(bodyOf('r = \u03b8^3'), {}, between(-2, 2), VIEW);
  assert.deepEqual(pieces.map((piece) => piece.part), ['negative-r', 'normal']);
  assert.deepEqual(pieces[0]?.points.at(-1), { x: 0, y: 0 });
  assert.deepEqual(pieces[1]?.points[0], { x: 0, y: 0 });
});

test('polar: a curve that starts at the pole, on the edge of where it has values, starts exactly there', () => {
  const pieces = samplePolar(bodyOf('r = \u221A(\u03b8 - 1)'), {}, between(0, 3), VIEW);
  assert.deepEqual(pieces.map((piece) => piece.part), ['normal']);
  assert.deepEqual(pieces[0]?.points[0], { x: 0, y: 0 });
});

const parametricOf = (text: string, range: Interval) => {
  const pair = statementOf(text);
  assert.ok(pair.kind === 'parametric', text);
  return sampleParametric(pair.x, pair.y, {}, range, VIEW);
};

test('parametric: a break of x alone also breaks the curve', () => {
  for (const [text, range] of [['(1/t, t^2)', between(-5, 5)], ['(tan(3t), t)', between(-9, 9)]] as const) {
    const pieces = parametricOf(text, range);
    assertSafe(pieces, VIEW, text);
    assert.ok(pieces.length > 1, text);
    const across = segments(pieces).filter(({ start, end }) => Math.abs(end.x - start.x) > 10 && start.x * end.x < 0);
    assert.deepEqual(across, [], `${text}: a line from one side of the window to the other`);
  }
});

test('a jump where the curve still has a value on both sides is a break', () => {
  const pieces = draw('(sin x)/|sin x|');
  assert.equal(pieces.length, 8, 'one level piece between each multiple of pi and the next');
  assert.deepEqual(segments(pieces).filter(({ start, end }) => start.y !== end.y), []);
});

test('a curve that falls for ever beside an asymptote is followed to the edge of the window', () => {
  // At the bottom of the window ln x is 0.00005 from its asymptote.
  assert.ok(Math.min(...points(draw('ln x')).map(({ y }) => y)) <= VIEW.bottom);
  assert.ok(Math.max(...points(draw('-ln|x - 1/3|')).map(({ y }) => y)) >= VIEW.top);
});

test('polar: with too many changes of sign to find them all, each part is still marked by its own sign', () => {
  const pieces = samplePolar(bodyOf('r = 3sin(1/\u03b8)'), {}, between(0, 1), VIEW);
  for (let angle = 0.05; angle < 1; angle += 0.0037) {
    const radius = 3 * Math.sin(1 / angle);
    if (Math.abs(radius) < 0.3) continue;
    const ofSign = pieces.filter(({ part }) => part === (radius < 0 ? 'negative-r' : 'normal'));
    const gap = distanceFromDrawing(ofSign, radius * Math.cos(angle), radius * Math.sin(angle));
    assert.ok(gap < 2, `angle ${angle}, r = ${radius}: ${gap} px from any part with that sign`);
  }
});

test('parametric: the furthest points across are reached as well as the highest', () => {
  const pieces = parametricOf('(3sin(64t), 3cos t)', FULL_TURN);
  for (let turn = 0; turn < 128; turn += 1) {
    const t = ((turn + 0.5) * Math.PI) / 64;
    const gap = distanceFromDrawing(pieces, 3 * Math.sin(64 * t), 3 * Math.cos(t));
    assert.ok(gap < 0.5, `${gap} px short at t = ${t}`);
  }
});

test('polar: very many breaks and changes of sign stay within the point limit', () => {
  for (const text of ['r = tan \u03b8', 'r = 3sin(50\u03b8)']) {
    for (const furthest of [1_000, 5_000, 10_000]) assertSafe(samplePolar(bodyOf(text), {}, between(0, furthest), VIEW), VIEW, `${text} up to ${furthest}`);
  }
});

test('findZeros says when breaks it does not know of may hide a zero', () => {
  // The search between the breaks that were found is complete. The breaks are not.
  assert.equal(findZeros(bodyOf('\u221a(sin(1/x))'), {}, between(0, 1)).isComplete, false);
  assert.equal(findZeros(bodyOf('\u221a(sin x)'), {}, between(0, 1)).isComplete, true);
});

test('regions: where both sides are equal belongs to >= and <= only', () => {
  for (const [text, area] of [
    ['|x|/x >= 1', 200], ['|x|/x > 1', 0], ['|x|/x <= 1', 400], ['|x|/x < 1', 200], ['|x| <= x', 200], ['|x| < x', 0], ['|x| > x', 200],
  ] as const) {
    const { inside } = regionOf(text);
    assert.ok(Math.abs(areaOf(inside) - area) < 0.5, `${text}: ${areaOf(inside)}, not ${area}`);
  }
});

/** The same window a little to one side, so that no corner of a cell is on an axis. */
const OFF_GRID: Viewport = { left: -10.0371, right: 9.9629, bottom: -9.9517, top: 10.0483, widthPx: 800, heightPx: 800 };

test('regions: edges that are breaks keep their corners, on and off the grid', () => {
  for (const view of [VIEW, OFF_GRID]) {
    const { left, right, bottom, top } = view;
    for (const [text, area] of [
      ['1/(x y) > 0', right * top + left * bottom],
      ['1/x > 1/y', right * (top - right / 2 - bottom) + left * bottom - bottom ** 2 / 2],
      ['\u221ax + \u221ay >= 0', right * top], ['y > x/|x|', right * (top - 1) - left * (top + 1)],
    ] as const) {
      const { inside } = regionOf(text, view);
      // Five square pixels at most. A corner cut off a cell is 32.
      assert.ok(Math.abs(areaOf(inside) - area) < 5 * PIXEL ** 2, `${text}: ${areaOf(inside)}, not ${area}`);
    }
  }
});

test('regions: the fill stops exactly where its edge is drawn', () => {
  for (const text of ['x^2 + y^2 < 25', 'y < 1/x', 'y < tan x', 'x y > 1', 'y^2 < x^2(x + 4)', 'x^2 + y^2 < 0.17']) {
    const { inside, boundary } = regionOf(text);
    const corners = new Set(inside.flat().map(({ x, y }) => `${x},${y}`));
    const isInside = ({ x, y }: Point): boolean => Math.abs(x) < 9.9 && Math.abs(y) < 9.9;
    const missing = points(boundary).filter((point) => isInside(point) && !corners.has(`${point.x},${point.y}`));
    assert.deepEqual(missing, [], `${text}: points of the edge that are not on the fill`);
  }
});

test('implicit: loops much smaller than a cell are found', () => {
  for (const [across, up] of [[0, 0], [3.013, -2.007], [-7.49, 6.66]] as const) {
    const radius = 1.5 * PIXEL;
    const pieces = implicitOf(`(x - ${across})^2 + (y - ${up})^2 = ${radius ** 2}`.replaceAll('- -', '+ '));
    assert.equal(pieces.length, 1, `a loop at (${across}, ${up})`);
    for (const { x, y } of points(pieces)) assert.ok(Math.abs(Math.hypot(x - across, y - up) - radius) < 0.5 * PIXEL);
  }
});

test('implicit: two lines closer than a pixel are both drawn, and circles that touch have no gap', () => {
  const steep = implicitOf('(y - x)(y - 1.05x) = 0', OFF_GRID);
  for (let x = -9; x <= 9; x += 0.013) {
    for (const slope of [1, 1.05]) if (Math.abs(slope * x) < 9.9) assert.ok(distanceFromDrawing(steep, x, slope * x) <= 1, `y = ${slope}x at ${x}`);
  }
  for (const view of [VIEW, OFF_GRID]) {
    const circles = implicitOf('(x^2 + y^2 - 4)((x - 4)^2 + y^2 - 4) = 0', view);
    for (let angle = 0; angle < 6.28; angle += 0.003) {
      const [x, y] = [2 * Math.cos(angle), 2 * Math.sin(angle)];
      assert.ok(distanceFromDrawing(circles, x, y) <= 1 && distanceFromDrawing(circles, x + 4, y) <= 1, `at angle ${angle}`);
    }
  }
});

test('implicit: curves beside breaks are drawn up to them and not across', () => {
  // Odd and even poles, the edge of a domain, and roots inside roots.
  const heightAt: readonly (readonly [string, (x: number) => number])[] = [
    ['y (x - 2) = 1', (x) => 1 / (x - 2)], ['y - 1/(x - 2)^2 = 0', (x) => 1 / (x - 2) ** 2], ['y - ln x = 0', Math.log],
    ['y - 1/((x - 1)(x - 1.1)) = 0', (x) => 1 / ((x - 1) * (x - 1.1))], ['y^2 = tan x', (x) => Math.sqrt(Math.tan(x))],
    ['\u221a(\u221ax - y) = 0.3', (x) => Math.sqrt(x) - 0.09],
  ];
  for (const view of [VIEW, OFF_GRID]) {
    for (const [text, height] of heightAt) {
      const pieces = implicitOf(text, view);
      for (let x = -9.9; x < 9.9; x += 0.00171) {
        const y = height(x);
        if (Math.abs(y) < 9.9) assert.ok(distanceFromDrawing(pieces, x, y) <= 1, `${text}: nothing drawn at (${x}, ${y})`);
      }
    }
  }
  const signsOfX = implicitOf('y - 1/x^2 = 0').map((piece) => new Set(piece.points.map(({ x }) => Math.sign(x))).size);
  assert.deepEqual(signsOfX, [1, 1]);
});

test('implicit: a curve with sharp points on lines where the equation may break is one unbroken loop', () => {
  // Beside each axis its value is the same on both sides, and its slope is not.
  for (const view of [...MOVED_VIEWS, OFF_GRID, { ...VIEW, left: -9.97, right: 10.03, bottom: -9.96, top: 10.04 }]) {
    const pieces = implicitOf('x^(2/3) + y^(2/3) = 4', view);
    assert.equal(pieces.length, 1, `window from ${view.left}`);
    assert.equal(looseEnds(pieces, view), 0);
  }
});

test('implicit: however fine the curve, the work and the points are limited', () => {
  const farOut: Viewport = { left: -1e7, right: 1e7, bottom: -5e6, top: 5e6, widthPx: 3_800, heightPx: 2_100 };
  for (const text of ['sin(x^2 + y^2) = cos(x y)', 'tan(x^2 + y^2) = tan(x y)', '1/sin x + 1/sin y = 1/sin(x y)']) {
    const statement = statementOf(text);
    const screen = screenOf(farOut);
    assert.ok(statement.kind === 'implicit' && screen !== null);
    const field = fieldOver(statement.left, statement.right, {}, screen);
    const allowance = field.work.left;
    field.difference.valueOf(1, 2);
    assert.ok(field.work.left < allowance, 'every value is counted');
    cutIntoCells(field, false);
    assert.ok(allowance > 0 && field.work.left > -allowance, `${text}: ${allowance - field.work.left} steps where ${allowance} were left`);
    assertSafe(implicitOf(text, farOut), farOut, text);
  }
});

test('whether a side may be crossed more often than its ends show', () => {
  // The values one side before, at the two ends, and one side after.
  assert.equal(isCrowded(4, 3, 2, 1), false, 'heading for 0 a good way off');
  assert.equal(isCrowded(5, 1, 1, 5), true, 'both ends fall steeply towards 0');
  assert.equal(isCrowded(1, 2, 2, 1), false, 'both ends rise away from 0');
  assert.equal(isCrowded(-5, -1, -1, -5), true, 'the same below 0');
  assert.equal(isCrowded(3, 1, -1, -3), false, 'a straight line crosses once');
  assert.equal(isCrowded(9, 1, -1, -9), true, 'it may have crossed, come back and crossed again');
});
