// Test plan section 3, property 5: every root reported gives f close to 0, and every turning point has a gradient close
// to 0, compared with the size of f nearby. f is only ever asked for its values here: gradients are worked out from those.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFeatures } from '../../src/core/analyse.ts';
import { compile } from '../../src/core/evaluate.ts';
import type { Feature, Interval, RealFunction } from '../../src/core/types.ts';
import { corpus } from './generator.ts';
import { KNOWN_FAULTS, oscillatesWithoutEnd } from './known-faults.ts';
import { assertOnlyKnownFaults, couldBe, describeFailure, expanded, show, spreadAt, type Failure } from './support.ts';

const RANGE: Interval = { from: -10, to: 10, includesFrom: true, includesTo: true };

/** The largest |f| a little way off on either side: what "close to 0" is measured against. */
function sizeNearby(f: RealFunction, x: number): number {
  const values = [0.001, 0.01, 0.1].flatMap((distance) => [f(x - distance), f(x + distance)]);
  return Math.max(0, ...values.filter((value) => !Number.isNaN(value)).map(Math.abs));
}

/** What is wrong with a reported root, or null. */
function faultInRoot(f: RealFunction, x: number): string | null {
  const size = sizeNearby(f, x);
  const value = f(x);
  // Within 1e-9 of x, the places a root can be to the accuracy a computer can hold.
  const distance = 1e-9 * Math.max(1, Math.abs(x));
  const [left, right] = [f(x - distance), f(x + distance)];
  if (Number.isNaN(value)) {
    // The end of a curve, at a place no computer number hits exactly, as for a square root: just inside, it is nearly 0.
    const inside = [left, right].filter((side) => !Number.isNaN(side)).map(Math.abs);
    return Math.min(...inside) <= 1e-3 * size ? null : `is where f has no value and is not near 0 (${left}, ${right})`;
  }
  if (Math.abs(value) <= 1e-6 * size) return null;
  // A very steep root, such as (cot x)^(1/6) at pi/2, where no computer number gives 0 (the nearest gives 0.002): the
  // sign changes right there, or f is many times further from 0 a billionth away. Neither is so beside a wrong root.
  if (left * right <= 0 && Math.abs(value) <= size) return null;
  const sides = [left, right].filter((side) => !Number.isNaN(side)).map(Math.abs);
  if (sides.length > 0 && Math.min(...sides) >= 5 * Math.abs(value) && Math.abs(value) <= 0.05 * size) return null;
  return `gives f = ${value}, where f nearby is ${size}`;
}

/**
 * Steps to take the gradient over, as shares of x. A curve can turn so fast that a step is too wide for it: cos(atanh(x/pi))
 * turns 2e-5 short of pi, where a step of 3e-6 is out by 100, and again 4e-8 short of it, where that step is off the curve;
 * coth x + (log_2 tanh x)^5 turns at x = 8.3e-7, so near 0 the steps must be shares of x itself.
 */
const GRADIENT_STEPS = [1e-6, 1e-7, 1e-8, 1e-9];

/** How near the reported x the gradient must change sign, as shares of x, where it cannot be got close to 0. */
const SIGN_CHANGE_DISTANCES = [1e-9, 1e-10, 1e-11, 1e-12, 1e-13, 1e-14];

/**
 * Whether the gradient goes from up to down (a maximum) or down to up right at x. This is the judgement where the curve
 * bends too fast for a gradient at x to be worked out from its values: sin(x - coth^-1 x) turns 4e-8 from x = 1, and
 * log_3(cosec(log_5((pi + x) 6.35))) turns 1e-13 from x = -pi.
 */
function turnsAt(f: RealFunction, x: number, nature: 'maximum' | 'minimum'): boolean {
  const gradientAt = (at: number, step: number): number => (f(at + step) - f(at - step)) / (2 * step);
  const rising = nature === 'maximum' ? 1 : -1;
  return SIGN_CHANGE_DISTANCES.some((share) => {
    const distance = share * Math.max(1, Math.abs(x));
    return rising * gradientAt(x - distance, distance / 4) > 0 && rising * gradientAt(x + distance, distance / 4) < 0;
  });
}

function faultInTurningPoint(f: RealFunction, point: Extract<Feature, { kind: 'turning-point' }>): string | null {
  const { x, y, nature } = point;
  const size = sizeNearby(f, x);
  const value = f(x);
  if (!(Math.abs(y - value) <= 1e-6 * Math.max(1, Math.abs(value)))) return `is given height ${y}, but f is ${value}`;
  const gradients: number[] = [];
  const steps = GRADIENT_STEPS.flatMap((share) => [share * Math.max(1, Math.abs(x)), share * Math.abs(x)]).filter((step) => step > 0);
  for (const step of steps) {
    const [before, after] = [f(x - step), f(x + step)];
    const gradient = (after - before) / (2 * step);
    gradients.push(gradient);
    if (!(Math.abs(gradient) <= 1e-4 * size)) continue;
    const slack = 1e-12 * Math.max(1, Math.abs(value));
    const isBeyond = (other: number): boolean => (nature === 'maximum' ? other > value + slack : other < value - slack);
    return isBeyond(before) || isBeyond(after) ? `is called a ${nature} and is not one` : null;
  }
  if (turnsAt(f, x, nature)) return null;
  return `has gradient ${gradients.join(', then ')} over smaller and smaller steps, where f nearby is ${size}`;
}

test('property 5: roots give f close to 0 and turning points have gradient close to 0 (400 of the 2,000)', (context) => {
  const failures: Failure[] = [];
  let checkedCount = 0;
  let rootCount = 0;
  let turningCount = 0;
  let excusedCount = 0;
  for (const one of corpus().filter((each) => each.index % 10 >= 8)) {
    const curve = expanded(one);
    if (curve === null || one.variable !== 'x') continue;
    const f = compile(curve, 'x', one.parameters);
    let judged = 0;
    for (const feature of findFeatures(curve, one.parameters, RANGE).features) {
      let fault: string | null;
      if (feature.kind === 'root') {
        fault = faultInRoot(f, feature.x);
        rootCount += 1;
        // Where rounding alone could make the value 0, the value says nothing against the root.
        if (fault !== null && couldBe(0, spreadAt(curve, 'x', feature.x, one.parameters), 1e-9)) {
          fault = null;
          excusedCount += 1;
        }
      } else if (feature.kind === 'turning-point') {
        fault = faultInTurningPoint(f, feature);
        turningCount += 1;
      } else continue;
      judged += 1;
      if (fault === null) continue;
      const isKnownKind = feature.kind === 'turning-point' && Number.isNaN(feature.y) && oscillatesWithoutEnd(curve);
      failures.push({ input: show(one.expr), message: describeFailure(one, `the ${feature.kind} ${fault}`, feature.x), isKnownKind });
    }
    if (judged > 0) checkedCount += 1;
  }
  context.diagnostic(`checked ${checkedCount} expressions: ${rootCount} roots, ${turningCount} turning points, ${excusedCount} roots put down to rounding`);
  assertOnlyKnownFaults(failures, KNOWN_FAULTS);
  assert.ok(checkedCount >= 150, `only ${checkedCount} expressions had a root or turning point`);
  assert.ok(rootCount >= 200, `only ${rootCount} roots`);
  assert.ok(turningCount >= 150, `only ${turningCount} turning points`);
  assert.ok(excusedCount <= 0.03 * rootCount, `${excusedCount} roots put down to rounding`);
});
