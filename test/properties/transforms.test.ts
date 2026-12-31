// Test plan section 3, property 8: a step followed by its opposite gives the original curve. |f(x)| and f(|x|) lose half
// the curve and have no opposite, so they are not part of this.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile } from '../../src/core/evaluate.ts';
import { applySteps, movePoint } from '../../src/core/transform.ts';
import type { Expr, RealFunction, TransformStep } from '../../src/core/types.ts';
import { CASE_COUNT, corpus, type Case } from './generator.ts';
import { randomFor, type Random } from './random.ts';
import { KNOWN_FAULTS } from './known-faults.ts';
import { assertOnlyKnownFaults, couldBe, describeFailure, expanded, show, spreadAt, type Failure } from './support.ts';

const TOLERANCE = 1e-9;
/** More points than this excused as a number too large to hold would hide a fault. */
const MOST_OVERFLOWED = 40;

/** Shifts as typed or dragged: whole, simple decimals, multiples of pi, and anything. */
function distance(random: Random): number {
  return random.pick([0, 1, -2, 3, 0.1, -0.7, 2.5, Math.PI / 6, -Math.PI, Math.E, 100, random.between(-5, 5)]);
}

const factor = (random: Random): number => random.pick([2, 0.5, -1, -3, 3, 1 / 3, 0.37, 1.5, 1000, 0.001]);

interface Pair { readonly step: TransformStep; readonly opposite: TransformStep }

function randomPair(random: Random): Pair {
  switch (random.below(6)) {
    case 0: {
      const [right, up] = [distance(random), distance(random)];
      return { step: { kind: 'translate', right, up }, opposite: { kind: 'translate', right: -right, up: -up } };
    }
    case 1: {
      const by = factor(random);
      return { step: { kind: 'stretch-x', factor: by }, opposite: { kind: 'stretch-x', factor: 1 / by } };
    }
    case 2: {
      const by = factor(random);
      return { step: { kind: 'stretch-y', factor: by }, opposite: { kind: 'stretch-y', factor: 1 / by } };
    }
    case 3: return { step: { kind: 'reflect-in-x-axis' }, opposite: { kind: 'reflect-in-x-axis' } };
    case 4: return { step: { kind: 'reflect-in-y-axis' }, opposite: { kind: 'reflect-in-y-axis' } };
    default: return { step: { kind: 'reciprocal' }, opposite: { kind: 'reciprocal' } };
  }
}

/** How far, and how large, the numbers in the steps are: rounding grows with them. */
const sizeOfShift = (pairs: readonly Pair[], side: 'right' | 'up'): number =>
  pairs.reduce((total, { step }) => total + (step.kind === 'translate' ? Math.abs(step[side]) : 0), 0);

/**
 * The steps done one after another in the test's own arithmetic. It should come back to the original, and where it does
 * not, that is what the computer's numbers do with these steps and no fault of the app: (1/y - 3) + 3 loses six figures
 * of a y in the thousand millions, and 1/(1/y) has no value at y = 0.
 */
function byHand(f: RealFunction, steps: readonly TransformStep[]): RealFunction {
  return steps.reduce<RealFunction>((current, step) => {
    switch (step.kind) {
      case 'translate': return (x) => current(x - step.right) + step.up;
      case 'stretch-x': return (x) => current(x / step.factor);
      case 'stretch-y': return (x) => step.factor * current(x);
      case 'reflect-in-x-axis': return (x) => -current(x);
      case 'reflect-in-y-axis': return (x) => current(-x);
      case 'reciprocal': return (x) => {
        const value = 1 / current(x);
        return Number.isFinite(value) ? value : NaN;
      };
      case 'modulus-of-output':
      case 'modulus-of-input': throw new Error('these have no opposite');
      default: {
        const unreachable: never = step;
        return unreachable;
      }
    }
  }, f);
}

/** The same for one point, as the tool moves it. */
function movedByHand(start: { x: number; y: number }, steps: readonly TransformStep[]): { x: number; y: number } {
  return steps.reduce(({ x, y }, step) => ({
    x: step.kind === 'translate' ? x + step.right : step.kind === 'stretch-x' ? x * step.factor : step.kind === 'reflect-in-y-axis' ? -x : x,
    y: step.kind === 'translate' ? y + step.up : step.kind === 'stretch-y' ? y * step.factor : step.kind === 'reflect-in-x-axis' ? -y : step.kind === 'reciprocal' ? 1 / y : y,
  }), start);
}

/**
 * Whether a reciprocal in the steps meets 0 at this height. 1/(1/y) has no value at y = 0, so the point is really lost,
 * whether or not the computer's own working lands exactly on 0.
 */
function isLostToReciprocal(height: number, steps: readonly TransformStep[], shiftSize: number): boolean {
  return steps.some((step, position) =>
    step.kind === 'reciprocal' && Math.abs(movedByHand({ x: 0, y: height }, steps.slice(0, position)).y) <= 1e-12 * Math.max(1, shiftSize));
}

interface Outcome { readonly problem: { readonly point: number; readonly what: string } | null; readonly judged: number; readonly excused: number; readonly overflowed: number }

/** How far either side of a point, in nudges, to look at how fast the curve is moving there. */
const NEARBY = [-4, -1, -0.25, 0.25, 1, 4];

/**
 * Whether the hand-worked curve itself moves by more than is allowed over the rounding of a shift, as at an end of sin^-1
 * or beside (x + 9)/x at 0, and the value got is one it passes through there. A filled hole is not excused: the curve
 * does not move beside a hole, and a value far from those nearby is not excused either.
 */
function isWithinRoundingOfShift(target: RealFunction, point: number, nudge: number, got: number): boolean {
  const nearby = NEARBY.map((share) => target(point + share * nudge)).filter((value) => !Number.isNaN(value));
  if (Number.isNaN(got) || nearby.length === 0) return false;
  const [lowest, highest] = [Math.min(...nearby), Math.max(...nearby)];
  const width = highest - lowest;
  return width > TOLERANCE * Math.max(1, Math.abs(got)) && got >= lowest - width && got <= highest + width;
}

/** A value of 1/f this large comes from an f that is 0 but for rounding. */
const RECIPROCAL_OF_ROUNDING = 1e12;

function compare(one: Case, original: Expr, returned: Expr, pairs: readonly Pair[], steps: readonly TransformStep[], isRoundTrip: boolean): Outcome {
  const before: RealFunction = compile(original, one.variable, one.parameters);
  const after = compile(returned, one.variable, one.parameters);
  const stepped = byHand(before, steps);
  // After the steps and their opposites the curve should be the original; after a step alone, what byHand makes of it.
  const target = isRoundTrip ? before : stepped;
  const upSize = sizeOfShift(pairs, 'up');
  const rightSize = sizeOfShift(pairs, 'right');
  let judged = 0;
  let excused = 0;
  let overflowed = 0;
  for (const point of one.points) {
    const expected = target(point);
    const got = after(point);
    // Adding a large number and taking it away again loses that many figures.
    const isMatch = (first: number): boolean =>
      Number.isNaN(first) ? Number.isNaN(got) : Math.abs(got - first) <= TOLERANCE * Math.max(1, Math.abs(first), upSize);
    if (isMatch(expected) || (isRoundTrip && Number.isNaN(got) && isLostToReciprocal(expected, steps, upSize))) {
      judged += 1;
      continue;
    }
    // Shifting x and shifting it back moves it by rounding, which matters at the end of a domain: sqrt x at 0.
    const nudge = 4 * Number.EPSILON * (Math.abs(point) + rightSize);
    const spread = spreadAt(original, one.variable, point, one.parameters);
    // 1/f alone, where f is exactly 0 by hand and the tidied curve is 1 over something within rounding of 0.
    const isReciprocalOfRounding = !isRoundTrip && steps.every((step) => step.kind === 'reciprocal') && before(point) === 0 && Math.abs(got) >= RECIPROCAL_OF_ROUNDING;
    // A step alone, at the very end of a curve: the changed curve, nudged, sometimes has no value there and sometimes
    // the value expected, as cos^-1(u/u) does where tidying has rewritten u/u so that it can come to more than 1.
    const changedSpread = !isRoundTrip && Number.isNaN(got) ? spreadAt(returned, one.variable, point, one.parameters) : null;
    const isEndOfCurve = changedSpread !== null && changedSpread.sometimesMissing && Math.abs(changedSpread.lowest - expected) <= 1e-6 * Math.max(1, Math.abs(expected));
    const isRounding = isEndOfCurve || isReciprocalOfRounding || (rightSize > 0 && isWithinRoundingOfShift(target, point, nudge, got)) || isMatch(stepped(point)) || [point - nudge, point + nudge].some((near) => isMatch(target(near)) || isMatch(stepped(near)))
      || (isRoundTrip && couldBe(got, spread, TOLERANCE))
      // A step alone: how far rounding moves what was written, carried through the same steps.
      || (!isRoundTrip && couldBe(expected, spreadAt(returned, one.variable, point, one.parameters), TOLERANCE));
    if (isRounding) excused += 1;
    else if ((Number.isNaN(got) || Number.isNaN(expected)) && spread.overflows) overflowed += 1;
    else return { problem: { point, what: `was ${expected}, came back as ${got}` }, judged, excused, overflowed };
  }
  return { problem: null, judged, excused, overflowed };
}

test('property 8: a step, or three, followed by the opposite gives the original curve (all 2,000)', (context) => {
  const failures: Failure[] = [];
  let checkedCount = 0;
  let judgedPoints = 0;
  let excusedPoints = 0;
  let movedCount = 0;
  let singleCount = 0;
  let overflowedPoints = 0;
  for (const one of corpus()) {
    if (one.variable !== 'x') continue;
    const original = expanded(one);
    if (original === null) continue;
    const random = randomFor('steps', one.index);
    // Mostly one step at a time, as the property says; every 4th time three, undone in reverse order.
    const pairs = Array.from({ length: one.index % 4 === 0 ? 3 : 1 }, () => randomPair(random));
    const steps = [...pairs.map(({ step }) => step), ...pairs.map(({ opposite }) => opposite).reverse()];
    // All in one list (as a link holds them) or one applySteps after another.
    const changed = one.index % 3 === 0 ? steps.reduce((expr, step) => applySteps(expr, [step]), one.expr) : applySteps(one.expr, steps);
    const returned = expanded(one, changed);
    if (returned === null) continue;
    let { problem, judged, excused, overflowed } = compare(one, original, returned, pairs, steps, true);
    // A step and its opposite would both be wrong in the same way, so the first step is also checked by itself.
    const [first] = pairs;
    assert.ok(first !== undefined);
    const alone = expanded(one, applySteps(one.expr, [first.step]));
    if (problem === null && alone !== null) {
      const single = compare(one, original, alone, [first], [first.step], false);
      if (single.problem !== null) problem = { point: single.problem.point, what: `after ${JSON.stringify(first.step)} alone, by hand ${single.problem.what}` };
      singleCount += single.judged;
      excused += single.excused;
      overflowed += single.overflowed;
    }
    checkedCount += 1;
    judgedPoints += judged;
    excusedPoints += excused;
    overflowedPoints += overflowed;
    if (problem !== null) {
      const what = `after ${JSON.stringify(steps)} it is ${show(changed)}, which ${problem.what}`;
      failures.push({ input: show(one.expr), message: describeFailure(one, what, problem.point) });
    }
    // The same for the points the tool moves about.
    const f = compile(original, 'x', one.parameters);
    for (const x of one.points) {
      const start = { x, y: f(x) };
      if (Number.isNaN(start.y)) continue;
      const end = steps.reduce<ReturnType<typeof movePoint>>((point, step) => (point === null ? null : movePoint(point, step)), start);
      // A root has no image under the reciprocal. Nothing else may lose a point.
      if (end === null) {
        if (steps.some((step) => step.kind === 'reciprocal')) continue;
        failures.push({ input: show(one.expr), message: describeFailure(one, `movePoint by ${JSON.stringify(steps)} loses (${start.x}, ${start.y})`, x) });
        break;
      }
      movedCount += 1;
      const scale = TOLERANCE * Math.max(1, Math.abs(start.x), Math.abs(start.y), sizeOfShift(pairs, 'right'), sizeOfShift(pairs, 'up'));
      const hand = movedByHand(start, steps);
      const isNear = (to: { x: number; y: number }): boolean => Math.abs(end.x - to.x) <= scale && Math.abs(end.y - to.y) <= scale;
      const [firstStep] = steps;
      const movedOnce = firstStep === undefined ? null : movePoint(start, firstStep);
      if (firstStep !== undefined && movedOnce === null && firstStep.kind !== 'reciprocal') {
        failures.push({ input: show(one.expr), message: describeFailure(one, `movePoint by ${JSON.stringify(firstStep)} loses (${start.x}, ${start.y})`, x) });
        break;
      }
      if (firstStep !== undefined && movedOnce !== null) {
        const once = movedByHand(start, [firstStep]);
        const slack = TOLERANCE * Math.max(1, Math.abs(once.x), Math.abs(once.y));
        if (!(Math.abs(movedOnce.x - once.x) <= slack && Math.abs(movedOnce.y - once.y) <= slack)) {
          failures.push({ input: show(one.expr), message: describeFailure(one, `movePoint by ${JSON.stringify(firstStep)} takes (${start.x}, ${start.y}) to (${movedOnce.x}, ${movedOnce.y})`, x) });
          break;
        }
      }
      if (isNear(start) || isNear(hand)) continue;
      failures.push({ input: show(one.expr), message: describeFailure(one, `movePoint by ${JSON.stringify(steps)} takes (${start.x}, ${start.y}) to (${end.x}, ${end.y})`, x) });
      break;
    }
  }
  context.diagnostic(`checked ${checkedCount} expressions at ${judgedPoints} points, ${movedCount} points moved, ${singleCount} points after one step alone, ${excusedPoints} points excused as rounding, ${overflowedPoints} as too large to hold`);
  assert.ok(overflowedPoints <= MOST_OVERFLOWED, `${overflowedPoints} points put down to numbers too large to hold`);
  assertOnlyKnownFaults(failures, KNOWN_FAULTS);
  assert.ok(checkedCount >= 0.9 * CASE_COUNT, `only ${checkedCount} checked`);
  assert.ok(judgedPoints >= 18 * 0.9 * CASE_COUNT, `only ${judgedPoints} points judged`);
  assert.ok(movedCount >= 10 * CASE_COUNT, `only ${movedCount} points moved`);
  assert.ok(singleCount >= 18 * 0.9 * CASE_COUNT, `only ${singleCount} points after one step`);
  assert.ok(excusedPoints <= 0.01 * judgedPoints, `${excusedPoints} points put down to rounding`);
});
