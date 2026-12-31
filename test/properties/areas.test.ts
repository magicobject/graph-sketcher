// Test plan section 3, property 6: areas add up (a to b plus b to c is a to c) and integral = above - below. Checked
// against the areas themselves and against a simple separate quadrature of the compiled values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile } from '../../src/core/evaluate.ts';
import { areaUnderCurve, runningTotal } from '../../src/core/integrate.ts';
import type { AreaResult, RealFunction } from '../../src/core/types.ts';
import { corpus } from './generator.ts';
import { randomFor } from './random.ts';
import { assertOnlyKnownFaults, describeFailure, expanded, show, type Failure } from './support.ts';

/** Spec 2.8: the app refuses rather than give an area out by more than 1e-7 of the total. Three areas are compared. */
const ADDITIVE_TOLERANCE = 3e-7;
/** The separate quadrature is believed only when two resolutions agree to this, and is then compared ten times looser. */
const SETTLED = 1e-8;
const QUADRATURE_TOLERANCE = 3e-7;
/** For areas that are nothing but rounding. */
const LEAST_DIFFERENCE = 1e-9;

/** Gauss-Legendre with five points on [-1, 1]. */
const NODES = [-0.906179845938664, -0.5384693101056831, 0, 0.5384693101056831, 0.906179845938664];
const WEIGHTS = [0.23692688505618908, 0.47862867049936647, 0.5688888888888889, 0.47862867049936647, 0.23692688505618908];

function panel(f: RealFunction, from: number, to: number): number {
  const [middle, half] = [(from + to) / 2, (to - from) / 2];
  return NODES.reduce((total, node, index) => total + (WEIGHTS[index] ?? 0) * f(middle + half * node), 0) * half;
}

/** Where the sampled curve changes sign, closed in on by halving. */
function signChanges(f: RealFunction, from: number, to: number): readonly number[] {
  const changes: number[] = [];
  const steps = 400;
  for (let step = 0; step < steps; step += 1) {
    let low = from + ((to - from) * step) / steps;
    let high = from + ((to - from) * (step + 1)) / steps;
    const startsBelow = f(low) < 0;
    if (startsBelow === f(high) < 0) continue;
    for (let halving = 0; halving < 60; halving += 1) {
      const middle = (low + high) / 2;
      if (f(middle) < 0 === startsBelow) low = middle;
      else high = middle;
    }
    changes.push((low + high) / 2);
  }
  return changes;
}

interface Areas { readonly above: number; readonly below: number }

function quadrature(f: RealFunction, edges: readonly number[], panels: number): Areas {
  let above = 0;
  let below = 0;
  for (let part = 1; part < edges.length; part += 1) {
    const from = edges[part - 1] ?? 0;
    const width = ((edges[part] ?? 0) - from) / panels;
    let total = 0;
    for (let index = 0; index < panels; index += 1) total += panel(f, from + index * width, from + (index + 1) * width);
    if (total > 0) above += total;
    else below -= total;
  }
  return { above, below };
}

/** The areas above and below, or null where this simple method does not settle (a steep end, a jump, a narrow peak). */
function separateAreas(f: RealFunction, from: number, to: number): Areas | null {
  const edges = [from, ...signChanges(f, from, to), to];
  if (edges.length > 40) return null;
  const coarse = quadrature(f, edges, 40);
  const fine = quadrature(f, edges, 80);
  const size = fine.above + fine.below;
  const isSettled = Math.abs(coarse.above - fine.above) <= SETTLED * size && Math.abs(coarse.below - fine.below) <= SETTLED * size;
  return Number.isFinite(size) && isSettled ? fine : null;
}

type Area = Extract<AreaResult, { ok: true }>;
const PARTS = ['integral', 'above', 'below', 'totalArea'] as const;

/** What is wrong with one area taken by itself, or null. */
function faultInOneArea(area: Area): string | null {
  const slack = 1e-12 * area.totalArea;
  const sizeOf = (side: 'above' | 'below'): number => area.regions.filter((region) => region.side === side).reduce((total, region) => total + region.size, 0);
  if (area.above < 0 || area.below < 0) return `above ${area.above} or below ${area.below} is negative`;
  if (Math.abs(area.integral - (area.above - area.below)) > slack) return `integral ${area.integral} is not above ${area.above} less below ${area.below}`;
  if (Math.abs(area.totalArea - (area.above + area.below)) > slack) return `total ${area.totalArea} is not above plus below`;
  if (Math.abs(sizeOf('above') - area.above) > slack || Math.abs(sizeOf('below') - area.below) > slack) return 'regions do not add to above and below';
  return null;
}

const agrees = (first: number, second: number, scale: number, tolerance: number): boolean => Math.abs(first - second) <= tolerance * scale + LEAST_DIFFERENCE;

/** Three limits in order: whole numbers and simple fractions as a student types them, or any numbers. */
function limitsFor(index: number): readonly [number, number, number] {
  const random = randomFor('limits', index);
  const limit = (): number => (random.chance(0.5) ? (random.below(17) - 8) / 2 : random.between(-5, 5));
  const [first = 0, second = 0, third = 0] = [limit(), limit(), limit()].sort((a, b) => a - b);
  return [first, second, third];
}

test('property 6: areas add up and integral = above - below (600 of the 2,000)', (context) => {
  const failures: Failure[] = [];
  let addedCount = 0;
  let comparedCount = 0;
  let totalsCount = 0;
  let refusedCount = 0;
  for (const one of corpus().filter((each) => each.index % 10 < 3)) {
    const curve = expanded(one);
    if (curve === null || one.variable !== 'x') continue;
    const [a, b, c] = limitsFor(one.index);
    const f = compile(curve, 'x', one.parameters);
    const fail = (what: string): void => {
      failures.push({ input: show(one.expr), message: describeFailure(one, `from ${a} by ${b} to ${c}: ${what}`) });
    };
    const left = areaUnderCurve(curve, one.parameters, a, b);
    const right = areaUnderCurve(curve, one.parameters, b, c);
    const whole = areaUnderCurve(curve, one.parameters, a, c);
    for (const area of [left, right, whole]) {
      const fault = area.ok ? faultInOneArea(area) : null;
      if (fault !== null) fail(fault);
    }
    if (!whole.ok) {
      refusedCount += 1;
      // Both halves have an area, so the whole has one: only doubt about accuracy may say otherwise.
      if (left.ok && right.ok && whole.reason !== 'not-accurate-enough') fail(`refused as ${whole.reason} though both halves have areas`);
      continue;
    }
    for (const half of [left, right]) if (!half.ok && half.reason !== 'not-accurate-enough') fail(`a half is refused as ${half.reason} though the whole has an area`);
    if (left.ok && right.ok && a < b && b < c) {
      addedCount += 1;
      for (const part of PARTS) {
        if (!agrees(left[part] + right[part], whole[part], whole.totalArea, ADDITIVE_TOLERANCE)) fail(`${part}: ${left[part]} + ${right[part]} is not ${whole[part]}`);
      }
    }
    if (a === c) continue;
    const separate = separateAreas(f, a, c);
    if (separate === null) continue;
    comparedCount += 1;
    for (const part of ['above', 'below'] as const) {
      if (!agrees(whole[part], separate[part], whole.totalArea, QUADRATURE_TOLERANCE)) fail(`${part} is ${whole[part]}, by the separate quadrature ${separate[part]}`);
    }
    // The running total at 20 places, against the same quadrature taken a step at a time.
    const totals = runningTotal(curve, one.parameters, a, c, 20);
    if (totals === null) {
      fail('there is an area but no running total');
      continue;
    }
    let expected = 0;
    let from = a;
    for (const { x, y } of totals) {
      if (x > from) {
        const step = separateAreas(f, from, x);
        if (step === null) break;
        expected += step.above - step.below;
        from = x;
      }
      totalsCount += 1;
      if (!agrees(y, expected, whole.totalArea, QUADRATURE_TOLERANCE)) {
        fail(`running total at ${x} is ${y}, by the separate quadrature ${expected}`);
        break;
      }
    }
  }
  context.diagnostic(`added up ${addedCount}, against quadrature ${comparedCount}, running totals ${totalsCount}, whole range refused ${refusedCount}`);
  assert.ok(addedCount >= 300, `only ${addedCount} areas added up`);
  assert.ok(comparedCount >= 250, `only ${comparedCount} compared with the separate quadrature`);
  assert.ok(totalsCount >= 5000, `only ${totalsCount} running totals checked`);
  assertOnlyKnownFaults(failures);
});
