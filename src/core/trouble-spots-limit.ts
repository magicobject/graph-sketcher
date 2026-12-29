// What a curve does as it comes up to a point (or runs off to one side): grows without limit, settles on a height, or neither.
import type { Reading } from './trouble-spots-reading.ts';

export type Approach =
  | { readonly kind: 'no-values' }
  /** direction 1 is upwards. */
  | { readonly kind: 'grows'; readonly direction: 1 | -1 }
  /** The height is right to within heightError. */
  | { readonly kind: 'settles'; readonly height: number; readonly heightError: number }
  /** The numbers do not say, as for sin(1/x) at 0. */
  | { readonly kind: 'unclear' };

/** The curve at a distance from the point. Every distance is positive. */
type ReadAt = (distance: number) => Reading;

/** Rungs compared at each end of the ladder, to see that the curve really is coming closer to the height. */
const RUNGS_COMPARED = 3;

interface Rung { readonly distance: number; readonly reading: Reading }
interface Estimate { readonly height: number; readonly heightError: number }

/**
 * Distances shrink by this each time, and faster beyond the limit, which is only reached next to x = 0. Two steps must not
 * make a power of 10: far out, every power of 10 is at the same point of a wave in degrees, so sin x would seem to settle.
 */
const FINE_STEP_LIMIT = 1e-14;
const SMALL_STEP = 0.31;
const LARGE_STEP = 1e-6;

/** The largest share of a value that may be error if the value is to be used as a sign of growth. */
const TRUSTED_ERROR_SHARE = 0.05;

/**
 * Each growth is compared with the one before while the number of zeros in the distance doubles. For ln x each growth is
 * then twice the last, and for a curve that settles, even as slowly as x^(1/10), it is far less than the last.
 */
const LEAST_GROWTH_RATIO = 0.8;
const LEAST_POWERS_OF_TEN = 1.5;
/** For ln x the climb stays as steep, for ln(ln x) it is about a quarter by the end, and for a curve that settles it is less. */
const LEAST_STEEPNESS_LEFT = 0.2;
const NEAR_LARGEST_NUMBER = 1e30;

/** Not whole numbers, which could all fall at the same point of a wave: cos(pi x) is 1 at 100, 200 and 300. */
const POLYNOMIAL_NODES = [1, 2.07, 3.13, 3.96, 5.11, 6.17];
const LARGEST_NODE = 6.17;
const POLYNOMIAL_TRIES = 12;
/** A curve that only nearly settles like a power, such as (ln x)/x, is further off than one estimate is from the next. */
const POWER_ERROR_MARGIN = 10;

function rungsBetween(readAt: ReadAt, largest: number, smallest: number): readonly Rung[] {
  const rungs: Rung[] = [];
  for (let distance = largest; distance >= smallest; distance *= distance > FINE_STEP_LIMIT ? SMALL_STEP : LARGE_STEP) {
    rungs.push({ distance, reading: readAt(distance) });
  }
  return rungs;
}

const isTrusted = ({ reading }: Rung): boolean => reading.gap === null && reading.error <= TRUSTED_ERROR_SHARE * Math.abs(reading.value);

function directionOfGrowth(rungs: readonly Rung[]): 1 | -1 | null {
  const trusted = rungs.filter(isTrusted);
  const coarsest = rungs[0];
  const finest = trusted.at(-1);
  const beforeFinest = trusted.at(-2);
  if (coarsest === undefined || finest === undefined || beforeFinest === undefined) return null;

  const next = rungs[rungs.indexOf(finest) + 1];
  const finestSize = Math.abs(finest.reading.value);
  if (next?.reading.gap === 'overflow' && finestSize > NEAR_LARGEST_NUMBER && finestSize > Math.abs(beforeFinest.reading.value)) {
    return finest.reading.value > 0 ? 1 : -1;
  }

  const powersOfTen = (rung: Rung): number => Math.log10(coarsest.distance / rung.distance);
  const depth = powersOfTen(finest);
  if (depth < LEAST_POWERS_OF_TEN) return null;
  const nearestTo = (target: number): Rung =>
    trusted.reduce((best, rung) => (Math.abs(powersOfTen(rung) - target) < Math.abs(powersOfTen(best) - target) ? rung : best), finest);
  const start = nearestTo(depth / 4);
  const middle = nearestTo(depth / 2);
  const firstGrowth = middle.reading.value - start.reading.value;
  const secondGrowth = finest.reading.value - middle.reading.value;
  const direction = secondGrowth > 0 ? 1 : -1;
  if (firstGrowth * direction <= 0 || Math.abs(secondGrowth) < LEAST_GROWTH_RATIO * Math.abs(firstGrowth)) return null;
  if (Math.abs(secondGrowth) <= 10 * (finest.reading.error + middle.reading.error)) return null;
  // sin(1/x) could pass at three points by luck, but not at all of them.
  const climb = trusted.slice(trusted.indexOf(start));
  const alwaysGrows = climb.every((rung, index) => {
    const previous = climb[index - 1];
    return previous === undefined || (rung.reading.value - previous.reading.value) * direction > 0;
  });
  if (!alwaysGrows) return null;
  // Nor can the climb be dying away: a curve on its way to 0 also moves in one direction.
  const steepness = climb.slice(1).map((rung, index) => {
    const previous = climb[index] ?? rung;
    return Math.abs(rung.reading.value - previous.reading.value) / (powersOfTen(rung) - powersOfTen(previous));
  });
  return (steepness.at(-1) ?? 0) >= LEAST_STEEPNESS_LEFT * Math.max(...steepness) ? direction : null;
}

/** The height at distance 0 of the polynomial through the points (Neville's method), and how far the last point moved it. */
function extrapolate(points: readonly Rung[]): Estimate {
  const heights = points.map((point) => point.reading.value);
  const worstError = Math.max(...points.map((point) => point.reading.error));
  let change = Infinity;
  for (let width = 1; width < points.length; width += 1) {
    const before = heights[0] ?? NaN;
    for (let index = 0; index + width < points.length; index += 1) {
      const near = points[index]?.distance ?? NaN;
      const far = points[index + width]?.distance ?? NaN;
      heights[index] = (far * (heights[index] ?? NaN) - near * (heights[index + 1] ?? NaN)) / (far - near);
    }
    change = Math.abs((heights[0] ?? NaN) - before);
  }
  // Weights for about equally spaced points add up to about 2^n - 1.
  return { height: heights[0] ?? NaN, heightError: change + 2 ** points.length * worstError };
}

/** Good for a smooth curve: a polynomial through six points. */
function polynomialEstimates(readAt: ReadAt, largest: number, smallest: number): readonly Estimate[] {
  const estimates: Estimate[] = [];
  let spacing = largest / LARGEST_NODE;
  for (let attempt = 0; attempt < POLYNOMIAL_TRIES && spacing >= smallest; attempt += 1, spacing *= SMALL_STEP) {
    const points = POLYNOMIAL_NODES.map((node): Rung => ({ distance: node * spacing, reading: readAt(node * spacing) }));
    if (points.every((point) => point.reading.gap === null)) estimates.push(extrapolate(points));
  }
  return estimates;
}

/** Good for a curve that settles like a power, such as x^(1/3): three evenly spaced rungs give its height (Aitken's method). */
function powerEstimates(rungs: readonly Rung[]): readonly Estimate[] {
  const limits = rungs.map(({ reading, distance }, index): Estimate | null => {
    const next = rungs[index + 1];
    const last = rungs[index + 2];
    if (next === undefined || last === undefined || distance <= FINE_STEP_LIMIT) return null;
    const firstChange = next.reading.value - reading.value;
    const secondChange = last.reading.value - next.reading.value;
    const ratio = secondChange / firstChange;
    if (!(Math.abs(ratio) < 0.95)) return null;
    const errors = (reading.error + next.reading.error + last.reading.error) / (1 - Math.abs(ratio)) ** 2;
    return { height: last.reading.value + (secondChange * ratio) / (1 - ratio), heightError: errors };
  });
  return limits.flatMap((limit, index) => {
    const before = limits[index - 1];
    if (limit === null || before === null || before === undefined) return [];
    return [{ height: limit.height, heightError: limit.heightError + POWER_ERROR_MARGIN * Math.abs(limit.height - before.height) }];
  });
}

/** Good for a curve that is already there, such as tanh x far out: a rung, compared with one half as many powers of 10 in. */
function plainEstimates(rungs: readonly Rung[]): readonly Estimate[] {
  const [coarsest] = rungs;
  if (coarsest === undefined) return [];
  return rungs.slice(RUNGS_COMPARED + 1).flatMap(({ distance, reading }) => {
    const halfway = rungs.find((rung) => rung.distance <= Math.sqrt(distance * coarsest.distance));
    return halfway === undefined ? [] : [{ height: reading.value, heightError: reading.error + Math.abs(reading.value - halfway.reading.value) }];
  });
}

/** With larger errors than this, a curve that seems not to move at all may be moving. */
const MOST_ERROR_IN_FLAT = 1e-4;

/** One estimate can agree with the next by luck. The curve itself must also be closer to the height further in. */
function isBorneOut({ height, heightError }: Estimate, valued: readonly Rung[]): boolean {
  const awayFrom = (rung: Rung): number => Math.abs(rung.reading.value - height);
  const awayAtFirst = Math.max(...valued.slice(0, RUNGS_COMPARED).map(awayFrom));
  const isJustRounding = (rung: Rung): boolean => awayFrom(rung) <= 2 * (rung.reading.error + heightError);
  if (valued.every(isJustRounding) && valued.slice(0, RUNGS_COMPARED).every((rung) => rung.reading.error <= MOST_ERROR_IN_FLAT * Math.max(1, Math.abs(height)))) return true;
  const clear = valued.filter((rung) => rung.reading.error <= 0.1 * awayAtFirst);
  const closest = clear.slice(RUNGS_COMPARED).slice(-RUNGS_COMPARED);
  return closest.length > 0 && closest.every((rung) => awayFrom(rung) <= 0.5 * awayAtFirst + 2 * (rung.reading.error + heightError));
}

/** The height the curve settles on, if every sign agrees that it does. */
function settledHeight(readAt: ReadAt, rungs: readonly Rung[], largest: number, smallest: number): Estimate | null {
  const valued = rungs.filter((rung) => rung.reading.gap === null);
  const estimates = [...polynomialEstimates(readAt, largest, smallest), ...powerEstimates(valued), ...plainEstimates(valued)];
  const best = estimates.reduce<Estimate | null>((found, next) => (next.heightError < (found?.heightError ?? Infinity) ? next : found), null);
  if (best === null) return null;
  return isBorneOut(best, valued) ? best : null;
}

/**
 * What the curve does as the distance shrinks from largest to smallest. Whether it has values at all is judged from the
 * larger distances: very close to the point, rounding alone can remove them.
 */
export function approachOf(readAt: ReadAt, largest: number, smallest: number): Approach {
  const rungs = rungsBetween(readAt, largest, smallest);
  if (rungs.every((rung) => rung.reading.gap === 'none')) return { kind: 'no-values' };
  const direction = directionOfGrowth(rungs);
  if (direction !== null) return { kind: 'grows', direction };
  const settled = settledHeight(readAt, rungs, largest, smallest);
  return settled === null ? { kind: 'unclear' } : { kind: 'settles', ...settled };
}
