// The straight lines a curve settles on far to the left and far to the right (spec 2.5).
import type { CurveLevel } from './find-zeros-levels.ts';
import { recogniseExact } from './format.ts';
import { approachOf } from './trouble-spots-limit.ts';
import type { Reading } from './trouble-spots-reading.ts';
import type { Breaks, Height } from './trouble-spots-survey.ts';
import type { Feature } from './types.ts';

type EndAsymptote = Extract<Feature, { kind: 'end-asymptote' }>;
interface Line { readonly gradient: number; readonly intercept: number }
type Side = 1 | -1;

/** 'unjudged': the numbers do not say. It must never be shown as if there were none (spec 2.5). */
type Judged<Found> = { readonly kind: 'found'; readonly found: Found } | { readonly kind: 'none' } | { readonly kind: 'unjudged' };

/** The part of the x-axis on which the end of the curve on one side is judged. All are distances from 0. */
interface WayOut {
  readonly side: Side;
  readonly start: number;
  /** As far as the curve can be worked out. */
  readonly end: number;
  /** The last break on the way out, as a place on the x-axis, or null if the curve has none at all. */
  readonly lastBreak: number | null;
}

/** The curve is looked at from about x = 10 out to x = 1e100, or as far as it can be worked out. Not 10 itself: see spec 2.5. */
const USUAL_START = 10.37;
const FURTHEST = 1e100;
const NEAREST = 1e-2;
/** The curve is judged from this many times further out than its last pole, corner or gap. */
const BEYOND_BREAK = 1.37;
/** A curve whose numbers grow too big to hold is judged from this share of the distance at which they do. */
const SHARE_BEFORE_OVERFLOW = 1 / 64;
const HALVINGS_TO_OVERFLOW = 8;
/** Each point looked at is this many times further out than the last. Not a round number: see spec 2.5. */
const LONGEST_STRIDE = 3.23;
const LEAST_POINTS = 60;
/** A curve has arrived if it is at one height over the furthest half of the way, and at this many points at least. */
const POINTS_ARRIVED = 6;
/** A curve that turns back at least this often in the outer half, and moves this share as much there as in all, is a wave. */
const RESTLESS_SHARE = 0.25;
const RESTLESS_TURNS = 2;
const TRUSTED_ERROR_SHARE = 0.05;
/** The curve is compared with the line itself out to here, or this many times as far as the last break if that is further. */
const FURTHEST_LOOK_FOR_LINE = 1e7;
const LOOK_BEYOND_BREAK = 10;
/** By here a curve that has stopped is taken to have stopped for good. */
const FAR_OUT = 1e3;
/** A way out must go on for at least this many times its start, or there is too little of it to judge. */
const SHORTEST_WAY = 1.1;
/** Of this many breaks furthest out, this many must be poles. One or two may be poles on their own, as in 1/(x - 1000) + |sin x|. */
const BREAKS_TRIED = 10;
const POLES_NEEDED = 3;
/** How far from a break to look, and how close as a share of its distance from 0. */
const WIDEST_LOOK_AT_POLE = 0.1;
const CLOSEST_TO_POLE = 1e-11;

const MOST_GRADIENT_ERROR = 1e-9;
const MOST_INTERCEPT_ERROR = 1e-7;
const ERRORS_APART = 4;
const SAME_LINE = 1e-9;

/** A height found from afar is out by 1e-12 or more, so recogniseExact misses it. These fractions are what it most often is. */
const LARGEST_USUAL_DENOMINATOR = 12;
const LARGEST_USUAL_NUMERATOR = 1000;
/** With a larger error than this a fraction could fit by luck, so only a whole number is tried. */
const ERROR_FOR_FRACTIONS = 1e-6;

/** The exact value that a height found from afar must be, if one is close enough and simple enough to be sure of. */
export function tidied({ value, error }: Height): Height {
  const exact = recogniseExact(value);
  if (exact !== null) return { value: exact.value === 0 ? 0 : exact.value, error: Math.abs(exact.value) * Number.EPSILON };
  const largestDenominator = error <= ERROR_FOR_FRACTIONS * Math.max(1, Math.abs(value)) ? LARGEST_USUAL_DENOMINATOR : 1;
  for (let denominator = 1; denominator <= largestDenominator; denominator += 1) {
    const numerator = Math.round(value * denominator);
    const isUsual = denominator === 1 || Math.abs(numerator) <= LARGEST_USUAL_NUMERATOR;
    const fraction = numerator / denominator;
    if (isUsual && Math.abs(fraction - value) <= error) return { value: fraction === 0 ? 0 : fraction, error: Math.abs(fraction) * Number.EPSILON };
  }
  return { value, error };
}

/** The curve less a line, at x. */
function leftOver(curve: CurveLevel, x: number, gradient: Height, intercept: Height): Reading {
  const reading = curve.read(x, 0);
  if (reading.gap !== null) return reading;
  const alongLine = gradient.value * x;
  const error = reading.error + Math.abs(x) * gradient.error + intercept.error + (Math.abs(alongLine) + Math.abs(intercept.value)) * Number.EPSILON;
  return { value: reading.value - alongLine - intercept.value, error, gap: null };
}

/** A reading and how far out it was taken. */
interface Look { readonly distance: number; readonly reading: Reading }

/** Looks along the way out, close enough together to see a wave, and closer still on a short way. */
function looksAlong({ side, start, end }: WayOut, readAtX: (x: number) => Reading): readonly Look[] {
  const strides = Math.max(LEAST_POINTS - 1, Math.ceil(Math.log(end / start) / Math.log(LONGEST_STRIDE)));
  return Array.from({ length: strides + 1 }, (_, index) => {
    const distance = start * (end / start) ** (index / strides);
    return { distance, reading: readAtX(side * distance) };
  });
}

/** The height a quantity is at already, if the furthest looks that can be trusted all find it there to within rounding. */
function heightArrivedAt(looks: readonly Look[]): Height | null {
  const precise = looks.filter(({ reading }) => reading.gap === null && reading.error <= MOST_INTERCEPT_ERROR * Math.max(1, Math.abs(reading.value)));
  const furthest = precise.at(-1)?.distance ?? 0;
  const sixth = precise.at(-POINTS_ARRIVED)?.distance;
  if (sixth === undefined) return null;
  const outermost = precise.filter(({ distance }) => distance >= Math.min(sixth, furthest / 2)).map(({ reading }) => reading);
  const best = outermost.reduce((found, next) => (next.error < found.error ? next : found));
  const isThere = outermost.every((other) => Math.abs(other.value - best.value) <= 2 * (other.error + best.error));
  return isThere ? best : null;
}

/** Whether a quantity still swings about as much far out as it did on the way, as a wave does. */
function isRestless(looks: readonly Look[]): boolean {
  const spreadIn = (readings: readonly Reading[]): number => {
    const heights = readings.map(({ value }) => value);
    return Math.max(...heights) - Math.min(...heights);
  };
  const isPrecise = ({ value, error, gap }: Reading): boolean => gap === null && error <= TRUSTED_ERROR_SHARE * Math.max(1, Math.abs(value));
  const valued = looks.flatMap(({ reading }) => (isPrecise(reading) ? [reading] : []));
  const spread = spreadIn(valued);
  const trusted = valued.filter(({ error }) => error <= TRUSTED_ERROR_SHARE * spread);
  const outerHalf = trusted.slice(Math.floor(trusted.length / 2));
  // Moves that rounding could have made say nothing about the curve.
  const moves = outerHalf.slice(1).flatMap((reading, index) => {
    const move = reading.value - (outerHalf[index]?.value ?? NaN);
    return Math.abs(move) > ERRORS_APART * (reading.error + (outerHalf[index]?.error ?? 0)) ? [move] : [];
  });
  const turns = moves.filter((move, index) => move * (moves[index - 1] ?? 0) < 0).length;
  return turns >= RESTLESS_TURNS && spreadIn(outerHalf) >= RESTLESS_SHARE * spreadIn(trusted);
}

function oneOver({ value, error, gap }: Reading): Reading {
  if (gap !== null) return { value, error, gap };
  if (Math.abs(value) <= error) return { value: NaN, error: Infinity, gap: 'uncertain' };
  return { value: 1 / value, error: error / (Math.abs(value) * (Math.abs(value) - error)), gap: null };
}

/** The height that a quantity settles on as x runs off to one side. */
function heightFarOut(readAtX: (x: number) => Reading, way: WayOut, mostError: number): Judged<Height> {
  const { side, start } = way;
  const looks = looksAlong(way, readAtX);
  const step = start / (looks[1]?.distance ?? NaN);
  const approach = approachOf((nearness) => readAtX(side / nearness), 1 / start, 1 / FURTHEST, step);
  if (approach.kind === 'grows') return { kind: 'none' };
  if (approach.kind === 'settles' && approach.heightError <= mostError * Math.max(1, Math.abs(approach.height))) {
    return { kind: 'found', found: tidied({ value: approach.height, error: approach.heightError }) };
  }
  // Too slow to see arriving, as for 1/(ln x), but if 1 over it grows without limit then it must get to 0.
  const upsideDown = approachOf((nearness) => oneOver(readAtX(side / nearness)), 1 / start, 1 / FURTHEST, step);
  if (upsideDown.kind === 'grows') return { kind: 'found', found: { value: 0, error: 0 } };
  return { kind: isRestless(looks) ? 'none' : 'unjudged' };
}

/** Whether the curve is still there however far out, beyond its last break. */
function goesOnForEver(curve: CurveLevel, side: Side, start: number): boolean {
  const isMissing = (distance: number): boolean => curve.read(side * distance, 0).gap === 'none';
  for (let distance = Math.max(FAR_OUT, start); distance < FURTHEST; distance *= 7.3) {
    if (isMissing(distance)) return false;
  }
  return true;
}

/** The furthest distance out at which the numbers in the curve are not too big to hold. It is start if they already are there. */
function lastBeforeOverflow(curve: CurveLevel, side: Side, start: number): number {
  const isTooBig = (distance: number): boolean => {
    const { gap } = curve.read(side * distance, 0);
    return gap === 'overflow' || gap === 'after-overflow';
  };
  if (!isTooBig(FURTHEST)) return FURTHEST;
  if (isTooBig(start)) return start;
  let near = start;
  while (near < FURTHEST && !isTooBig(near * LONGEST_STRIDE)) near *= LONGEST_STRIDE;
  if (near >= FURTHEST) return FURTHEST;
  let far = near * LONGEST_STRIDE;
  for (let halving = 0; halving < HALVINGS_TO_OVERFLOW; halving += 1) {
    const middle = Math.sqrt(near * far);
    if (isTooBig(middle)) far = middle;
    else near = middle;
  }
  return near;
}

/** Whether the curve has poles for ever, as tan x and (tan x)/x do. Then it settles on nothing, whatever it does between them. */
function hasPolesForEver(curve: CurveLevel, side: Side, { places, isComplete }: Breaks): boolean {
  if (isComplete) return false;
  const outermost = places.filter((x) => side * x > 0).sort((first, second) => side * (second - first)).slice(0, BREAKS_TRIED);
  const poles = outermost.filter((x) =>
    ([1, -1] as const).some((from) => approachOf((distance) => curve.read(x + from * distance, 0), WIDEST_LOOK_AT_POLE, CLOSEST_TO_POLE * Math.abs(x)).kind === 'grows'));
  return poles.length >= POLES_NEEDED;
}

function wayOut(curve: CurveLevel, side: Side, { places }: Breaks): WayOut {
  const lastBreak = places.length === 0 ? null : side * Math.max(...places.map((x) => side * x));
  // One on the other side counts too: until x is further out than that, 1/(x - 50000) hardly moves and would pass for a height.
  const furthestBreak = Math.max(0, ...places.map(Math.abs));
  const clearOfBreaks = Math.max(NEAREST, BEYOND_BREAK * furthestBreak);
  const end = lastBeforeOverflow(curve, side, clearOfBreaks);
  return { side, start: Math.max(clearOfBreaks, Math.min(USUAL_START, end * SHARE_BEFORE_OVERFLOW)), end, lastBreak };
}

/**
 * A line that is the curve itself from some point on is not an asymptote. Between breaks a curve is all of one piece, so if
 * it is clear of the line anywhere beyond the last break it is not the line. Without a break that is anywhere at all.
 */
function liesOnLine(curve: CurveLevel, { side, lastBreak }: WayOut, gradient: Height, intercept: Height): boolean {
  const isClearOfLine = (x: number): boolean => {
    const { value, error, gap } = leftOver(curve, x, gradient, intercept);
    return gap === null && Math.abs(value) > ERRORS_APART * error;
  };
  const furthestLook = Math.max(FURTHEST_LOOK_FOR_LINE, LOOK_BEYOND_BREAK * Math.abs(lastBreak ?? 0));
  for (let distance = NEAREST; distance < furthestLook; distance *= 1.3) {
    if (isClearOfLine((lastBreak ?? 0) + side * distance) || (lastBreak === null && isClearOfLine(-side * distance))) return false;
  }
  return true;
}

function foundUnlessOnLine(curve: CurveLevel, way: WayOut, gradient: Height, intercept: Height): Judged<Line> {
  return liesOnLine(curve, way, gradient, intercept) ? { kind: 'none' } : { kind: 'found', found: { gradient: gradient.value, intercept: intercept.value } };
}

function lineOnSide(curve: CurveLevel, side: Side, breaks: Breaks): Judged<Line> {
  const way = wayOut(curve, side, breaks);
  if (hasPolesForEver(curve, side, breaks)) return { kind: 'none' };
  if (!goesOnForEver(curve, side, way.start)) return { kind: 'none' };
  if (way.end < SHORTEST_WAY * way.start) {
    // Too big to hold is certainly further out than any line.
    return { kind: curve.read(side * way.end * SHORTEST_WAY, 0).gap === 'overflow' ? 'none' : 'unjudged' };
  }
  const looks = looksAlong(way, (x) => curve.read(x, 0));
  if (isRestless(looks)) return { kind: 'none' };
  // Already level, so there is no gradient to look for. On a short way it could be hard to find.
  const level = heightArrivedAt(looks);
  if (level !== null) return foundUnlessOnLine(curve, way, { value: 0, error: 0 }, tidied(level));
  const steepness = (x: number): Reading => {
    const reading = curve.read(x, 0);
    return reading.gap === null ? { value: reading.value / x, error: reading.error / Math.abs(x), gap: null } : reading;
  };
  const gradient = heightFarOut(steepness, way, MOST_GRADIENT_ERROR);
  if (gradient.kind !== 'found') return gradient;
  const intercept = heightFarOut((x) => leftOver(curve, x, gradient.found, { value: 0, error: 0 }), way, MOST_INTERCEPT_ERROR);
  if (intercept.kind !== 'found') return intercept;
  return foundUnlessOnLine(curve, way, gradient.found, intercept.found);
}

const isSameLine = (first: Line, second: Line): boolean =>
  Math.abs(first.gradient - second.gradient) <= SAME_LINE * Math.max(1, Math.abs(first.gradient)) &&
  Math.abs(first.intercept - second.intercept) <= SAME_LINE * Math.max(1, Math.abs(first.intercept));

/** isComplete is false, and there are none, if either side could not be judged: one alone would be read as the whole answer. */
export function findEndAsymptotes(curve: CurveLevel, breaks: Breaks): { readonly asymptotes: readonly EndAsymptote[]; readonly isComplete: boolean } {
  const left = lineOnSide(curve, -1, breaks);
  const right = lineOnSide(curve, 1, breaks);
  if (left.kind === 'unjudged' || right.kind === 'unjudged') return { asymptotes: [], isComplete: false };
  if (left.kind === 'found' && right.kind === 'found' && isSameLine(left.found, right.found)) {
    return { asymptotes: [{ kind: 'end-asymptote', ...left.found, side: 'both' }], isComplete: true };
  }
  const asymptotes: readonly EndAsymptote[] = [
    ...(left.kind === 'found' ? [{ kind: 'end-asymptote', ...left.found, side: 'left' } as const] : []),
    ...(right.kind === 'found' ? [{ kind: 'end-asymptote', ...right.found, side: 'right' } as const] : []),
  ];
  return { asymptotes, isComplete: true };
}
