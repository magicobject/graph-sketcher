// The window chosen for a graph (spec 3, E9): a quadratic is always shown whole, and on a narrow graph the far places
// where a wave meets another curve do not make it wider.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findAllFeatures } from '../../src/draw/features.ts';
import { quadraticOf } from '../../src/core/inverse-formula.ts';
import { parseStatement } from '../../src/core/parse.ts';
import { fittedView } from '../../src/draw/fit.ts';
import { prepareLines } from '../../src/draw/prepare.ts';
import { buildScene } from '../../src/draw/scene.ts';
import type { AngleUnit, ParameterValues, Point, Viewport } from '../../src/core/types.ts';

const DESKTOP = { widthPx: 940, heightPx: 800 };
const PHONE = { widthPx: 390, heightPx: 490 };
/** The window of an ordinary parabola such as x^2 - 4, which fitting quadratics must not change. */
const USUAL_PARABOLA = { left: -5, right: 5, bottom: -7, top: 3.0000000000000004 };

interface Options { readonly unit?: AngleUnit; readonly size?: typeof DESKTOP; readonly parameters?: ParameterValues }

function windowOf(texts: readonly string[], { unit = 'radians', size = DESKTOP, parameters = {} }: Options = {}): Viewport {
  return fittedView(prepareLines(texts, unit, parameters), parameters, unit, size);
}

function assertHolds(view: Viewport, places: readonly Point[], about: string): void {
  for (const { x, y } of places) {
    assert.ok(x > view.left && x < view.right && y > view.bottom && y < view.top, `${about}: (${x}, ${y}) is not in ${view.left} to ${view.right} by ${view.bottom} to ${view.top}`);
  }
}

const at = (x: number, y: number): Point => ({ x, y });

/** Each quadratic with its turning point and its roots. */
const QUADRATICS: readonly (readonly [string, readonly Point[]])[] = [
  ['x(20 - x)', [at(10, 100), at(0, 0), at(20, 0)]],
  ['x(30 - x)', [at(15, 225), at(0, 0), at(30, 0)]],
  ['(x - 12)^2 + 1', [at(12, 1)]],
  ['-(x + 50)^2 + 3', [at(-50, 3), at(-50 - Math.sqrt(3), 0), at(-50 + Math.sqrt(3), 0)]],
  ['(x - 100)(x - 104)', [at(102, -4), at(100, 0), at(104, 0)]],
  ['0.01x^2 - 5', [at(0, -5), at(-Math.sqrt(500), 0), at(Math.sqrt(500), 0)]],
  ['x^2 + 1000', [at(0, 1000)]],
  ['x^2/2 + 0.000000001x', [at(0, 0)]],
  // Here e is the number 2.718..., so this turns a long way down.
  ['x^2/2 + 1e-9x', [at(9, Math.E - 40.5), at(9 + Math.sqrt(81 - 2 * Math.E), 0)]],
  // Sideways: x is given by y.
  ['x = y^2 - 40', [at(-40, 0), at(0, Math.sqrt(40)), at(0, -Math.sqrt(40))]],
  ['x = (y - 20)^2 + 1', [at(1, 20)]],
];

for (const size of [DESKTOP, PHONE]) {
  test(`E9 a quadratic opens with its roots and turning point in view, ${size.widthPx} px wide`, () => {
    for (const [typed, places] of QUADRATICS) assertHolds(windowOf([typed], { size }), places, typed);
  });
}

test('E9 an ordinary parabola opens as it did', () => {
  const { left, right, bottom, top } = windowOf(['x^2 - 4']);
  assert.deepEqual({ left, right, bottom, top }, USUAL_PARABOLA);
});

test('E9 two quadratics together, or one with a line, are each shown whole', () => {
  assertHolds(windowOf(['x(30 - x)', '(x + 25)^2 + 1']), [at(15, 225), at(30, 0), at(-25, 1)], 'two quadratics');
  assertHolds(windowOf(['x', '(x - 40)^2 - 9']), [at(40, -9), at(37, 0), at(43, 0)], 'a quadratic with a line');
});

test('E9 sliders count at their present values', () => {
  assertHolds(windowOf(['(x - a)^2 + 1'], { parameters: { a: 25 } }), [at(25, 1)], 'a = 25');
  assertHolds(windowOf(['a x^2 + b x + c'], { parameters: { a: -1, b: 40, c: 0 } }), [at(20, 400), at(40, 0)], 'a = -1, b = 40');
  assert.ok(windowOf(['a x^2 + b x + c'], { parameters: { a: 0, b: 1, c: -30 } }).right > 30, 'a line when a is 0');
});

test('E9 a typed domain still limits a quadratic', () => {
  const inside = windowOf(['x(30 - x) for 0 <= x <= 5']);
  assert.ok(inside.right < 7, `the far root is outside the range: right is ${inside.right}`);
  const openEnded = windowOf(['x(30 - x) for x >= 0']);
  assertHolds(openEnded, [at(15, 225), at(30, 0)], 'open to the right');
  assert.ok(openEnded.left > -6 && openEnded.right < 36, `one margin, not two: ${openEnded.left} to ${openEnded.right}`);
  const before = windowOf(['(x - 40)^2 for x < 3']);
  assert.ok(before.right < 10, `the turning point is outside the range: right is ${before.right}`);
});

test('E9 what only looks like a quadratic is not treated as one', () => {
  const coefficientsOf = (typed: string): ReturnType<typeof quadraticOf> => {
    const parsed = parseStatement(typed);
    assert.ok(parsed.ok && (parsed.statement.kind === 'cartesian' || parsed.statement.kind === 'sideways'), typed);
    return quadraticOf(parsed.statement.body, {});
  };
  for (const typed of ['x^2 - x^2 + x', '|x^2 - 9|', '(x - 4)^2/(x - 4)', 'x^2 + sin x', '(x^2 - 9)^2', 'x^3 - 4x^2', '\u221a(x^4)', 'x^2 + 0/x', 'x^2.5', '2^x', '2x + 1']) {
    assert.equal(coefficientsOf(typed), null, typed);
  }
  assert.deepEqual(coefficientsOf('x(30 - x)'), { squareCoefficient: -1, linearCoefficient: 30, constantTerm: 0 });
  assert.deepEqual(coefficientsOf('x = (y - 3)(y + 1)/2'), { squareCoefficient: 0.5, linearCoefficient: -1, constantTerm: -1.5 });
});

test('E9 on a narrow graph in radians, meetings beyond -\u03c0 to \u03c0 do not widen the window of a wave', () => {
  for (const lines of [['tan x', 'x'], ['x', 'tan x'], ['sin x', 'x/10'], ['cos x', 'x']]) {
    const { left, right } = windowOf(lines, { size: PHONE });
    assert.ok(left > -7 && right < 7, `${lines.join(' and ')}: ${left} to ${right}`);
  }
  // Without a wave the meetings are still looked for between -10 and 10.
  assertHolds(windowOf(['x^2', '2x + 35'], { size: PHONE }), [at(-5, 25), at(7, 49)], 'a parabola and a line');
});

test('E9 tan x with x opens with its labels on a phone', () => {
  const lines = prepareLines(['tan x', 'x'], 'radians', {});
  const view = fittedView(lines, {}, 'radians', PHONE);
  const scene = buildScene({
    lines, selectedLine: 0, parameters: {}, view, features: findAllFeatures(lines, {}, view), angleUnit: 'radians', isSketch: false,
    hidesNegativeR: false, traceAt: null, playAngle: null, fontPx: 16, textWidth: (text) => text.length * 7 + 6, reserved: [],
  });
  assert.ok(scene.labels.length > 0, 'no labels');
});
