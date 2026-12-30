// Cuts a curve into stretches that only rise, only fall or stay level, and finds the y-values each one takes (spec 2.9).
// Where anything could have been missed the answer is null: a stretch is never called one-to-one without being sure.
import { canSearchAllOf, scanForZeros } from './find-zeros-scan.ts';
import { approachOf } from './trouble-spots-limit.ts';
import { breaksAlong, surveyOf, type Height, type Spot, type Survey } from './trouble-spots-survey.ts';
import { findEndAsymptotes, tidied } from './analyse-ends.ts';
import type { CurveLevel } from './find-zeros-levels.ts';
import { heightAtTruePlace } from './inverse-edge-heights.ts';
import type { Expr, Feature, Interval, ParameterValues } from './types.ts';

type EndAsymptote = Extract<Feature, { kind: 'end-asymptote' }>;

/** The same allowance of work as the search for features. */
const SEARCH_WORK = 20_000_000;
/** Places closer together than this, for their size, are one place. */
const SAME_PLACE = 1e-12;
/** A level stretch narrower than this is one point seen twice through rounding, not a flat part of the curve. */
const NARROWEST_FLAT = 1e-9;
const SAMPLES_ACROSS = 24;
const LOOK_CLOSEST = 1e-12;
const LOOK_CLOSEST_AT_ZERO = 1e-100;
/** A height worked out by coming up to it must be known at least this well, for its size, to be given at all. */
const MOST_ERROR_TO_SNAP = 1e-6;
const MOST_ERROR_IN_HEIGHT = 1e-9;
/** A curve has settled on an end asymptote when it is this close to it, here and further out (spec 2.7). */
const SETTLED = 1e-9;
const FURTHER_OUT = [0, 1.37, 3.91];
/** How far into a stretch, for its width, the curve is looked at to see where it starts from. */
const NEAR_OTHER_END = 1e-3;
/** How far inside an end its steepness is measured, for the size of x. */
const STEEPNESS_STEP = 1e-7;
/** Poles and gaps are looked for this far out before the ends of the curve are judged, as for features. */
const FURTHEST_BREAK = 1e12;

/** One end of the y-values of a stretch. */
export interface End {
  readonly value: number;
  readonly error: number;
  /** The x at which the curve takes this value, or null if it only gets close to it. */
  readonly attainedAt: number | null;
}

export interface Stretch {
  readonly from: number;
  readonly to: number;
  readonly direction: 'rising' | 'falling' | 'level';
  readonly low: End;
  readonly high: End;
}

export interface Analysis {
  /** Left to right. Parts of the range with no value are left out. */
  readonly stretches: readonly Stretch[];
  readonly curve: CurveLevel;
  /** Whether the curve has a value at x or, where it may break, at the true place that x stands for. */
  readonly hasValueAt: (x: number) => boolean;
}

const isSamePlace = (first: number, second: number): boolean => Math.abs(first - second) <= SAME_PLACE * Math.max(1, Math.abs(first));
const spotAt = (survey: Survey, x: number): Spot | undefined => survey.spots.find((spot) => isSamePlace(x, spot.x));

/** Places spread unevenly across a gap, and some crowding towards each end, where a curve does most. */
export function samplesBetween(from: number, to: number, count: number): readonly number[] {
  const width = to - from;
  const goldenRatio = 0.6180339887498949;
  const spread = Array.from({ length: count }, (_, index) => from + (width * (index + 0.5 + 0.7 * (((index + 1) * goldenRatio) % 1) - 0.35)) / count);
  const crowded = [1e-2, 1e-4, 1e-6].flatMap((share) => [from + share * width, to - share * width]);
  return [...spread, ...crowded].filter((x) => x > from && x < to).sort((first, second) => first - second);
}

/**
 * null when it cannot be told: the samples both rise and fall, so something between them was missed, or they show
 * no movement and too few of them have a value to call it level.
 */
function directionOf(curve: CurveLevel, from: number, to: number): 'rising' | 'falling' | 'level' | null {
  let highest = { value: -Infinity, error: 0 };
  let lowest = { value: Infinity, error: 0 };
  let rises = false;
  let falls = false;
  let valued = 0;
  const samples = samplesBetween(from, to, SAMPLES_ACROSS);
  for (const x of samples) {
    const { value, error, gap } = curve.read(x, 0);
    if (gap !== null) continue;
    valued += 1;
    rises ||= value - lowest.value > 2 * (error + lowest.error);
    falls ||= highest.value - value > 2 * (error + highest.error);
    if (value > highest.value) highest = { value, error };
    if (value < lowest.value) lowest = { value, error };
  }
  if (rises && falls) return null;
  if (!rises && !falls && valued < samples.length / 2) return null;
  return rises ? 'rising' : falls ? 'falling' : 'level';
}

/** The exact value a height is, if there is one no further from it than its error allows. */
function exactIfWithinError(height: Height): Height {
  const exact = tidied(height);
  return Math.abs(exact.value - height.value) <= 4 * height.error ? exact : height;
}

/** The curve's own height at x, or null if it has none. Where it may break, that is its height at the true place. */
function ownEnd(survey: Survey, curve: CurveLevel, x: number): End | null {
  const spot = spotAt(survey, x);
  const value = curve.valueAt(x);
  if (spot === undefined) return Number.isNaN(value) ? null : { value, error: curve.read(x, 0).error, attainedAt: x };
  // An end of the range can be a hair outside the edge.
  const place = Number.isNaN(value) ? spot.x : x;
  const height = heightAtTruePlace(curve.expr, survey.variable, { x: place, xError: spot.xError });
  return height && { ...exactIfWithinError(height), attainedAt: x };
}

/** A curve that has stopped moving before its end, as tanh has by 100, is only getting close to the value there. */
function withoutSettled(end: End, curve: CurveLevel, x: number, inward: number): End {
  return end.attainedAt !== null && curve.valueAt(x + inward) === end.value ? { ...end, attainedAt: null } : end;
}

/** The height found by coming up to a point, or null if it is not known well enough, as where a curve only creeps. */
function vouchedHeight(height: number, heightError: number): Height | null {
  const size = Math.max(1, Math.abs(height));
  if (heightError > MOST_ERROR_TO_SNAP * size) return null;
  const tidy = tidied({ value: height, error: heightError });
  // 1e-13 is close to 0 and is not 0, unless the error reaches that far.
  const isLost = tidy.value === 0 && Math.abs(height) > 4 * heightError;
  const snapped = isLost ? { value: height, error: heightError } : tidy;
  return snapped.error <= MOST_ERROR_IN_HEIGHT * size ? snapped : null;
}

/**
 * The height of the level end asymptote the curve has settled on by x, going the way given, if it has. otherX is
 * near the other end of the stretch: the curve must be clear of the height there, on the same side of it, or the
 * stretch is all asymptote, or crosses it, and its own values say more.
 */
function settledHeight(curve: CurveLevel, asymptotes: readonly EndAsymptote[], x: number, way: 1 | -1, otherX: number): number | null {
  const side = way === 1 ? 'right' : 'left';
  const level = asymptotes.find((line) => line.gradient === 0 && (line.side === side || line.side === 'both'));
  if (level === undefined) return null;
  const height = level.intercept;
  const near = SETTLED * Math.max(1, Math.abs(height));
  const distanceAt = (at: number): number => Math.abs(curve.valueAt(at) - height);
  const atEnd = distanceAt(x) + curve.read(x, 0).error;
  // Moving away again further out, as (x - 20)^2 e^(-x) does from 20, it is at that height only here.
  const isThere = (further: number): boolean => {
    const at = x + way * further;
    return distanceAt(at) <= Math.min(near, atEnd + curve.read(at, 0).error);
  };
  const awayThere = curve.valueAt(otherX) - height;
  const isApproach = Math.abs(awayThere) > near && (curve.valueAt(x) - height) * awayThere >= 0;
  return isApproach && FURTHER_OUT.every(isThere) ? height : null;
}

/**
 * A height can be out because x is: a computer cannot hold \u03c0, so tan \u03c0 comes to -1.2e-16 and not 0. Added to the
 * error of an end: the steepness just inside it, times what x is rounded by.
 */
function withRoundingOfX(end: End, curve: CurveLevel, x: number, side: 1 | -1, width: number): End {
  const inward = side * Math.min(STEEPNESS_STEP * Math.max(1, Math.abs(x)), width / 10);
  const steepness = Math.abs((curve.valueAt(x + 2 * inward) - curve.valueAt(x + inward)) / inward);
  const moved = steepness * Number.EPSILON * Math.abs(x);
  return Number.isFinite(moved) ? { ...end, error: end.error + moved } : end;
}

/** What the curve comes to at x from one side. null when that cannot be told. */
function endAt(survey: Survey, curve: CurveLevel, x: number, side: 1 | -1, width: number, direction: Stretch['direction']): End | null {
  // Too large for a computer number, so it went on rising or falling out of sight.
  if (curve.read(x, 0).gap === 'overflow') return { value: (direction === 'falling' ? side : -side) * Infinity, error: 0, attainedAt: null };
  const own = ownEnd(survey, curve, x);
  // No function here has a value in the middle of a jump, so a curve with a value here comes to it.
  if (own !== null) return withoutSettled(own, curve, x, (side * width) / 10);
  const closest = x === 0 ? LOOK_CLOSEST_AT_ZERO : LOOK_CLOSEST * Math.abs(x);
  const approach = approachOf((distance) => curve.read(x + side * distance, 0), Math.min(0.1, width / 4), closest);
  switch (approach.kind) {
    case 'grows': return { value: approach.direction * Infinity, error: 0, attainedAt: null };
    case 'settles': {
      const height = vouchedHeight(approach.height, approach.heightError);
      return height && { ...height, attainedAt: null };
    }
    case 'no-values':
    case 'unclear': return null;
    default: {
      const unreachable: never = approach;
      return unreachable;
    }
  }
}

function stretchBetween(survey: Survey, curve: CurveLevel, asymptotes: () => readonly EndAsymptote[], from: number, to: number): Stretch | null {
  const direction = directionOf(curve, from, to);
  if (direction === null) return null;
  /** way: the way out of the stretch at this end. Only an end of the whole range can be on the way out to an asymptote. */
  const settledAt = (x: number, way: 1 | -1): End | null => {
    const [rangeEnd, otherEnd] = way === 1 ? [survey.to, from] : [survey.from, to];
    if (direction === 'level' || x !== rangeEnd || spotAt(survey, x)?.kind === 'asymptote') return null;
    const height = settledHeight(curve, asymptotes(), x, way, otherEnd + way * (to - from) * NEAR_OTHER_END);
    return height === null ? null : { value: height, error: 0, attainedAt: null };
  };
  const reachedAt = (x: number, side: 1 | -1): End | null => {
    const end = endAt(survey, curve, x, side, to - from, direction);
    return end && withRoundingOfX(end, curve, x, side, to - from);
  };
  const first = settledAt(from, -1) ?? reachedAt(from, 1);
  const last = settledAt(to, 1) ?? reachedAt(to, -1);
  if (first === null || last === null) return null;
  // On a flat part the value is taken all along, not merely approached.
  const taken = (end: End): End => (direction === 'level' ? { ...end, attainedAt: (from + to) / 2 } : end);
  const isFalling = first.value > last.value;
  return { from, to, direction, low: taken(isFalling ? last : first), high: taken(isFalling ? first : last) };
}

export function analyseStretches(expr: Expr, parameters: ParameterValues, range: Interval): Analysis | null {
  const survey = surveyOf(expr, parameters, range, 2);
  const curve = survey?.levels[0];
  if (survey === null || curve === undefined) return null;
  if (!survey.isComplete || survey.isGivenUp || survey.hasUnseenBreaks || !canSearchAllOf(range)) return null;
  const scan = scanForZeros(survey.levels, survey.from, survey.to, survey.cuts, SEARCH_WORK);
  if (!scan.isComplete) return null;

  const turns = scan.stretches.flatMap((stretch) => (stretch.levels[1]?.zeros ?? []).filter((zero) => zero.changesSign).map((zero) => zero.x));
  const { from, to } = survey;
  const inside = [...survey.cuts, ...turns].filter((x) => x > from && x < to && !isSamePlace(x, from) && !isSamePlace(x, to));
  const edges = [from, ...inside.sort((first, second) => first - second), to];

  // Only looked for if an end needs them.
  let found: readonly EndAsymptote[] | undefined;
  const asymptotes = (): readonly EndAsymptote[] => (found ??= findEndAsymptotes(curve, breaksAlong(curve.expr, survey.variable, FURTHEST_BREAK)).asymptotes);

  const stretches: Stretch[] = [];
  for (const [index, end] of edges.slice(1).entries()) {
    const start = edges[index] ?? end;
    const middle = (start + end) / 2;
    if (isSamePlace(start, end) || !survey.valued.some((valued) => valued.from <= middle && middle <= valued.to)) continue;
    const stretch = stretchBetween(survey, curve, asymptotes, start, end);
    if (stretch === null) return null;
    if (stretch.direction !== 'level' || end - start > NARROWEST_FLAT) stretches.push(stretch);
  }
  return { stretches, curve, hasValueAt: (x) => ownEnd(survey, curve, x) !== null };
}
