import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { restrictTo } from '../../src/core/references.ts';
import { defaultRange, sampleCartesian, sampleImplicit, sampleParametric, samplePolar, sampleRegion, sampleSideways } from '../../src/core/sample.ts';
import type { CurvePiece, Interval, Point, Viewport } from '../../src/core/types.ts';
import { packageTest } from '../support/package-test.ts';
import { between, bodyOf, functionOf, statementOf } from '../support/helpers.ts';

const VIEW: Viewport = { left: -10, right: 10, bottom: -10, top: 10, widthPx: 800, heightPx: 800 };
const UNITS_PER_PIXEL = 20 / 800;
const draw = (text: string, domain: Interval | null = null) => sampleCartesian(restrictTo(bodyOf(text), domain), {}, VIEW);
const FULL_TURN = between(0, 2 * Math.PI);
const allPoints = (pieces: readonly CurvePiece[]): readonly Point[] => pieces.flatMap((piece) => piece.points);
const segments = (pieces: readonly CurvePiece[]) => pieces.flatMap(({ points }) => points.slice(1).map((end, index) => ({ start: points[index] ?? end, end })));
const lengthOf = (pieces: readonly CurvePiece[]) => segments(pieces).reduce((sum, { start, end }) => sum + Math.hypot(end.x - start.x, end.y - start.y), 0);

for (const text of ['x^2 - 4x + 3', 'sin x', 'e^x', '10sin(5x)', 'x^3 - 3x', 'tanh x', '1/(x^2 + 0.01)']) {
  packageTest('WP6', `${text} is smooth to half a pixel`, () => {
    const f = functionOf(text);
    for (const { start, end } of segments(draw(text))) {
      if (Math.max(Math.abs(start.y), Math.abs(end.y)) > 10) continue;
      const middle = (start.x + end.x) / 2;
      const slope = (end.y - start.y) / (end.x - start.x || Number.MIN_VALUE);
      const distance = Math.abs(f(middle) - (start.y + end.y) / 2) / Math.hypot(1, slope);
      assert.ok(distance <= UNITS_PER_PIXEL / 2, `${text} near x = ${middle}: ${distance / UNITS_PER_PIXEL} px out`);
    }
  });
}

const ASYMPTOTES: readonly (readonly [string, readonly number[]])[] = [
  ['1/x', [0]], ['tan x', [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map((n) => n * Math.PI)], ['1/(x - 0.001)^2', [0.001]], ['coth x', [0]],
];
for (const [text, asymptotes] of ASYMPTOTES) {
  packageTest('WP6', `${text} is never joined across an asymptote`, () => {
    for (const { start, end } of segments(draw(text))) {
      for (const at of asymptotes) assert.ok(!(start.x < at && end.x > at), `joined across x = ${at}`);
    }
  });
}

packageTest('WP6', 'a branch runs right off the screen beside its asymptote', () => {
  const ys = allPoints(draw('1/x')).map((point) => point.y);
  assert.ok(Math.max(...ys) >= 10 && Math.min(...ys) <= -10);
});

packageTest('WP6', 'a curve starts exactly where its domain starts', () => {
  const start = allPoints(draw('√x'))[0];
  assert.ok(start !== undefined && Math.abs(start.x) < 1e-9 && Math.abs(start.y) < 1e-4);
  const limited = allPoints(draw('x^2', between(1, 2))).map((point) => point.x);
  assert.equal(Math.min(...limited), 1);
  assert.equal(Math.max(...limited), 2);
});

packageTest('WP6', 'polar: a cardioid closes, and a loop with r < 0 is marked', () => {
  const cardioid = samplePolar(bodyOf('r = 1 + cos θ'), {}, FULL_TURN, VIEW);
  assert.ok(Math.abs(lengthOf(cardioid) - 8) < 0.01, 'the length of r = 1 + cos θ is 8');
  assert.ok(cardioid.every((piece) => piece.part === 'normal'));
  const loop = samplePolar(bodyOf('r = 1 + 2cos θ'), {}, FULL_TURN, VIEW);
  assert.ok(loop.some((piece) => piece.part === 'negative-r') && loop.some((piece) => piece.part === 'normal'));
});

packageTest('WP6', 'a circle, three ways', () => {
  const equation = statementOf('x^2 + y^2 = 25');
  const pair = statementOf('(5cos t, 5sin t)');
  assert.ok(equation.kind === 'implicit' && pair.kind === 'parametric');
  const drawings = [
    sampleImplicit(equation.left, equation.right, {}, VIEW), sampleParametric(pair.x, pair.y, {}, FULL_TURN, VIEW), samplePolar(bodyOf('r = 5'), {}, FULL_TURN, VIEW),
  ];
  for (const pieces of drawings) {
    for (const { x, y } of allPoints(pieces)) assert.ok(Math.abs(Math.hypot(x, y) - 5) <= UNITS_PER_PIXEL / 2);
    assert.ok(Math.abs(lengthOf(pieces) - 10 * Math.PI) < 0.05);
  }
});

packageTest('WP6', 'the two branches of a hyperbola are not joined', () => {
  const hyperbola = statementOf('x^2 - y^2 = 4');
  assert.ok(hyperbola.kind === 'implicit');
  for (const { start, end } of segments(sampleImplicit(hyperbola.left, hyperbola.right, {}, VIEW))) assert.ok(Math.sign(start.x) === Math.sign(end.x));
});

packageTest('WP6', 'nothing non-finite is ever returned, and drawing is fast enough to drag', () => {
  const timings: number[] = [];
  for (const text of ['tan x', 'x^x', '1/x', 'ln x', 'sin(1/x)', 'e^(e^x)']) {
    const started = performance.now();
    const points = allPoints(draw(text));
    timings.push(performance.now() - started);
    assert.ok(points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)), text);
    assert.ok(points.length <= 20_000, text);
  }
  assert.ok(Math.max(...timings) < 100, `slowest took ${Math.max(...timings)} ms (the aim is 8, the limit allows for a busy CI machine)`);
});

packageTest('WP6', 'how far an angle runs by default', () => {
  const end = (kind: 'polar' | 'parametric', text: string, unit: 'degrees' | 'radians' = 'radians') => {
    const statement = statementOf(text);
    assert.ok(statement.kind === 'polar' || statement.kind === 'parametric');
    return defaultRange(kind, statement.kind === 'polar' ? [statement.body] : [statement.x, statement.y], unit).to;
  };
  assert.equal(end('polar', 'r = 1 + cos θ'), 2 * Math.PI);
  assert.equal(end('polar', 'r = cos(θ/2)'), 4 * Math.PI);
  assert.equal(end('polar', 'r = θ'), 4 * Math.PI);
  assert.equal(end('parametric', '(cos t, sin t)'), 2 * Math.PI);
  assert.equal(end('parametric', '(cos t, sin t)', 'degrees'), 360);
  assert.equal(end('parametric', '(t^2, 2t)'), 10);
});

packageTest('WP6', 'x in terms of y, and a region', () => {
  const sideways = statementOf('x = y^2');
  const region = statementOf('y > 2x + 1');
  assert.ok(sideways.kind === 'sideways' && region.kind === 'region');
  for (const { x, y } of allPoints(sampleSideways(sideways.body, {}, null, VIEW))) if (x < 10) assert.ok(Math.abs(x - y * y) < 1e-9);
  const { inside, boundary } = sampleRegion(region.left, region.relation, region.right, {}, VIEW);
  assert.ok(boundary.length > 0);
  const area = inside.reduce((sum, polygon) => sum + Math.abs(polygon.reduce((twice, point, index) => {
    const next = polygon[(index + 1) % polygon.length] ?? point;
    return twice + point.x * next.y - next.x * point.y;
  }, 0)) / 2, 0);
  assert.ok(Math.abs(area - 190) < 1, `the part of the window above y = 2x + 1 has area 190, not ${area}`);
});
