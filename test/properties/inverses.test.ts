// Test plan section 3, property 7: a formula for the inverse undoes the function.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile, normaliseAngles } from '../../src/core/evaluate.ts';
import { findInverseFormula, oneToOnePieces } from '../../src/core/inverse.ts';
import { toPlainText } from '../../src/core/format.ts';
import type { AngleUnit, Expr, Interval, RealFunction } from '../../src/core/types.ts';
import { corpus, partsOf, POINT_COUNT, type Case } from './generator.ts';
import { randomFor } from './random.ts';
import { assertOnlyKnownFaults, describeFailure, expanded, show, spreadAt, type Failure } from './support.ts';

const RANGE: Interval = { from: -10, to: 10, includesFrom: true, includesTo: true };
const TOLERANCE = 1e-6;
/** The most stretches of one curve to ask about. */
const MOST_PIECES = 3;

/** Degrees matter only to trig, and a turn is 360 wide, so these are looked at over more. */
const DEGREE_RANGE: Interval = { from: -360, to: 360, includesFrom: true, includesTo: true };
const TRIG: ReadonlySet<string> = new Set(['sin', 'cos', 'tan', 'sec', 'cosec', 'cot', 'asin', 'acos', 'atan', 'asec', 'acosec', 'acot']);
const usesAngles = (expr: Expr): boolean => (expr.kind === 'call' && TRIG.has(expr.name)) || partsOf(expr).some(usesAngles);

interface Tally { formulaCount: number; expressionCount: number; pointCount: number; blurredCount: number }

/** 20 places strictly inside the stretch. */
function inputsOn({ from, to }: Interval, index: number): readonly number[] {
  const random = randomFor('inverse inputs', index);
  return Array.from({ length: POINT_COUNT }, (_, place) => from + (to - from) * ((place + 0.05 + 0.9 * random.next()) / POINT_COUNT));
}

/**
 * How far rounding in y alone can move x: the rounding in y divided by the gradient. Where a curve is nearly level, as
 * tanh is at 10, this is large and no formula can do better.
 */
function blurAt(f: RealFunction, x: number, yRounding: number): number {
  const step = 1e-6 * Math.max(1, Math.abs(x));
  const gradient = Math.abs(f(x + step) - f(x - step)) / (2 * step);
  return (8 * yRounding) / gradient;
}

/**
 * Whether the curve is level to within rounding all the way from x to the answer (or, with no answer, a thousandth of the
 * stretch either side of x), so that y says nothing of which of those places it came from: coth(e - sin^-1(x^4)) in degrees
 * is -1 to the last figure, and e^(x^5) is exactly 0 at -3.8. The answer itself may be the left-out end of the stretch.
 */
function isLevel(f: RealFunction, x: number, back: number, y: number, yRounding: number, width: number): boolean {
  const aside = 1e-3 * width;
  const places = Number.isNaN(back) ? [x - aside, x + aside] : [0.25, 0.5, 0.75].map((share) => x + share * (back - x));
  const isStillY = (value: number): boolean => Math.abs(value - y) <= 16 * yRounding;
  const atAnswer = f(back);
  return places.every((place) => isStillY(f(place))) && (Number.isNaN(atAnswer) || isStillY(atAnswer));
}

/** Every formula found for this curve, tried at 20 places on its stretch. */
function checkInverses(one: Case, asTyped: Expr, unit: AngleUnit, failures: Failure[], tally: Tally): void {
  const curve = unit === 'degrees' ? normaliseAngles(asTyped, unit) : asTyped;
  const f = compile(curve, 'x', one.parameters);
  let hasFormula = false;
  for (const piece of oneToOnePieces(curve, one.parameters, unit === 'degrees' ? DEGREE_RANGE : RANGE).pieces.slice(0, MOST_PIECES)) {
    const inverse = findInverseFormula(asTyped, unit, one.parameters, piece);
    if (inverse === null) continue;
    tally.formulaCount += 1;
    hasFormula = true;
    const g = compile(unit === 'degrees' ? normaliseAngles(inverse.formula, unit) : inverse.formula, 'x', one.parameters);
    const width = piece.to - piece.from;
    for (const x of inputsOn(piece, one.index)) {
      const y = f(x);
      if (Number.isNaN(y)) continue;
      const back = g(y);
      // On a narrow stretch the answer must be a small share of its width out, or it could be anything on it.
      const allowed = TOLERANCE * Math.min(width, Math.max(1, Math.abs(x)));
      tally.pointCount += 1;
      if (Math.abs(back - x) <= allowed) continue;
      const spread = spreadAt(curve, 'x', x, one.parameters);
      const yRounding = Math.max(spread.highest - spread.lowest, Number.EPSILON * Math.abs(y), Number.MIN_VALUE);
      const blur = blurAt(f, x, yRounding);
      // No value: allowed only where y sits at the edge of what the formula takes, to within rounding.
      const isAtEdge = Number.isNaN(back) && [y - 8 * yRounding, y + 8 * yRounding].some((near) => Math.abs(g(near) - x) <= allowed + blur);
      // An answer that is only excused as rounding must still be one that f takes back to y.
      const isBlurred = Math.abs(back - x) <= allowed + blur && Math.abs(f(back) - y) <= 16 * yRounding;
      if (isAtEdge || isBlurred || isLevel(f, x, back, y, yRounding, width)) {
        tally.blurredCount += 1;
        continue;
      }
      const what = `in ${unit} the inverse ${toPlainText(inverse.formula)} of y = ${y} on ${piece.from} to ${piece.to} gives ${back}`;
      failures.push({ input: show(one.expr), message: describeFailure(one, what, x) });
      break;
    }
  }
  if (hasFormula) tally.expressionCount += 1;
}

test('property 7: a formula for the inverse undoes the function (300 of the 2,000; in degrees, every 5th with trig)', (context) => {
  const failures: Failure[] = [];
  const radians: Tally = { formulaCount: 0, expressionCount: 0, pointCount: 0, blurredCount: 0 };
  const degrees: Tally = { formulaCount: 0, expressionCount: 0, pointCount: 0, blurredCount: 0 };
  for (const one of corpus()) {
    const isInShare = one.index % 20 < 3;
    const isForDegrees = one.index % 5 === 0;
    if (!isInShare && !isForDegrees) continue;
    const curve = expanded(one);
    if (curve === null || one.variable !== 'x') continue;
    if (isInShare) checkInverses(one, curve, 'radians', failures, radians);
    if (isForDegrees && usesAngles(curve)) checkInverses(one, curve, 'degrees', failures, degrees);
  }
  for (const [unit, { formulaCount, expressionCount, pointCount, blurredCount }] of [['radians', radians], ['degrees', degrees]] as const) {
    context.diagnostic(`${unit}: ${formulaCount} formulas for ${expressionCount} expressions, at ${pointCount} points, ${blurredCount} put down to rounding`);
  }
  assertOnlyKnownFaults(failures);
  assert.ok(radians.expressionCount >= 90, `only ${radians.expressionCount} expressions had a formula`);
  assert.ok(radians.pointCount >= 2500, `only ${radians.pointCount} points`);
  assert.ok(degrees.pointCount >= 300, `only ${degrees.pointCount} points in degrees`);
  for (const { pointCount, blurredCount } of [radians, degrees]) assert.ok(blurredCount <= 0.05 * pointCount, `${blurredCount} points put down to rounding`);
});
