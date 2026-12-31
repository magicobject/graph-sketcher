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

/** How far a point is from the nearest of some lines, in window units. */
function distanceToNearest({ x, y }: Point, lines: readonly { readonly start: Point; readonly end: Point }[]): number {
  return Math.min(...lines.map(({ start, end }) => {
    const across = end.x - start.x;
    const up = end.y - start.y;
    const share = Math.min(1, Math.max(0, ((x - start.x) * across + (y - start.y) * up) / (across * across + up * up || 1)));
    return Math.hypot(start.x + share * across - x, start.y + share * up - y);
  }));
}

/** Curves that cross themselves, each with its true branches given another way: t runs from -1 to 1. */
const CROSSING: readonly (readonly [string, readonly ((t: number) => Point)[]])[] = [
  // Each branch of the folium passes the origin along one of the axes.
  ['x^3 + y^3 = 6xy', [(t) => ({ x: (6 * t) / (1 + t ** 3), y: (6 * t * t) / (1 + t ** 3) }), (t) => ({ x: (6 * t * t) / (1 + t ** 3), y: (6 * t) / (1 + t ** 3) })]],
  ['x^2 = y^2', [(t) => ({ x: 5 * t, y: 5 * t }), (t) => ({ x: 5 * t, y: -5 * t })]],
  ['xy = 0', [(t) => ({ x: 5 * t, y: 0 }), (t) => ({ x: 0, y: 5 * t })]],
  ['sin x = cos y', [(t) => ({ x: Math.PI / 2 + 2 * t, y: 2 * t }), (t) => ({ x: Math.PI / 2 + 2 * t, y: -2 * t })]],
  ['y^2 = x^2(x + 4)', [(t) => ({ x: 2 * t, y: 2 * t * Math.sqrt(2 * t + 4) }), (t) => ({ x: 2 * t, y: -2 * t * Math.sqrt(2 * t + 4) })]],
];
for (const [text, branches] of CROSSING) {
  packageTest('WP6', `${text} is unbroken where it crosses itself`, () => {
    const equation = statementOf(text);
    assert.ok(equation.kind === 'implicit');
    // The crossing falls on a corner of the grid in the first window, and at different places inside a cell in the others.
    for (const [across, up] of [[0, 0], [0.13, 0.07], [0.05, -0.11], [-0.083, 0.021]] as const) {
      const view = { ...VIEW, left: VIEW.left + across, right: VIEW.right + across, bottom: VIEW.bottom + up, top: VIEW.top + up };
      const lines = segments(sampleImplicit(equation.left, equation.right, {}, view));
      const truth = branches.map((branch) => Array.from({ length: 2001 }, (_, index) => branch(((index - 1000) / 1000) * 0.6)));
      for (const point of truth.flat()) {
        assert.ok(distanceToNearest(point, lines) <= UNITS_PER_PIXEL, `${text}: nothing drawn at (${point.x}, ${point.y}), window moved by ${across}, ${up}`);
      }
      const crossing = truth[0]?.[1000] ?? { x: NaN, y: NaN };
      const trueLines = truth.flatMap((points) => points.slice(1).map((end, index) => ({ start: points[index] ?? end, end })));
      for (const { start, end } of lines) {
        const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
        if (Math.hypot(middle.x - crossing.x, middle.y - crossing.y) > 0.5) continue;
        assert.ok(distanceToNearest(middle, trueLines) <= UNITS_PER_PIXEL, `${text}: a line where there is no curve, at (${middle.x}, ${middle.y})`);
      }
    }
  });
}

/** Equations a whole cell cannot follow somewhere, with all their branches in the window. Distances are in pixels. */
const spread = (from: number, to: number, count = 1500): readonly number[] => Array.from({ length: count }, (_, index) => from + ((to - from) * index) / (count - 1));
const square = (size: number, widthPx: number, heightPx = widthPx): Viewport => ({ left: -size, right: size, bottom: -size, top: size, widthPx, heightPx });
/** A window as tall as a phone's. */
const PHONE: Viewport = { left: -5, right: 5, bottom: -8.67, top: 8.67, widthPx: 390, heightPx: 676 };
const HARD: readonly { readonly text: string; readonly view: Viewport; readonly branches: readonly (readonly Point[])[]; readonly withinPx?: number }[] = [
  { text: 'y + 1/x = 0', view: VIEW, branches: [1, -1].map((side) => spread(Math.log(0.101), Math.log(9.9)).map((power) => ({ x: side * Math.exp(power), y: -side * Math.exp(-power) }))) },
  { text: 'y - ln x = 0', view: VIEW, branches: [spread(-9.9, 2.29).map((y) => ({ x: Math.exp(y), y }))] },
  { text: 'tan x = y^2', view: VIEW, branches: [-3, -2, -1, 0, 1, 2, 3].map((turn) => spread(-9.9, 9.9).map((y) => ({ x: Math.atan(y * y) + turn * Math.PI, y }))) },
  { text: '√x + √y = 2', view: PHONE, branches: [spread(0, 2).map((root) => ({ x: root ** 2, y: (2 - root) ** 2 }))] },
  { text: 'y/x = 2', view: VIEW, branches: [spread(-4.9, 4.9).map((x) => ({ x, y: 2 * x }))] },
  { text: 'x^2 y = 1', view: square(20, 390), branches: [1, -1].map((side) => spread(19.5 ** -0.5, 19.5).map((x) => ({ x: side * x, y: x ** -2 }))) },
  { text: 'x y^2 = 1', view: square(20, 390), branches: [1, -1].map((side) => spread(19.5 ** -0.5, 19.5).map((y) => ({ x: y ** -2, y: side * y }))) },
  // The two sides are less than half a pixel apart near the point.
  { text: 'y^2 = x^3', view: { left: -9.7, right: 10.3, bottom: -10.1, top: 9.9, widthPx: 800, heightPx: 800 }, branches: [spread(-2.14, 2.14).map((t) => ({ x: t ** 2, y: t ** 3 }))], withinPx: 2 },
  { text: 'x^2 - y^2 = 1', view: { left: -3, right: 9, bottom: -40, top: 55, widthPx: 900, heightPx: 500 }, branches: [spread(-2.88, 2.88).map((t) => ({ x: Math.cosh(t), y: Math.sinh(t) })), spread(-1.7, 1.7).map((t) => ({ x: -Math.cosh(t), y: Math.sinh(t) }))] },
];
for (const { text, view, branches, withinPx = 1 } of HARD) {
  packageTest('WP6', `all of ${text} is drawn, and nothing else`, () => {
    const equation = statementOf(text);
    assert.ok(equation.kind === 'implicit');
    const inPixels = ({ x, y }: Point): Point => ({
      x: ((x - view.left) / (view.right - view.left)) * view.widthPx, y: ((y - view.bottom) / (view.top - view.bottom)) * view.heightPx,
    });
    const lines = segments(sampleImplicit(equation.left, equation.right, {}, view)).map(({ start, end }) => ({ start: inPixels(start), end: inPixels(end) }));
    const truth = branches.map((points) => points.map(inPixels));
    for (const [branch, points] of truth.entries()) {
      for (const [index, point] of points.entries()) {
        if (point.x < 0 || point.y < 0 || point.x > view.widthPx || point.y > view.heightPx) continue;
        const missedBy = distanceToNearest(point, lines);
        assert.ok(missedBy <= withinPx, `${text}: nothing drawn at ${JSON.stringify(branches[branch]?.[index])}, ${missedBy} px away`);
      }
    }
    const trueLines = truth.flatMap((points) => points.slice(1).map((end, index) => ({ start: points[index] ?? end, end })));
    for (const { start, end } of lines) {
      const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
      // The true branches above stop just short of the edge of the window.
      if (middle.x < 12 || middle.y < 12 || middle.x > view.widthPx - 12 || middle.y > view.heightPx - 12) continue;
      assert.ok(distanceToNearest(middle, trueLines) <= withinPx, `${text}: a line where there is no curve, at pixel (${middle.x}, ${middle.y})`);
    }
  });
}

packageTest('WP6', 'a region is filled right up to an asymptote', () => {
  const insideOf = (text: string, view: Viewport): readonly (readonly Point[])[] => {
    const region = statementOf(text);
    assert.ok(region.kind === 'region');
    return sampleRegion(region.left, region.relation, region.right, {}, view).inside;
  };
  const areaOf = (polygon: readonly Point[]): number => Math.abs(polygon.reduce((twice, point, index) => {
    const next = polygon[(index + 1) % polygon.length] ?? point;
    return twice + point.x * next.y - next.x * point.y;
  }, 0)) / 2;
  const contains = (polygon: readonly Point[], { x, y }: Point): boolean => polygon.filter((point, index) => {
    const next = polygon[(index + 1) % polygon.length] ?? point;
    return point.y > y !== next.y > y && x < point.x + ((y - point.y) / (next.y - point.y)) * (next.x - point.x);
  }).length % 2 === 1;
  // 800 below the axis, and twice the integral from 0 to 20 of the smaller of 20 and 1/x^2.
  const area = insideOf('y <= 1/x^2', square(20, 800)).reduce((sum, polygon) => sum + areaOf(polygon), 0);
  assert.ok(Math.abs(area - (800 + 4 * Math.sqrt(20) - 0.1)) < 0.3, `y <= 1/x^2 has area ${area}`);
  const belowReciprocal = insideOf('y < 1/x', VIEW);
  for (const [x, y, isInside] of [[0.063, 5.94, true], [0.09, 9.5, true], [0.12, 9.5, false], [-0.063, -9.5, false], [-0.12, -9.5, true]] as const) {
    assert.equal(belowReciprocal.some((polygon) => contains(polygon, { x, y })), isInside, `(${x}, ${y})`);
  }
});

/** The time for a fixed piece of arithmetic, about 20 ms on a quiet laptop. A busy computer slows this and a drawing alike. */
function yardstickMs(): number {
  const started = performance.now();
  let total = 0;
  for (let step = 0; step < 2_000_000; step += 1) total += Math.sin(step / 1000);
  assert.ok(Number.isFinite(total));
  return performance.now() - started;
}

packageTest('WP6', 'no equation can freeze the page', () => {
  const cases: readonly (readonly [string, Viewport])[] = [
    ['sin(3x) = cos(3y)', VIEW], ['sin x = sin y', { ...PHONE, left: -100, right: 100, bottom: -173, top: 173 }], ['sin(3x) = cos(3y)', square(5000, 1400, 900)],
    ['sin(x y) = 0.5', { ...PHONE, left: -1000, right: 1000, bottom: -1733, top: 1733 }], ['sin(x^2 + y^2) = cos(x y)', square(1e7, 3800, 2100)],
  ];
  for (const [text, view] of cases) {
    const equation = statementOf(text);
    assert.ok(equation.kind === 'implicit');
    const yardsticks = [1, 2, 3].map(() => {
      const before = yardstickMs();
      const started = performance.now();
      const pieces = sampleImplicit(equation.left, equation.right, {}, view);
      const taken = performance.now() - started;
      assert.ok(allPoints(pieces).length <= 20_000, `${text}: ${allPoints(pieces).length} points`);
      return (2 * taken) / (before + yardstickMs());
    });
    const best = Math.min(...yardsticks);
    assert.ok(best < 15, `${text} took ${best} times as long as the yardstick (4 to 9 is usual)`);
  }
});

packageTest('WP6', 'nothing non-finite is ever returned, and drawing is fast enough to drag', () => {
  const timings: number[] = [];
  for (const text of ['tan x', 'x^x', '1/x', 'ln x', 'sin(1/x)', 'e^(e^x)']) {
    // The best of three, as another program can hold up any one of them. Slow code is slow every time, though a slow
    // first run alone is not seen.
    timings.push(Math.min(...[1, 2, 3].map(() => {
      const started = performance.now();
      draw(text);
      return performance.now() - started;
    })));
    const points = allPoints(draw(text));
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
