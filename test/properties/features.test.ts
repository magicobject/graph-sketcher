// Test plan section 3, property 5: every root reported gives f close to 0, and every turning point has a gradient close
// to 0, compared with the size of f nearby. f is only ever asked for its values here: gradients are worked out from those.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFeatures } from '../../src/core/analyse.ts';
import { compile } from '../../src/core/evaluate.ts';
import { parseStatement } from '../../src/core/parse.ts';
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

/** The sign changes from one side to the other, and f in the middle is much nearer 0 than either, as at no jump. */
const isCrossing = (value: number, left: number, right: number): boolean =>
  left * right <= 0 && Math.abs(value) <= 0.5 * Math.min(Math.abs(left), Math.abs(right));

/**
 * What is wrong with a reported root, or null. A change of sign is not enough: the curve of x + |x|/x changes sign at 0 by
 * jumping, so f there must also be much nearer 0 than it is a little way off.
 */
function faultInRoot(f: RealFunction, x: number): string | null {
  let size = sizeNearby(f, x);
  const value = f(x);
  // Within 1e-9 of x, the places a root can be to the accuracy a computer can hold.
  let distance = 1e-9 * Math.max(1, Math.abs(x));
  // A piece of curve narrower than the distances above, as cosh^-1 of a fast quotient has beside -3 pi, is looked at closer.
  if (size === 0) {
    distance = 1e-12 * Math.max(1, Math.abs(x));
    size = Math.max(0, ...[1, 10, 100].flatMap((times) => [f(x - times * distance), f(x + times * distance)]).filter((value) => !Number.isNaN(value)).map(Math.abs));
  }
  const [left, right] = [f(x - distance), f(x + distance)];
  if (Number.isNaN(value)) {
    // The end of a curve, at a place no computer number hits exactly, as for a square root: just inside, it is nearly 0.
    // Both sides must be nearly 0: x^2 + x|x - 1|/(x - 1) comes to 0 from one side of 1 only, and has no root there.
    const inside = [left, right].filter((side) => !Number.isNaN(side)).map(Math.abs);
    return inside.length > 0 && Math.max(...inside) <= 1e-3 * size ? null : `is where f has no value and is not near 0 (${left}, ${right})`;
  }
  if (Math.abs(value) <= 1e-6 * size) return null;
  // A very steep root, such as (cot x)^(1/6) at pi/2, where no computer number gives 0 (the nearest gives 0.002): the
  // sign changes right there and f is nearer 0 than a billionth away, or f is many times further from 0 a billionth away.
  if (Math.abs(value) <= size && isCrossing(value, left, right)) return null;
  // The same from one double to the next, for a curve that swings faster than that: asinh(x cot(sech^-1(2 + x))) has a
  // root between the two doubles nearest -2, where f is -0.17 at one and 1.1 at the other.
  const oneDouble = (Math.abs(x) * Number.EPSILON) / 2;
  if (Math.abs(value) <= size && isCrossing(value, f(x - oneDouble), f(x + oneDouble))) return null;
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

/**
 * What rounding can move a value by. A share of 1e-12 is too much for a huge one: pi/x + 0.25/ln x + (x + 1000000)^3 is
 * 1e18 and has a maximum at 1 - 2.9e-7, where f moves by less than 1e-12 of that.
 */
const slackAt = (value: number): number => 1e-12 + 16 * Number.EPSILON * Math.abs(value);

/**
 * Whether the doubles themselves show the turn: f at 1 and 2 doubles either side of x is strictly beyond the value at x.
 * Needed where the curve turns within a few doubles, as sinh(cosec(tanh^-1 x - ...)) does 2.6e-15 short of 1.
 */
function turnsBetweenDoubles(f: RealFunction, x: number, nature: 'maximum' | 'minimum'): boolean {
  const value = f(x);
  // The spacing of doubles just below x, or twice it.
  const spacing = Math.abs(x) * Number.EPSILON;
  const rising = nature === 'maximum' ? -1 : 1;
  return [-2, -1, 1, 2].every((count) => rising * (f(x + count * spacing) - value) > slackAt(value));
}

/** No step goes as far as 0, where there may be an asymptote, unless x is 0 but for rounding. */
const farthestStep = (x: number): number => (Math.abs(x) > 1e-9 ? Math.abs(x) / 2 : Infinity);

/** As far as the step is widened to see which way a gentle curve bends, as a share of x. */
const WIDEST_STEP = 1e-2;

/**
 * Whether f either side is below a maximum, or above a minimum. A gentle curve moves less than rounding over a small
 * step, so the step is doubled until f differs from the height on both sides.
 */
function isOfNature(f: RealFunction, x: number, value: number, firstStep: number, nature: 'maximum' | 'minimum', noise: number): boolean {
  // A difference has to stand clear of what rounding can do here.
  const slack = slackAt(value) + noise;
  const widest = Math.min(WIDEST_STEP * Math.max(1, Math.abs(x)), farthestStep(x));
  // Not wider than 1e-9 to begin with: the step the gradient passed at can itself cross an asymptote 3e-7 away.
  let step = Math.min(firstStep, 1e-9 * Math.max(1, Math.abs(x)));
  const differs = (other: number): boolean => Math.abs(other - value) > slack;
  while (step * 2 <= widest && !(differs(f(x - step)) && differs(f(x + step)))) step *= 2;
  const isBeyond = (other: number): boolean => (nature === 'maximum' ? other > value + slack : other < value - slack);
  return !isBeyond(f(x - step)) && !isBeyond(f(x + step));
}

const WRONG_HEIGHT = 'is given height';

/** Whether f moves at least as far from one double to the next, beside x, as it is from the height given. */
function isWithinOneDouble(f: RealFunction, x: number, height: number): boolean {
  const value = f(x);
  const spacing = Math.abs(x) * Number.EPSILON;
  return Math.max(Math.abs(f(x - spacing) - value), Math.abs(f(x + spacing) - value)) >= Math.abs(height - value);
}

function faultInTurningPoint(f: RealFunction, point: Extract<Feature, { kind: 'turning-point' }>, noise = 0): string | null {
  const { x, y, nature } = point;
  const size = sizeNearby(f, x);
  const value = f(x);
  if (!(Math.abs(y - value) <= 1e-6 * Math.max(1, Math.abs(value)))) return `${WRONG_HEIGHT} ${y}, but f is ${value}`;
  const gradients: number[] = [];
  // Near 0, shares of x large enough to work a gradient out with, since the steps as large as x are left out.
  const steps = [...GRADIENT_STEPS.flatMap((share) => [share * Math.max(1, Math.abs(x)), share * Math.abs(x)]), 1e-3 * Math.abs(x), 1e-4 * Math.abs(x)]
    .filter((step) => step > 0 && step <= farthestStep(x));
  for (const step of steps) {
    const [before, after] = [f(x - step), f(x + step)];
    const gradient = (after - before) / (2 * step);
    gradients.push(gradient);
    if (!(Math.abs(gradient) <= 1e-4 * size)) continue;
    return isOfNature(f, x, value, step, nature, noise) ? null : `is called a ${nature} and is not one`;
  }
  if (turnsAt(f, x, nature) || turnsBetweenDoubles(f, x, nature)) return null;
  return `has gradient ${gradients.join(', then ')} over smaller and smaller steps, where f nearby is ${size}`;
}

function typedCurve(typed: string): RealFunction {
  const result = parseStatement(typed);
  assert.ok(result.ok && result.statement.kind === 'cartesian', `${typed} should be understood`);
  return compile(result.statement.body, 'x', {});
}

test('property 5, the judge of roots: a jump or a gap is refused and a steep root is accepted', () => {
  const jumps: readonly (readonly [string, number])[] = [
    ['x + |x|/x', 0], ['x + |x|/x', 1e-15], ['|x|/x', 0], ['|x|/x', 1e-15], ['x^2 + x|x - 1|/(x - 1)', 1], ['cot^-1(1/x) - 1', 0], ['cot^-1(1/x) - 1', 1e-15],
  ];
  for (const [typed, x] of jumps) assert.notEqual(faultInRoot(typedCurve(typed), x), null, `${typed} at ${x} is not a root`);
  const roots: readonly (readonly [string, number])[] = [
    ['(cot x)^(1/6)', Math.PI / 2], ['(sin x)^(1/4)', Math.PI], ['cbrt(x - 1)', 1], ['sqrt(x^2 - 2)', Math.SQRT2], ['(x - pi)^(1/7)', Math.PI], ['tan x', Math.PI], ['x^3', 0],
  ];
  for (const [typed, x] of roots) assert.equal(faultInRoot(typedCurve(typed), x), null, `${typed} at ${x} is a root`);
});

test('property 5, the judge of turning points: the wrong nature is refused, however gentle the bend', () => {
  const judged = (typed: string, nature: 'maximum' | 'minimum'): string | null => {
    const f = typedCurve(typed);
    return faultInTurningPoint(f, { kind: 'turning-point', x: 0, y: f(0), nature });
  };
  for (const [typed, nature] of [['x^2', 'maximum'], ['cos x', 'minimum'], ['x^3', 'maximum'], ['x^3', 'minimum']] as const) {
    assert.notEqual(judged(typed, nature), null, `${typed} has no ${nature} at 0`);
  }
  for (const [typed, nature] of [['x^2', 'minimum'], ['cos x', 'maximum'], ['x^6', 'minimum']] as const) assert.equal(judged(typed, nature), null, `${typed} has a ${nature} at 0`);
});

test('property 5: roots give f close to 0 and turning points have gradient close to 0 (250 of the 2,000)', (context) => {
  const failures: Failure[] = [];
  let checkedCount = 0;
  let rootCount = 0;
  let turningCount = 0;
  let excusedCount = 0;
  for (const one of corpus().filter((each) => each.index % 16 < 2)) {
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
        // How far rounding can move f here: coth x is 1 + 1.1e-8 at 9.5, and keeps eight figures of the 1.1e-8.
        const { lowest, highest } = spreadAt(curve, 'x', feature.x, one.parameters);
        fault = faultInTurningPoint(f, feature, highest > lowest ? highest - lowest : 0);
        // The true height can be one that no double reaches: log(sin(tanh^-1 x)) has a maximum of 0 at 1.9e-15 short of
        // -1, where one double to the next moves f by more than the 8e-5 that the nearest is out by.
        if (fault !== null && fault.startsWith(WRONG_HEIGHT) && isWithinOneDouble(f, feature.x, feature.y)) {
          fault = null;
          excusedCount += 1;
        }
        turningCount += 1;
      } else continue;
      judged += 1;
      if (fault === null) continue;
      const isKnownKind = feature.kind === 'turning-point' && Number.isNaN(feature.y) && oscillatesWithoutEnd(curve);
      failures.push({ input: show(one.expr), message: describeFailure(one, `the ${feature.kind} ${fault}`, feature.x), isKnownKind });
    }
    if (judged > 0) checkedCount += 1;
  }
  context.diagnostic(`checked ${checkedCount} expressions: ${rootCount} roots, ${turningCount} turning points, ${excusedCount} features put down to rounding`);
  assertOnlyKnownFaults(failures, KNOWN_FAULTS);
  assert.ok(checkedCount >= 90, `only ${checkedCount} expressions had a root or turning point`);
  assert.ok(rootCount >= 130, `only ${rootCount} roots`);
  assert.ok(turningCount >= 90, `only ${turningCount} turning points`);
  assert.ok(excusedCount <= 0.03 * rootCount, `${excusedCount} features put down to rounding`);
});
