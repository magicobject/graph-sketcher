// Test plan section 3, property 6: areas add up (a to b plus b to c is a to c) and integral = above - below. Checked
// against the areas themselves and against a simple separate quadrature of the compiled values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile } from '../../src/core/evaluate.ts';
import { areaUnderCurve, runningTotal } from '../../src/core/integrate.ts';
import type { AreaResult, RealFunction } from '../../src/core/types.ts';
import { corpus } from './generator.ts';
import { randomFor } from './random.ts';
import { assertOnlyKnownFaults, couldBe, describeFailure, expanded, show, spreadAt, type Failure } from './support.ts';

/** Spec 2.8: the app refuses rather than give an area out by more than 1e-7 of the total. Three areas are compared. */
const ADDITIVE_TOLERANCE = 3e-7;
/** A panel of the separate quadrature is settled when halving it moves it by less than this share of the area. */
const SETTLED = 1e-10;
const QUADRATURE_TOLERANCE = 3e-7;
/** For areas that are nothing but rounding. */
const LEAST_DIFFERENCE = 1e-9;

/**
 * Gauss-Lobatto with five points on [-1, 1]: it looks at both ends, so a corner just inside a panel is seen, as it is
 * not by a rule with no points there. The ends are taken a hair inside, where a curve with a hole at one still has values.
 */
const ALMOST_END = 1 - 1e-9;
const NODES = [-ALMOST_END, -Math.sqrt(3 / 7), 0, Math.sqrt(3 / 7), ALMOST_END];
const WEIGHTS = [1 / 10, 49 / 90, 32 / 45, 49 / 90, 1 / 10];

function panel(f: RealFunction, from: number, to: number): number {
  const [middle, half] = [(from + to) / 2, (to - from) / 2];
  return NODES.reduce((total, node, index) => total + (WEIGHTS[index] ?? 0) * f(middle + half * node), 0) * half;
}

/** Where the sampled curve changes sign, closed in on by halving. */
function signChanges(f: RealFunction, from: number, to: number, steps = 400): readonly number[] {
  const changes: number[] = [];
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

const STARTING_PANELS = 32;
const MOST_HALVINGS = 30;
const MOST_PANELS = 20_000;
/** Panels are cut a little off centre, so that the same nodes do not fall the same side of a jump every time. */
const CUT_AT = 0.4812;

/**
 * The integral of one part, cutting any panel whose two pieces do not add to it, down to jumps and corners. A fixed
 * number of panels is not enough: two such numbers can agree by chance, as they did for |x| + 3 and for a jump at 0.
 * null where this does not settle.
 */
function adaptive(f: RealFunction, from: number, to: number, allowed: number): number | null {
  let panelsLeft = MOST_PANELS;
  const refine = (low: number, high: number, whole: number, halvings: number): number | null => {
    const cut = low + CUT_AT * (high - low);
    const first = panel(f, low, cut);
    const second = panel(f, cut, high);
    panelsLeft -= 1;
    if (Math.abs(first + second - whole) <= allowed) return first + second;
    if (halvings >= MOST_HALVINGS || panelsLeft <= 0 || !Number.isFinite(first + second)) return null;
    const left = refine(low, cut, first, halvings + 1);
    const right = left === null ? null : refine(cut, high, second, halvings + 1);
    return left === null || right === null ? null : left + right;
  };
  let total = 0;
  for (let index = 0; index < STARTING_PANELS; index += 1) {
    const [low, high] = [from + ((to - from) * index) / STARTING_PANELS, from + ((to - from) * (index + 1)) / STARTING_PANELS];
    const part = refine(low, high, panel(f, low, high), 0);
    if (part === null) return null;
    total += part;
  }
  return total;
}

/** The areas above and below, or null where this simple method does not settle (a steep end, a narrow peak). */
function separateAreas(f: RealFunction, from: number, to: number, finely = false): Areas | null {
  // Finely: the range is first cut ever smaller towards both ends, where cos(log x) swings at a scale no even sampling
  // sees, and sampled ten times as closely, for two changes of sign as near as those of g''(x^(1/7)) at -1/128 and 0.
  const halvings = finely ? Array.from({ length: 40 }, (_, k) => (to - from) * 2 ** -(k + 1)) : [];
  const cuts = [from, ...halvings.map((part) => from + part).reverse(), ...halvings.map((part) => to - part), to].filter((cut, place, all) => place === 0 || cut > (all[place - 1] ?? cut));
  const edges = [from, ...cuts.slice(1).flatMap((cut, place) => [...signChanges(f, cuts[place] ?? from, cut, finely ? 4000 : 400), cut])];
  if (edges.length > (finely ? 400 : 40)) return null;
  // The size of the whole area, roughly, to say how close is close.
  let roughSize = 0;
  for (let part = 1; part < edges.length; part += 1) roughSize += Math.abs(panel(f, edges[part - 1] ?? 0, edges[part] ?? 0));
  if (!Number.isFinite(roughSize)) return null;
  let above = 0;
  let below = 0;
  for (let part = 1; part < edges.length; part += 1) {
    const total = adaptive(f, edges[part - 1] ?? 0, edges[part] ?? 0, SETTLED * Math.max(roughSize, LEAST_DIFFERENCE));
    if (total === null) return null;
    if (total > 0) above += total;
    else below -= total;
  }
  return { above, below };
}

type Area = Extract<AreaResult, { ok: true }>;
const PARTS = ['integral', 'above', 'below', 'totalArea'] as const;

/** What is wrong with one area taken by itself, or null. */
function faultInOneArea(area: Area, direction: 1 | -1): string | null {
  const slack = 1e-12 * area.totalArea;
  const sizeOf = (side: 'above' | 'below'): number => area.regions.filter((region) => region.side === side).reduce((total, region) => total + region.size, 0);
  if (area.above < 0 || area.below < 0) return `above ${area.above} or below ${area.below} is negative`;
  if (Math.abs(area.integral - direction * (area.above - area.below)) > slack) return `integral ${area.integral} is not above ${area.above} less below ${area.below}`;
  if (Math.abs(area.totalArea - (area.above + area.below)) > slack) return `total ${area.totalArea} is not above plus below`;
  if (Math.abs(sizeOf('above') - area.above) > slack || Math.abs(sizeOf('below') - area.below) > slack) return 'regions do not add to above and below';
  return null;
}

const agrees = (first: number, second: number, scale: number, tolerance: number): boolean => Math.abs(first - second) <= tolerance * scale + LEAST_DIFFERENCE;

/**
 * Three limits in order, up or (every 4th case taken) down: whole numbers and simple fractions as a student types them, or
 * any numbers.
 */
function limitsFor(index: number): readonly [number, number, number] {
  const random = randomFor('limits', index);
  const limit = (): number => (random.chance(0.5) ? (random.below(17) - 8) / 2 : random.between(-5, 5));
  const [first = 0, second = 0, third = 0] = [limit(), limit(), limit()].sort((a, b) => a - b);
  return index % 20 === 0 ? [third, second, first] : [first, second, third];
}

test('property 6: areas add up and integral = above - below (400 of the 2,000)', (context) => {
  const failures: Failure[] = [];
  let addedCount = 0;
  let comparedCount = 0;
  let totalsCount = 0;
  let refusedCount = 0;
  let backwardsCount = 0;
  for (const one of corpus().filter((each) => each.index % 5 === 0)) {
    const curve = expanded(one);
    if (curve === null || one.variable !== 'x') continue;
    const [a, b, c] = limitsFor(one.index);
    // Backwards limits change the sign of the integral and of nothing else.
    const direction = a <= c ? 1 : -1;
    if (direction === -1) backwardsCount += 1;
    const f = compile(curve, 'x', one.parameters);
    const fail = (what: string): void => {
      failures.push({ input: show(one.expr), message: describeFailure(one, `from ${a} by ${b} to ${c}: ${what}`) });
    };
    const left = areaUnderCurve(curve, one.parameters, a, b);
    const right = areaUnderCurve(curve, one.parameters, b, c);
    const whole = areaUnderCurve(curve, one.parameters, a, c);
    for (const area of [left, right, whole]) {
      const fault = area.ok ? faultInOneArea(area, direction) : null;
      if (fault !== null) fail(fault);
    }
    if (!whole.ok) {
      refusedCount += 1;
      // Both halves have an area, so the whole has one: only doubt about accuracy may say otherwise.
      if (left.ok && right.ok && whole.reason !== 'not-accurate-enough') fail(`refused as ${whole.reason} though both halves have areas`);
      continue;
    }
    for (const half of [left, right]) if (!half.ok && half.reason !== 'not-accurate-enough') fail(`a half is refused as ${half.reason} though the whole has an area`);
    if (left.ok && right.ok && a !== b && b !== c) {
      addedCount += 1;
      for (const part of PARTS) {
        if (!agrees(left[part] + right[part], whole[part], whole.totalArea, ADDITIVE_TOLERANCE)) fail(`${part}: ${left[part]} + ${right[part]} is not ${whole[part]}`);
      }
    }
    if (a === c) continue;
    // A curve that is nothing but rounding, as root(sin pi) is, gives a quadrature of its values nothing true to add up.
    const isAllRounding = [0.1, 0.3, 0.5, 0.7, 0.9].every((share) => couldBe(0, spreadAt(curve, 'x', a + (c - a) * share, one.parameters), 0));
    if (isAllRounding) continue;
    // A disagreement is believed only when a much finer look (which can also fail to settle) still disagrees.
    const [low, high] = [Math.min(a, c), Math.max(a, c)];
    const isAsGiven = (areas: Areas): boolean => (['above', 'below'] as const).every((part) => agrees(whole[part], areas[part], whole.totalArea, QUADRATURE_TOLERANCE));
    const rough = separateAreas(f, low, high);
    const separate = rough !== null && isAsGiven(rough) ? rough : separateAreas(f, low, high, true);
    if (separate === null) continue;
    comparedCount += 1;
    for (const part of ['above', 'below'] as const) {
      if (!agrees(whole[part], separate[part], whole.totalArea, QUADRATURE_TOLERANCE)) fail(`${part} is ${whole[part]}, by the separate quadrature ${separate[part]}`);
    }
    const signed = direction * (separate.above - separate.below);
    if (!agrees(whole.integral, signed, whole.totalArea, QUADRATURE_TOLERANCE)) fail(`integral is ${whole.integral}, by the separate quadrature ${signed}`);
    // The running total at 20 places, against the same quadrature taken a step at a time.
    const totals = runningTotal(curve, one.parameters, a, c, 20);
    if (totals === null) {
      fail('there is an area but no running total');
      continue;
    }
    const isFine = separate !== rough;
    let expected = 0;
    let from = a;
    for (const { x, y } of totals) {
      if (x !== from) {
        const step = separateAreas(f, Math.min(from, x), Math.max(from, x), isFine);
        if (step === null) break;
        expected += direction * (step.above - step.below);
        from = x;
      }
      totalsCount += 1;
      if (agrees(y, expected, whole.totalArea, QUADRATURE_TOLERANCE)) continue;
      // Looked at again from the start, finely.
      const again = x === a ? null : separateAreas(f, Math.min(a, x), Math.max(a, x), true);
      if (again !== null && agrees(y, direction * (again.above - again.below), whole.totalArea, QUADRATURE_TOLERANCE)) {
        expected = direction * (again.above - again.below);
        continue;
      }
      if (again !== null) fail(`running total at ${x} is ${y}, by the separate quadrature ${direction * (again.above - again.below)}`);
      break;
    }
  }
  context.diagnostic(`added up ${addedCount}, against quadrature ${comparedCount}, running totals ${totalsCount}, whole range refused ${refusedCount}, limits backwards ${backwardsCount}`);
  assertOnlyKnownFaults(failures);
  assert.ok(backwardsCount >= 80, `only ${backwardsCount} with limits backwards`);
  assert.ok(addedCount >= 180, `only ${addedCount} areas added up`);
  assert.ok(comparedCount >= 160, `only ${comparedCount} compared with the separate quadrature`);
  assert.ok(totalsCount >= 3000, `only ${totalsCount} running totals checked`);
});
