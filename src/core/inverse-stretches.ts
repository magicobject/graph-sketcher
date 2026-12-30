// Cuts a curve into stretches that only rise, only fall or stay level, and finds the y-values each one takes (spec 2.9).
// Where anything could have been missed the answer is null: a stretch is never called one-to-one without being sure.
import { canSearchAllOf, scanForZeros } from './find-zeros-scan.ts';
import { approachOf } from './trouble-spots-limit.ts';
import { surveyOf, type Spot, type Survey } from './trouble-spots-survey.ts';
import type { CurveLevel } from './find-zeros-levels.ts';
import type { Expr, Interval, ParameterValues } from './types.ts';

/** The same allowance of work as the search for features. */
const SEARCH_WORK = 20_000_000;
/** Places closer together than this, for their size, are one place. */
const SAME_PLACE = 1e-12;
/** A level stretch narrower than this is one point seen twice through rounding, not a flat part of the curve. */
const NARROWEST_FLAT = 1e-9;
const SAMPLES_ACROSS = 24;
const LOOK_CLOSEST = 1e-12;
const LOOK_CLOSEST_AT_ZERO = 1e-100;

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
}

const isSamePlace = (first: number, second: number): boolean => Math.abs(first - second) <= SAME_PLACE * Math.max(1, Math.abs(first));

/** Places spread unevenly across a gap, and some crowding towards each end, where a curve does most. */
export function samplesBetween(from: number, to: number, count: number): readonly number[] {
  const width = to - from;
  const goldenRatio = 0.6180339887498949;
  const spread = Array.from({ length: count }, (_, index) => from + (width * (index + 0.5 + 0.7 * (((index + 1) * goldenRatio) % 1) - 0.35)) / count);
  const crowded = [1e-2, 1e-4, 1e-6].flatMap((share) => [from + share * width, to - share * width]);
  return [...spread, ...crowded].filter((x) => x > from && x < to).sort((first, second) => first - second);
}

/** null when the samples both rise and fall, so something between them was missed. */
function directionOf(curve: CurveLevel, from: number, to: number): 'rising' | 'falling' | 'level' | null {
  let highest = { value: -Infinity, error: 0 };
  let lowest = { value: Infinity, error: 0 };
  let rises = false;
  let falls = false;
  for (const x of samplesBetween(from, to, SAMPLES_ACROSS)) {
    const { value, error, gap } = curve.read(x, 0);
    if (gap !== null) continue;
    rises ||= value - lowest.value > 2 * (error + lowest.error);
    falls ||= highest.value - value > 2 * (error + highest.error);
    if (value > highest.value) highest = { value, error };
    if (value < lowest.value) lowest = { value, error };
  }
  if (rises && falls) return null;
  return rises ? 'rising' : falls ? 'falling' : 'level';
}

function ownEnd(curve: CurveLevel, x: number): End | null {
  const value = curve.valueAt(x);
  return Number.isNaN(value) ? null : { value, error: curve.read(x, 0).error, attainedAt: x };
}

/** A curve that has stopped moving before its end, as tanh has by 100, is only getting close to the value there. */
function withoutSettled(end: End, curve: CurveLevel, x: number, inward: number): End {
  return end.attainedAt !== null && curve.valueAt(x + inward) === end.value ? { ...end, attainedAt: null } : end;
}

/** What the curve comes to at x from one side. null when that cannot be told. */
function endAt(curve: CurveLevel, spot: Spot | undefined, x: number, side: 1 | -1, width: number, direction: Stretch['direction']): End | null {
  // Too large for a computer number, so it went on rising or falling out of sight.
  if (curve.read(x, 0).gap === 'overflow') return { value: (direction === 'falling' ? side : -side) * Infinity, error: 0, attainedAt: null };
  // Unbroken here, so the value is the curve's own.
  if (spot === undefined || spot.kind === 'corner' || spot.kind === 'smooth' || spot.kind === 'edge') {
    const own = ownEnd(curve, x);
    // On a flat part the value is taken all along, not merely approached.
    if (own !== null) return direction === 'level' ? own : withoutSettled(own, curve, x, (side * width) / 10);
  }
  const closest = x === 0 ? LOOK_CLOSEST_AT_ZERO : LOOK_CLOSEST * Math.abs(x);
  const approach = approachOf((distance) => curve.read(x + side * distance, 0), Math.min(0.1, width / 4), closest);
  switch (approach.kind) {
    case 'grows': return { value: approach.direction * Infinity, error: 0, attainedAt: null };
    case 'settles': {
      const own = ownEnd(curve, x);
      const isOwn = own !== null && Math.abs(own.value - approach.height) <= 4 * (own.error + approach.heightError);
      return isOwn ? own : { value: approach.height, error: approach.heightError, attainedAt: null };
    }
    case 'no-values':
    case 'unclear': return null;
    default: {
      const unreachable: never = approach;
      return unreachable;
    }
  }
}

function stretchBetween(survey: Survey, curve: CurveLevel, from: number, to: number): Stretch | null {
  const direction = directionOf(curve, from, to);
  if (direction === null) return null;
  const spotAt = (x: number): Spot | undefined => survey.spots.find((spot) => isSamePlace(x, spot.x));
  const first = endAt(curve, spotAt(from), from, 1, to - from, direction);
  const last = endAt(curve, spotAt(to), to, -1, to - from, direction);
  if (first === null || last === null) return null;
  const isFalling = first.value > last.value;
  return { from, to, direction, low: isFalling ? last : first, high: isFalling ? first : last };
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

  const stretches: Stretch[] = [];
  for (const [index, end] of edges.slice(1).entries()) {
    const start = edges[index] ?? end;
    const middle = (start + end) / 2;
    if (isSamePlace(start, end) || !survey.valued.some((valued) => valued.from <= middle && middle <= valued.to)) continue;
    const stretch = stretchBetween(survey, curve, start, end);
    if (stretch === null) return null;
    if (stretch.direction !== 'level' || end - start > NARROWEST_FLAT) stretches.push(stretch);
  }
  return { stretches, curve };
}
