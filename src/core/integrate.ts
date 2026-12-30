// Areas between a curve and the x-axis (spec 2.8). A range is checked first, then cut where the curve breaks or crosses
// the axis, and each part is integrated. A refusal is better than a number that might be wrong.
import { canSearchAllOf, isInRange, scanForZeros } from './find-zeros-scan.ts';
import { heightAtEdge, type Edge } from './integrate-heights.ts';
import { integrate, isBeyond, sortedWithin, type Part, type Plan } from './integrate-parts.ts';
import { sumOf } from './integrate-quadrature.ts';
import { substituteParameters } from './references.ts';
import { readerOf } from './trouble-spots-reading.ts';
import { surveyOf, type ValuedStretch } from './trouble-spots-survey.ts';
import type { AreaRefusal, AreaRegion, AreaResult, Expr, ParameterValues, Point, StripEstimate } from './types.ts';

/** A verdict on the trapezium rule is 'equal' within this share of the area. */
const EQUAL_SHARE = 1e-9;
/** Regions on the same side that are this close, as a share of the range, are one: what is between them is rounding. */
const SEAM_SHARE = 1e-7;
const MOST_STRIPS = 100;
/** A height at the edge of a strip may be out by this share of the average height, or by this much if that is more. */
const HEIGHT_SHARE = 1e-7;
const LEAST_HEIGHT_ERROR = 1e-12;
/** The most work the search for crossings may be, in additions, as for the labelled features. */
const SEARCH_WORK = 20_000_000;

interface Refusal { readonly reason: AreaRefusal; readonly at: number | null }

const isRefusal = (found: object): found is Refusal => 'reason' in found;

const refusal = (reason: AreaRefusal, at: number | null = null): Refusal => ({ reason, at });

// ---------- Is there an area, and where to cut? ----------

/** Where the first stretch with no value starts, or null if the whole range has values but for single points. */
function startOfGap(stretches: readonly ValuedStretch[], from: number, to: number): number | null {
  let reached = from;
  for (const stretch of stretches) {
    // The survey looks a little beyond the range.
    const [start, end] = [Math.max(stretch.from, from), Math.min(stretch.to, to)];
    if (start >= end) continue;
    if (isBeyond(start, reached)) return reached;
    reached = Math.max(reached, end);
  }
  return isBeyond(to, reached) ? reached : null;
}

/**
 * Of several reasons to refuse, the one to report: a survey that is not complete first, as anything may be missing from
 * it, then the one furthest left, with an asymptote before a gap at the same place.
 */
function furthestLeft(refusals: readonly [Refusal, ...Refusal[]]): Refusal {
  const unplaced = refusals.find(({ at }) => at === null);
  if (unplaced !== undefined) return unplaced;
  const leftmostAt = Math.min(...refusals.map(({ at }) => at ?? Infinity));
  const there = refusals.filter(({ at }) => at !== null && !isBeyond(at, leftmostAt));
  return there.find(({ reason }) => reason === 'asymptote-in-range') ?? there[0] ?? refusals[0];
}

/** Spec 2.8 step 2 for one curve: its survey, and every reason it gives to refuse. */
function examine(expr: Expr, parameters: ParameterValues, from: number, to: number, derivativesWanted: number) {
  const range = { from, to, includesFrom: true, includesTo: true };
  const survey = surveyOf(expr, parameters, range, derivativesWanted);
  const curve = survey?.levels[0];
  // null: a curve that still names another.
  if (survey === null || curve === undefined || !survey.isComplete || !canSearchAllOf(range)) {
    return { isExamined: false, refusals: [refusal('not-accurate-enough')] } as const;
  }
  const spots = survey.spots.filter(({ x }) => isInRange(x, range));
  const asymptoteAt = spots.find((spot) => spot.kind === 'asymptote')?.x;
  const gapAt = startOfGap(survey.valued, from, to);
  const refusals = [
    ...(asymptoteAt === undefined ? [] : [refusal('asymptote-in-range', asymptoteAt)]),
    ...(gapAt === null ? [] : [refusal('undefined-in-range', gapAt)]),
  ];
  return { isExamined: true, refusals, survey, curve, spots } as const;
}

/**
 * Checks the range and finds where to cut the curve. The survey and the search are the ones the labelled features come
 * from (spec 2.5). alsoChecked are curves that must have an area there too, as the two have that expr is the difference of.
 */
function planFor(expr: Expr, parameters: ParameterValues, from: number, to: number, alsoChecked: readonly Expr[] = []): Plan | Refusal {
  const examined = examine(expr, parameters, from, to, 2);
  // Only the breaks of the others matter, so one derivative is enough for them.
  const [first, ...others] = [...examined.refusals, ...alsoChecked.flatMap((other) => examine(other, parameters, from, to, 1).refusals)];
  if (first !== undefined) return furthestLeft([first, ...others]);
  if (!examined.isExamined) return refusal('not-accurate-enough');
  const { survey, curve, spots } = examined;

  // Without the gradient the search cannot follow the curve.
  if (survey.levels.length < 2 && survey.isGivenUp) return refusal('not-accurate-enough');
  const scan = scanForZeros(survey.levels, survey.from, survey.to, survey.cuts, SEARCH_WORK);
  if (!scan.isComplete) return refusal('not-accurate-enough');
  const zerosOf = (order: number) => scan.stretches.flatMap((stretch) => stretch.levels[order]?.zeros ?? []);
  const crossings = zerosOf(0).filter((zero) => zero.changesSign).map((zero) => zero.x);
  const breaks = spots.map((spot) => spot.x);
  return {
    f: curve.valueAt,
    errorAt: (x) => {
      const { error } = curve.read(x, 0);
      // Right at the end of a domain the reading cannot tell whether there is a value, which says nothing about rounding.
      return Number.isFinite(error) ? error : 0;
    },
    edges: sortedWithin([...breaks, ...crossings], from, to),
    turningPoints: [...zerosOf(1), ...zerosOf(2)].map((zero) => zero.x),
  };
}

// ---------- The answers ----------

/** Neighbouring parts on the same side join into one region. */
function regionsOf(parts: readonly Part[], seam: number): readonly AreaRegion[] {
  const regions: AreaRegion[] = [];
  for (const { from, to, pieces } of parts) {
    const integral = sumOf(pieces, (piece) => piece.integral);
    if (integral === 0) continue;
    const side = integral > 0 ? 'above' : 'below';
    const last = regions.at(-1);
    if (last !== undefined && last.side === side && from - last.to <= seam) regions[regions.length - 1] = { from: last.from, to, side, size: last.size + Math.abs(integral) };
    else regions.push({ from, to, side, size: Math.abs(integral) });
  }
  return regions;
}

function refusedResult({ reason, at }: Refusal): AreaResult {
  return { ok: false, reason, at };
}

function areaResult(regions: readonly AreaRegion[], isBackwards: boolean): AreaResult {
  const above = sumOf(regions.filter((region) => region.side === 'above'), (region) => region.size);
  const below = sumOf(regions.filter((region) => region.side === 'below'), (region) => region.size);
  return { ok: true, regions, above, below, integral: isBackwards ? below - above : above - below, totalArea: above + below };
}

function areaOf(expr: Expr, parameters: ParameterValues, from: number, to: number, alsoChecked: readonly Expr[]): AreaResult {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return refusedResult(refusal('range-not-finite'));
  if (from === to) return areaResult([], false);
  const [lower, upper] = [Math.min(from, to), Math.max(from, to)];
  const plan = planFor(expr, parameters, lower, upper, alsoChecked);
  if (isRefusal(plan)) return refusedResult(plan);
  const parts = integrate(plan);
  if (parts === null) return refusedResult(refusal('not-accurate-enough'));
  return areaResult(regionsOf(parts, SEAM_SHARE * (upper - lower)), from > to);
}

/** The area between y = expr and the x-axis. from may be greater than to. */
export function areaUnderCurve(expr: Expr, parameters: ParameterValues, from: number, to: number): AreaResult {
  return areaOf(expr, parameters, from, to, []);
}

/** The area between two curves. 'above' means the first curve is above the second. */
export function areaBetweenCurves(first: Expr, second: Expr, parameters: ParameterValues, from: number, to: number): AreaResult {
  return areaOf({ kind: 'binary', operator: 'subtract', left: first, right: second }, parameters, from, to, [first, second]);
}

/** The integral from `from` to x, at evenly spaced x up to `to`: worked out in one pass, so it can follow a drag. null when areaUnderCurve would refuse. */
export function runningTotal(expr: Expr, parameters: ParameterValues, from: number, to: number, pointCount: number): readonly Point[] | null {
  if (!Number.isInteger(pointCount) || pointCount < 2 || !Number.isFinite(from) || !Number.isFinite(to)) return null;
  const inputs = Array.from({ length: pointCount }, (_, index) => (index === pointCount - 1 ? to : from + ((to - from) * index) / (pointCount - 1)));
  if (from === to) return inputs.map((x) => ({ x, y: 0 }));
  const plan = planFor(expr, parameters, Math.min(from, to), Math.max(from, to));
  if (isRefusal(plan)) return null;
  const parts = integrate(plan, inputs);
  if (parts === null) return null;

  const pieces = parts.flatMap((part) => part.pieces);
  const leftToRight = from < to ? inputs : [...inputs].reverse();
  let total = 0;
  let next = 0;
  const totals = leftToRight.map((x) => {
    for (let piece = pieces[next]; piece !== undefined && piece.to <= x; piece = pieces[next]) {
      total += piece.integral;
      next += 1;
    }
    return { x, y: total };
  });
  if (from < to) return totals;
  return totals.reverse().map(({ x, y }) => ({ x, y: y - total }));
}

/** Half the integral of r squared. null when r is undefined somewhere in the range. */
export function polarArea(expr: Expr, parameters: ParameterValues, from: number, to: number): number | null {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  if (from === to) return 0;
  const plan = planFor(expr, parameters, Math.min(from, to), Math.max(from, to));
  if (isRefusal(plan)) return null;
  const { f, errorAt } = plan;
  const parts = integrate({ ...plan, f: (angle) => f(angle) ** 2, errorAt: (angle) => (2 * Math.abs(f(angle)) + errorAt(angle)) * errorAt(angle) });
  if (parts === null) return null;
  return sumOf(parts.flatMap((part) => part.pieces), (piece) => piece.integral) / 2;
}

/** null when areaUnderCurve would refuse, or strips is not a whole number from 1 to 100. */
export function trapeziumRule(expr: Expr, parameters: ParameterValues, from: number, to: number, strips: number): StripEstimate | null {
  if (!Number.isInteger(strips) || strips < 1 || strips > MOST_STRIPS) return null;
  const area = areaUnderCurve(expr, parameters, from, to);
  if (!area.ok) return null;
  // No area at all: the curve is on the axis, and whatever its heights read is rounding. Equal limits come here too.
  if (area.totalArea === 0) return { estimate: 0, verdict: 'equal' };
  const read = readerOf(substituteParameters(expr, parameters), 'x', false);
  const stripWidth = (to - from) / strips;
  const mostError = Math.max(LEAST_HEIGHT_ERROR, (HEIGHT_SHARE * area.totalArea) / Math.abs(to - from));
  const towardsTo = from < to ? 1 : -1;
  const awayFromTo = from < to ? -1 : 1;
  let heights = 0;
  for (let strip = 0; strip <= strips; strip += 1) {
    const isFirst = strip === 0;
    const isLast = strip === strips;
    const edge: Edge = {
      x: isLast ? to : from + strip * stripWidth,
      inward: isFirst ? [towardsTo] : isLast ? [awayFromTo] : [-1, 1],
    };
    const height = heightAtEdge(read, edge, stripWidth, mostError);
    if (height === null) return null;
    heights += isFirst || isLast ? height / 2 : height;
  }
  const estimate = heights * stripWidth;
  if (Math.abs(estimate - area.integral) <= EQUAL_SHARE * area.totalArea) return { estimate, verdict: 'equal' };
  return { estimate, verdict: estimate > area.integral ? 'overestimate' : 'underestimate' };
}
