// Test plan section 3, property 7: a formula for the inverse undoes the function.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile } from '../../src/core/evaluate.ts';
import { findInverseFormula, oneToOnePieces } from '../../src/core/inverse.ts';
import { toPlainText } from '../../src/core/format.ts';
import type { Interval, RealFunction } from '../../src/core/types.ts';
import { corpus, POINT_COUNT } from './generator.ts';
import { randomFor } from './random.ts';
import { assertOnlyKnownFaults, describeFailure, expanded, show, spreadAt, type Failure } from './support.ts';

const RANGE: Interval = { from: -10, to: 10, includesFrom: true, includesTo: true };
const TOLERANCE = 1e-6;
/** The most stretches of one curve to ask about. */
const MOST_PIECES = 3;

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

test('property 7: a formula for the inverse undoes the function (500 of the 2,000)', (context) => {
  const failures: Failure[] = [];
  let formulaCount = 0;
  let expressionCount = 0;
  let pointCount = 0;
  let blurredCount = 0;
  for (const one of corpus().filter((each) => each.index % 8 < 2)) {
    const curve = expanded(one);
    if (curve === null || one.variable !== 'x') continue;
    const f = compile(curve, 'x', one.parameters);
    let hasFormula = false;
    for (const piece of oneToOnePieces(curve, one.parameters, RANGE).pieces.slice(0, MOST_PIECES)) {
      const inverse = findInverseFormula(curve, 'radians', one.parameters, piece);
      if (inverse === null) continue;
      formulaCount += 1;
      hasFormula = true;
      const g = compile(inverse.formula, 'x', one.parameters);
      const width = piece.to - piece.from;
      for (const x of inputsOn(piece, one.index)) {
        const y = f(x);
        if (Number.isNaN(y)) continue;
        const back = g(y);
        // On a narrow stretch the answer must be a small share of its width out, or it could be anything on it.
        const allowed = TOLERANCE * Math.min(width, Math.max(1, Math.abs(x)));
        pointCount += 1;
        if (Math.abs(back - x) <= allowed) continue;
        const spread = spreadAt(curve, 'x', x, one.parameters);
        const yRounding = Math.max(spread.highest - spread.lowest, Number.EPSILON * Math.abs(y), Number.MIN_VALUE);
        const blur = blurAt(f, x, yRounding);
        // No value: allowed only where y sits at the edge of what the formula takes, to within rounding.
        const isAtEdge = Number.isNaN(back) && [y - 8 * yRounding, y + 8 * yRounding].some((near) => Math.abs(g(near) - x) <= allowed + blur);
        // An answer that is only excused as rounding must still be one that f takes back to y.
        const isBlurred = Math.abs(back - x) <= allowed + blur && Math.abs(f(back) - y) <= 16 * yRounding;
        // A curve that is level to the last figure, as e^(x^3) is at -9 where it is too small to hold: y says nothing of x.
        const saysNothing = Number.isNaN(back) && blur === Infinity;
        if (isAtEdge || isBlurred || saysNothing) {
          blurredCount += 1;
          continue;
        }
        const what = `the inverse ${toPlainText(inverse.formula)} of y = ${y} on ${piece.from} to ${piece.to} gives ${back}`;
        failures.push({ input: show(one.expr), message: describeFailure(one, what, x) });
        break;
      }
    }
    if (hasFormula) expressionCount += 1;
  }
  context.diagnostic(`${formulaCount} formulas for ${expressionCount} expressions, at ${pointCount} points, ${blurredCount} put down to rounding`);
  assertOnlyKnownFaults(failures);
  assert.ok(expressionCount >= 140, `only ${expressionCount} expressions had a formula`);
  assert.ok(pointCount >= 4000, `only ${pointCount} points`);
  assert.ok(blurredCount <= 0.05 * pointCount, `${blurredCount} points put down to rounding`);
});
