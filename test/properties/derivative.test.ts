// Test plan section 3, property 3: the derivative agrees with a numerical one, to 1e-5, wherever both settle.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { differentiate, isGivenUp } from '../../src/core/differentiate.ts';
import { compile, normaliseAngles } from '../../src/core/evaluate.ts';
import { substituteParameters } from '../../src/core/references.ts';
import type { RealFunction } from '../../src/core/types.ts';
import { CASE_COUNT, corpus } from './generator.ts';
import { assertOnlyKnownFaults, describeFailure, expanded, show, spreadAt, type Failure } from './support.ts';

const TOLERANCE = 1e-5;
/** Two step sizes must agree this well, a tenth of the tolerance, before the numerical gradient is believed. */
const SETTLED = 1e-6;

/** The central difference, or null where it cannot be believed: a corner, an edge, or steps too coarse for the curve. */
function numericalGradient(f: RealFunction, x: number): { readonly gradient: number; readonly step: number } | null {
  const step = 1e-5 * Math.max(1, Math.abs(x));
  const fine = step / 8;
  const middle = f(x);
  const central = (h: number): number => (f(x + h) - f(x - h)) / (2 * h);
  const coarseGradient = central(step);
  const fineGradient = central(fine);
  const size = Math.max(1, Math.abs(fineGradient));
  const oneSidedGap = Math.abs(f(x + fine) - 2 * middle + f(x - fine)) / fine;
  // The two one-sided gradients differ by about f'' times the step on a smooth curve, and by a fixed amount at a corner.
  const isSettled = Math.abs(coarseGradient - fineGradient) <= SETTLED * size && oneSidedGap <= 1e-3 * size;
  return isSettled ? { gradient: fineGradient, step: fine } : null;
}

test('property 3: the derivative agrees with a numerical one, to 1e-5, wherever both settle', (context) => {
  const failures: Failure[] = [];
  let checkedCount = 0;
  let judgedPoints = 0;
  let gradientMissingPoints = 0;
  let givenUpCount = 0;
  for (const one of corpus()) {
    const withReferences = expanded(one);
    if (withReferences === null) continue;
    // Every fifth case is read in degrees, so that the chain rule meets the factor of pi/180.
    const typed = one.index % 5 === 0 ? normaliseAngles(withReferences, 'degrees') : withReferences;
    const curve = substituteParameters(typed, one.parameters);
    const derivative = differentiate(curve, one.variable);
    if (isGivenUp(derivative)) {
      givenUpCount += 1;
      continue;
    }
    const f = compile(curve, one.variable, {});
    const slope = compile(derivative, one.variable, {});
    let judged = 0;
    for (const point of one.points) {
      const numerical = numericalGradient(f, point);
      if (numerical === null) continue;
      // Values that rounding can move by this much cannot give a gradient to 1e-6, however well two steps agree.
      const noise = spreadAt(curve, one.variable, point, {});
      const size = Math.max(1, Math.abs(numerical.gradient));
      if (noise.sometimesMissing || (noise.highest - noise.lowest) / numerical.step > SETTLED * size) continue;
      const worked = slope(point);
      // An honest gap: no gradient is given. Counted, and limited below.
      if (Number.isNaN(worked)) {
        gradientMissingPoints += 1;
        continue;
      }
      judged += 1;
      if (Math.abs(worked - numerical.gradient) <= TOLERANCE * size) continue;
      // The derivative's own value can be spoilt by rounding, as where large terms cancel.
      const workedSpread = spreadAt(derivative, one.variable, point, {});
      if (workedSpread.highest - workedSpread.lowest > TOLERANCE * size) continue;
      const what = `gradient given as ${worked} by ${show(derivative)}, numerically ${numerical.gradient}`;
      failures.push({ input: show(one.expr), message: describeFailure(one, what, point) });
      break;
    }
    judgedPoints += judged;
    if (judged > 0) checkedCount += 1;
  }
  context.diagnostic(`checked ${checkedCount} expressions at ${judgedPoints} points, ${gradientMissingPoints} points with no gradient given, ${givenUpCount} given up`);
  assert.ok(checkedCount >= 0.75 * CASE_COUNT, `only ${checkedCount} checked`);
  assert.ok(judgedPoints >= 12 * CASE_COUNT, `only ${judgedPoints} points judged`);
  assert.ok(gradientMissingPoints <= 0.01 * judgedPoints, `no gradient at ${gradientMissingPoints} smooth points`);
  assert.ok(givenUpCount <= 0.01 * CASE_COUNT, `${givenUpCount} derivatives given up`);
  assertOnlyKnownFaults(failures);
});
