// The height of a curve at the edge of a strip of the trapezium rule (spec 2.8).
import { approachOf } from './trouble-spots-limit.ts';
import type { Reader, Reading } from './trouble-spots-reading.ts';

/** How close to an edge the curve is looked at, as in the survey of trouble spots: a share of x, and much closer at 0. */
const CLOSEST_LOOK = 1e-12;
const CLOSEST_LOOK_AT_ZERO = 1e-100;
const WIDEST_LOOK = 0.1;
/** No computer number is closer than this share of its size, even where the reading says it is exact. */
const LEAST_ERROR_SHARE = 4 * Number.EPSILON;

export interface Edge {
  readonly x: number;
  /** The directions from x that stay inside the range: 1 is to the right. */
  readonly inward: readonly (1 | -1)[];
}

interface Height { readonly value: number; readonly error: number }

/** What the curve comes to from one side, or null if the numbers do not say. */
function heightFrom(read: Reader, x: number, side: 1 | -1, widest: number): Height | null {
  const closest = x === 0 ? CLOSEST_LOOK_AT_ZERO : CLOSEST_LOOK * Math.abs(x);
  // A typed constant reads with no error at all, and then one slip in the last digit of an estimate would rule it out.
  const readBeside = (distance: number): Reading => {
    const reading = read(x + side * distance, 0);
    return reading.gap === null && reading.error === 0 ? { ...reading, error: LEAST_ERROR_SHARE * Math.abs(reading.value) } : reading;
  };
  const approach = approachOf(readBeside, widest, closest);
  return approach.kind === 'settles' ? { value: approach.height, error: approach.heightError } : null;
}

/**
 * The curve's own height at the edge. Where it has none, or rounding has spoiled it, as right beside a hole, it is the
 * height the curve comes to from inside the range. null when that is not known to within mostError, or the two sides
 * of an inner edge come to different heights.
 */
export function heightAtEdge(read: Reader, { x, inward }: Edge, stripWidth: number, mostError: number): number | null {
  const own = read(x, 0);
  if (own.gap === null && own.error <= mostError) return own.value;
  const widest = Math.min(WIDEST_LOOK, Math.abs(stripWidth) / 4);
  const [first, second] = inward.map((side) => heightFrom(read, x, side, widest));
  if (first === null || first === undefined || second === null || first.error > mostError) return null;
  if (second === undefined) return first.value;
  if (second.error > mostError || Math.abs(first.value - second.value) > first.error + second.error + mostError) return null;
  return first.error <= second.error ? first.value : second.value;
}
