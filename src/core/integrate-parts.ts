// Integrates a curve that has been checked and cut up, and refuses when the answer cannot be trusted (spec 2.8 step 3).
import { measure, refine, type Piece } from './integrate-quadrature.ts';
import type { RealFunction } from './types.ts';

/** A curve ready to be integrated. */
export interface Plan {
  readonly f: RealFunction;
  /** How far the values may be out through rounding. */
  readonly errorAt: RealFunction;
  /** The ends of the parts, left to right: the limits, the breaks and the places where the curve crosses the axis. */
  readonly edges: readonly number[];
  /** Where the curve turns or changes its bend: a narrow peak or a step there must not slip between the points looked at. */
  readonly turningPoints: readonly number[];
}

/**
 * Every range is also looked at in this many equal steps. A peak on a background that bends more than it does, as on
 * x^2, has no turning point or inflection to be found by.
 */
const EQUAL_STEPS = 64;

/** One stretch between cuts. Its pieces are what the quadrature ended with, or none if there is nothing there. */
export interface Part {
  readonly from: number;
  readonly to: number;
  readonly pieces: readonly Piece[];
}

/** The largest error an answer may have, as a share of it. */
const MOST_ERROR = 1e-7;
/** A distance this small, for the size of the numbers, is rounding. */
const ROUNDING_DISTANCE = 1e-12;
/** Points to start from crowd towards each place of interest, each this many times closer than the one before. */
const CROWDING = 8;
const CLOSEST_CROWDING = 1e-7;
/** A computer cannot hold much less than this well. An error bound below it, but not 0, comes from such a value. */
const UNDERFLOW = 1e-290;

/** Whether x is further past `reached` than rounding could put it. */
export const isBeyond = (x: number, reached: number): boolean => x - reached > ROUNDING_DISTANCE * Math.max(1, Math.abs(reached));

export const sortedWithin = (values: readonly number[], from: number, to: number): readonly number[] =>
  [...new Set([from, ...values.filter((x) => x > from && x < to), to])].sort((first, second) => first - second);

export const sumOf = <Item>(items: readonly Item[], part: (item: Item) => number): number => items.reduce((total, item) => total + part(item), 0);

/**
 * The points a part starts from. They crowd towards its ends and towards each turning point in it, because a curve can
 * change very fast there and be flat everywhere else, as e^(-1000x) is.
 */
function startingPoints(from: number, to: number, turningPoints: readonly number[], extra: readonly number[]): readonly number[] {
  const closelyAt = sortedWithin(turningPoints, from, to);
  const points = [...closelyAt, ...extra];
  for (let index = 1; index < closelyAt.length; index += 1) {
    const [start, end] = [closelyAt[index - 1] ?? from, closelyAt[index] ?? to];
    for (let distance = (end - start) / CROWDING; distance > CLOSEST_CROWDING * (end - start); distance /= CROWDING) {
      points.push(start + distance, end - distance);
    }
  }
  return sortedWithin(points, from, to);
}

/** How far rounding may have moved a piece's integral, judged at its middle: the pieces are small, and there are many. */
const roundingBound = ({ from, to }: Piece, errorAt: RealFunction): number => (to - from) * errorAt((from + to) / 2);

/**
 * How far rounding may have moved the integrals, added up. A value is not out by much more than its own size, so a piece
 * counts for no more than that: right next to a hole, as in (1 - cos x)/x^2, the bound grows without limit.
 */
const roundingIn = (pieces: readonly Piece[], errorAt: RealFunction): number =>
  sumOf(pieces, (piece) => Math.min(roundingBound(piece, errorAt), piece.absoluteIntegral));

/** A curve that reads 0 only because its values underflow is not known to be on the axis. */
const isTooSmallToHold = (pieces: readonly Piece[], errorAt: RealFunction): boolean =>
  pieces.every((piece) => piece.absoluteIntegral < UNDERFLOW) &&
  pieces.some(({ from, to }) => errorAt((from + to) / 2) > 0 && errorAt((from + to) / 2) < UNDERFLOW);

/** The parts of the plan, integrated. extraPoints are places a piece must end, such as those of a running total. */
export function integrate({ f, errorAt, edges, turningPoints }: Plan, extraPoints: readonly number[] = []): readonly Part[] | null {
  let isLost = false;
  const [lower = 0, upper = 0] = [edges[0], edges.at(-1)];
  const steps = Array.from({ length: EQUAL_STEPS - 1 }, (_, index) => lower + ((upper - lower) * (index + 1)) / EQUAL_STEPS);
  const starting = edges.slice(1).map((to, index): Part => {
    const from = edges[index] ?? to;
    // Nothing is in a sliver, and there may be no curve there: a limit can be a rounding error past the end of it.
    if (!isBeyond(to, from)) return { from, to, pieces: [] };
    const points = startingPoints(from, to, turningPoints, [...steps, ...extraPoints].filter((x) => x > from && x < to));
    const pieces = points.slice(1).map((end, order) => measure(f, points[order] ?? end, end));
    const bound = sumOf(pieces, (piece) => roundingBound(piece, errorAt));
    // No bigger than its own rounding: the curve is on the axis here, or two curves are the same.
    const isOnAxis = sumOf(pieces, (piece) => piece.absoluteIntegral) <= 2 * bound;
    // But if the rounding is large, there is no telling what the area is.
    isLost ||= (isOnAxis && bound > MOST_ERROR * (to - from)) || isTooSmallToHold(pieces, errorAt);
    return { from, to, pieces: isOnAxis ? [] : pieces };
  });
  if (isLost) return null;

  const refined = refine(f, starting.flatMap((part) => part.pieces));
  if (refined === null) return null;
  const size = sumOf(refined, (piece) => piece.absoluteIntegral);
  if (!Number.isFinite(size) || sumOf(refined, (piece) => piece.error) + roundingIn(refined, errorAt) > MOST_ERROR * size) return null;

  let next = 0;
  const parts = starting.map(({ from, to, pieces }): Part => {
    if (pieces.length === 0) return { from, to, pieces };
    const first = next;
    while ((refined[next]?.from ?? Infinity) < to) next += 1;
    return { from, to, pieces: refined.slice(first, next) };
  });
  // A part with area on both sides of the axis has a crossing that was not found.
  const isMixed = parts.some(({ pieces }) =>
    sumOf(pieces, (piece) => piece.absoluteIntegral) - Math.abs(sumOf(pieces, (piece) => piece.integral)) > MOST_ERROR * size);
  // A part that is not on the axis is never exactly 0. If it has come to 0, what was seen of the curve has been lost again.
  const isVanished = parts.some(({ pieces }) => pieces.length > 0 && sumOf(pieces, (piece) => piece.absoluteIntegral) < UNDERFLOW);
  return isMixed || isVanished ? null : parts;
}
