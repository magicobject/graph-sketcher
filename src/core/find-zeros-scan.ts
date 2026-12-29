// The search for zeros of a function and its derivatives together (spec 2.5). The zeros of each derivative are looked at
// as places where the function before it may touch or just miss the axis, so that close pairs of zeros are not overlooked.
import { recogniseExact } from './format.ts';
import type { Zero } from './find-zeros.ts';
import type { Interval, RealFunction } from './types.ts';

export type Sign = 1 | -1;

/** A function to search: the curve, its derivative, and so on. */
export interface Level {
  readonly valueAt: RealFunction;
  /** How far the value at x can be out through rounding, when x itself may be out by xError. Infinity: it says nothing. */
  readonly errorAt: (x: number, xError: number) => number;
  /** How much work one value is, in additions. */
  readonly cost: number;
  /** Zeros known from the way the expression is written. */
  readonly knownZeros: readonly number[];
}

export interface FoundZero extends Zero {
  /** How far out x may be. */
  readonly xError: number;
  /** The sign just before and just after. */
  readonly signBefore: Sign;
  readonly signAfter: Sign;
}

/** 0: on the axis, to within rounding, for some way. null: no value. */
export type SignAtEnd = Sign | 0 | null;

/** What one level does between two cuts. */
export interface LevelOnStretch {
  readonly zeros: readonly FoundZero[];
  readonly firstSign: SignAtEnd;
  readonly lastSign: SignAtEnd;
}

export interface ScannedStretch {
  readonly from: number;
  readonly to: number;
  /** In the order of the levels given. */
  readonly levels: readonly LevelOnStretch[];
}

export interface Scan {
  readonly stretches: readonly ScannedStretch[];
  /** False when the curve wiggles too fast to follow, so zeros have been missed. */
  readonly isComplete: boolean;
}

/** Points in the range to begin with, shared between its stretches, and the least for one stretch. */
const STARTING_POINTS = 400;
const LEAST_POINTS_ON_STRETCH = 16;
/** Distances from an end run from 1e-1 of the width to 1e-9 of it (or 1e-9, if that is less), by half a power of 10. */
const CLOSEST_TO_END = 1e-9;
/** The search goes a little beyond the range, so that a zero at its very edge is seen from both sides. */
const PADDING_POINTS = 24;
const LEAST_PADDING = 0.5;
/** A range wider than this also gets a close look at -10 to 10 and points thinning out from there. */
const WIDE_RANGE = 40;
const HOME_HALF_WIDTH = 10;
const HOME_POINTS = 200;
const POINTS_PER_POWER_OF_TEN = 16;

/** How far a curve may be from the cubic through two points and their gradients before it is looked at more closely. */
const FOLLOWING_TOLERANCE = 0.05;
const DEEPEST_SPLIT = 40;
const DEEPEST_SPLIT_AT_GAP = 6;
const SPLITS_BEFORE_ROUNDING_CHECK = 2;

const X_ROUNDING = 4 * Number.EPSILON;
/** A value counts as rounding if it is no more than this many times its error. */
const ERROR_MARGIN = 2;
const SNAP_TOLERANCE = 1e-12;
/** A place counts as in the range if it is outside by no more than this many times its error. */
const ERRORS_AT_EDGE = 4;
/** Nothing closer to a cut than this is looked at: it is the cut itself, seen through rounding. */
const TOO_CLOSE_TO_CUT = 1e-10;
/** At a zero the error is small beside the curve nearby. Next to a hole it is not, and the value there means nothing. */
const MOST_ERROR_AT_ZERO = 1e-3;
const STOPS_NEARBY = 8;
/** Joining two points by a cubic has a rounding error of its own. */
const CUBIC_ROUNDING = 1e-13;
/** Near the smallest numbers a computer can hold, values move in steps: e^-745. There is nothing to follow there. */
const UNDERFLOW = 1e-290;
/** Working out an error takes about as long as this many values. */
const ERROR_COST = 8;
/** The same for keeping a place that was looked at, and for closing in on a zero and finding its exact value, in additions. */
const LOOK_COST = 60;
const ZERO_COST = 2_000;
/** More points than this in a row that are zero to within rounding, with no better evidence, are not one zero. */
const MOST_UNSURE_POINTS = 2;
/** More than this next to a cut is a flat stretch on the axis, not rounding close to the cut. */
const MOST_UNSURE_POINTS_AT_CUT = 40;

/** Further out than this neighbouring computer numbers are wider apart than any feature. */
const FURTHEST_X = 1e15;

/** The range cut down to numbers that can be worked with, or null if there is nothing in it. */
export function searchableRange(range: Interval): { readonly from: number; readonly to: number } | null {
  const from = Math.max(range.from, -FURTHEST_X);
  const to = Math.min(range.to, FURTHEST_X);
  return from < to ? { from, to } : null;
}

/** How far beyond each end of the range the search goes. */
export function paddingFor(from: number, to: number): number {
  return Math.max(LEAST_PADDING, (to - from) / 4);
}

export const isInRange = (x: number, range: Interval, xError = 0): boolean => {
  const allowance = SNAP_TOLERANCE * Math.max(1, Math.abs(x)) + ERRORS_AT_EDGE * xError;
  const isAfterStart = range.includesFrom ? x >= range.from - allowance : x > range.from + allowance;
  return isAfterStart && (range.includesTo ? x <= range.to + allowance : x < range.to - allowance);
};

/** The exact value next to x if there is one, so that a root at 1 is at 1. */
export function snapped(x: number): number {
  const exact = recogniseExact(x)?.value ?? x;
  return exact === 0 ? 0 : exact;
}

/** How much f changes if x is out by xError. Next to a turning point that is almost nothing, however large its terms are. */
export function movementAround(f: RealFunction, x: number, xError: number): number {
  if (xError === 0) return 0;
  const value = f(x);
  const moves = [f(x - xError), f(x + xError)].map((moved) => Math.abs(moved - value)).filter((move) => !Number.isNaN(move));
  return Math.max(0, ...moves);
}

// ---------- Where to look ----------

interface Section { readonly from: number; readonly to: number; readonly cutAtFrom: boolean; readonly cutAtTo: boolean }

/** Spread evenly, but not regularly: regular points could all fall on the zeros of a wave. */
function spreadPoints(from: number, to: number, count: number): readonly number[] {
  const spacing = (to - from) / count;
  const goldenRatio = 0.6180339887498949;
  return Array.from({ length: count }, (_, index) => from + spacing * (index + 0.5 + 0.7 * (((index + 1) * goldenRatio) % 1) - 0.35));
}

/** Points just beyond the range, and in a wide range a closer look near 0, where most curves have their features. */
function extraPoints(from: number, to: number): readonly number[] {
  const points: number[] = [];
  const padding = paddingFor(from, to);
  for (let step = 0; step < PADDING_POINTS; step += 1) {
    const distance = padding * 10 ** (-step / 3);
    points.push(from - distance, to + distance);
  }
  if (to - from > WIDE_RANGE) {
    points.push(...spreadPoints(-HOME_HALF_WIDTH, HOME_HALF_WIDTH, HOME_POINTS));
    const furthest = Math.max(Math.abs(from), Math.abs(to));
    const ratio = 10 ** (1 / POINTS_PER_POWER_OF_TEN);
    for (let size = HOME_HALF_WIDTH; size < furthest; size *= ratio) points.push(-size, size);
  }
  return points;
}

function startingPoints(section: Section, from: number, to: number, extra: readonly number[]): readonly number[] {
  const inside = { from: Math.max(section.from, from), to: Math.min(section.to, to) };
  const points: number[] = [...extra];
  if (inside.from < inside.to) {
    const share = Math.ceil((STARTING_POINTS * (inside.to - inside.from)) / (to - from));
    points.push(inside.from, inside.to, ...spreadPoints(inside.from, inside.to, Math.max(LEAST_POINTS_ON_STRETCH, share)));
  }
  const width = Math.min(section.to - section.from, to - from);
  for (let distance = width / 10; distance > CLOSEST_TO_END * Math.min(1, width); distance /= Math.sqrt(10)) {
    if (section.cutAtFrom) points.push(section.from + distance);
    if (section.cutAtTo) points.push(section.to - distance);
  }
  const wanted = points.filter((x) => x > section.from && x < section.to).sort((first, second) => first - second);
  return wanted.filter((x, index) => x !== wanted[index - 1]);
}

// ---------- Following the curve ----------

/** A place looked at, with the value of every level there. */
interface Look { readonly x: number; readonly values: readonly number[] }

/** How far the level is, at x, from the cubic through both ends, compared with how much it moves. */
function missesCubic(level: number, start: Look, end: Look, middle: Look): number {
  const startValue = start.values[level] ?? NaN;
  const endValue = end.values[level] ?? NaN;
  const width = end.x - start.x;
  const startRise = (start.values[level + 1] ?? NaN) * width;
  const endRise = (end.values[level + 1] ?? NaN) * width;
  const along = (middle.x - start.x) / width;
  const cubic =
    startValue * (1 + 2 * along) * (1 - along) ** 2 + startRise * along * (1 - along) ** 2 +
    endValue * along ** 2 * (3 - 2 * along) + endRise * along ** 2 * (along - 1);
  const miss = Math.abs((middle.values[level] ?? NaN) - cubic);
  const movement = Math.max(Math.abs(endValue - startValue), Math.abs(startRise), Math.abs(endRise));
  return miss <= FOLLOWING_TOLERANCE * movement + CUBIC_ROUNDING * (Math.abs(startValue) + Math.abs(endValue)) + UNDERFLOW ? 0 : miss;
}

/** Adds points until each level that has a gradient is followed closely, or the limit is reached. */
function follow(levels: readonly Level[], starting: readonly Look[], from: number, to: number, lookAt: (x: number) => Look | null): { readonly looks: readonly Look[]; readonly isComplete: boolean } {
  const looks: Look[] = [];
  let isComplete = true;
  const levelsToFollow = Math.min(2, levels.length - 1);

  const isFollowed = (start: Look, end: Look, middle: Look, depth: number): boolean => {
    for (let level = 0; level < levelsToFollow; level += 1) {
      const miss = missesCubic(level, start, end, middle);
      if (miss === 0) continue;
      if (Number.isNaN(miss)) {
        if (depth < DEEPEST_SPLIT_AT_GAP && !Number.isNaN(start.values[level] ?? NaN) !== !Number.isNaN(end.values[level] ?? NaN)) return false;
        continue;
      }
      if (depth >= SPLITS_BEFORE_ROUNDING_CHECK) {
        const error = (levels[level]?.errorAt(middle.x, 0) ?? 0) + (levels[level + 1]?.errorAt(middle.x, 0) ?? 0) * (end.x - start.x);
        if (miss <= 10 * error) continue;
      }
      return false;
    }
    return true;
  };

  const fill = (start: Look, end: Look, depth: number): void => {
    const width = end.x - start.x;
    if (!isComplete || depth > DEEPEST_SPLIT || width <= 64 * X_ROUNDING * Math.abs(end.x)) return;
    const middle = lookAt(start.x + 0.5 * width);
    const quarter = lookAt(start.x + 0.27 * width);
    if (middle === null || quarter === null) {
      isComplete = false;
      return;
    }
    if (isFollowed(start, end, middle, depth) && isFollowed(start, end, quarter, depth)) {
      looks.push(quarter, middle);
      return;
    }
    fill(start, middle, depth + 1);
    looks.push(middle);
    fill(middle, end, depth + 1);
  };

  starting.forEach((look, index) => {
    const before = starting[index - 1];
    if (before !== undefined && before.x >= from && look.x <= to) fill(before, look, 0);
    looks.push(look);
  });
  return { looks, isComplete };
}

// ---------- Closing in ----------

/** Brent's method: the zero between two points where f has opposite signs. null if f has a gap or a pole there instead. */
export function closeInOnZero(f: RealFunction, from: number, to: number): number | null {
  let [before, best] = [from, to];
  let [beforeValue, bestValue] = [f(from), f(to)];
  if (beforeValue === 0) return from;
  if (bestValue === 0) return to;
  if (!(beforeValue * bestValue < 0 || Math.sign(beforeValue) === -Math.sign(bestValue))) return null;
  const largest = Math.max(Math.abs(beforeValue), Math.abs(bestValue));
  let [opposite, oppositeValue] = [before, beforeValue];
  let step = best - before;
  let lastStep = step;
  for (let round = 0; round < 200; round += 1) {
    if (Math.sign(bestValue) === Math.sign(oppositeValue)) {
      [opposite, oppositeValue] = [before, beforeValue];
      step = best - before;
      lastStep = step;
    }
    if (Math.abs(oppositeValue) < Math.abs(bestValue)) {
      [before, best, opposite] = [best, opposite, best];
      [beforeValue, bestValue, oppositeValue] = [bestValue, oppositeValue, bestValue];
    }
    const closeEnough = Number.EPSILON * Math.abs(best);
    const half = (opposite - best) / 2;
    if (Math.abs(half) <= closeEnough || bestValue === 0) return Math.abs(bestValue) <= largest ? best : null;
    if (Math.abs(lastStep) >= closeEnough && Math.abs(beforeValue) > Math.abs(bestValue)) {
      const ratio = bestValue / beforeValue;
      let top: number;
      let bottom: number;
      if (before === opposite) {
        top = 2 * half * ratio;
        bottom = 1 - ratio;
      } else {
        const beforeRatio = beforeValue / oppositeValue;
        const bestRatio = bestValue / oppositeValue;
        top = ratio * (2 * half * beforeRatio * (beforeRatio - bestRatio) - (best - before) * (bestRatio - 1));
        bottom = (beforeRatio - 1) * (bestRatio - 1) * (ratio - 1);
      }
      if (top > 0) bottom = -bottom;
      else top = -top;
      const isGoodStep = 2 * top < Math.min(3 * half * bottom - Math.abs(closeEnough * bottom), Math.abs(lastStep * bottom));
      lastStep = isGoodStep ? step : half;
      step = isGoodStep ? top / bottom : half;
    } else {
      step = half;
      lastStep = half;
    }
    before = best;
    beforeValue = bestValue;
    best += Math.abs(step) > closeEnough ? step : Math.sign(half) * Math.max(closeEnough, Number.MIN_VALUE);
    bestValue = f(best);
    if (Number.isNaN(bestValue)) return null;
  }
  return null;
}

/** Where f is least between two points: for the last level, which has no derivative to say so. */
function lowestPointBetween(f: RealFunction, from: number, to: number): number {
  const section = 0.3819660112501051;
  let [low, high] = [from, to];
  let left = low + section * (high - low);
  let right = high - section * (high - low);
  let [leftHeight, rightHeight] = [f(left), f(right)];
  for (let round = 0; round < 60 && high - low > X_ROUNDING * Math.abs(high); round += 1) {
    if (leftHeight <= rightHeight) {
      [high, right, rightHeight] = [right, left, leftHeight];
      left = low + section * (high - low);
      leftHeight = f(left);
    } else {
      [low, left, leftHeight] = [left, right, rightHeight];
      right = high - section * (high - low);
      rightHeight = f(right);
    }
  }
  return (low + high) / 2;
}

// ---------- Reading off the zeros of one level ----------

/** A place where the level may be zero: a zero of the next level, or one known from the way it is written. */
interface Candidate { readonly x: number; readonly xError: number; readonly isKnown: boolean }

const isBetterPlaced = (first: Candidate, second: Candidate): boolean =>
  first.isKnown === second.isKnown ? first.xError < second.xError : first.isKnown;

/** From left to right, with only the best placed of any that could be the same place. */
function separateCandidates(candidates: readonly Candidate[]): readonly Candidate[] {
  const separate: Candidate[] = [];
  for (const candidate of [...candidates].sort((first, second) => first.x - second.x)) {
    const last = separate.at(-1);
    const couldBeSame = last !== undefined && candidate.x - last.x <= last.xError + candidate.xError + SNAP_TOLERANCE * Math.max(1, Math.abs(candidate.x));
    if (!couldBeSame) separate.push(candidate);
    else if (isBetterPlaced(candidate, last)) separate[separate.length - 1] = candidate;
  }
  return separate;
}

/** One place in the walk along a stretch. xError is null for an ordinary point, whose x is exact. */
interface Stop { readonly x: number; readonly value: number; readonly candidate: Candidate | null }

/** How much more may be done. It is shared by every part of one scan. */
interface Work { left: number }

function levelOnStretch(level: Level, stops: readonly Stop[], slopeAt: RealFunction | null, work: Work): LevelOnStretch {
  const errorOf = (stop: Stop): number => level.errorAt(stop.x, stop.candidate?.xError ?? 0);
  const isSure = (stop: Stop): boolean => stop.value !== 0 && Math.abs(stop.value) > ERROR_MARGIN * errorOf(stop);
  /** For a place that is not sure to be off the axis: whether it is sure to be on it. */
  const isOnAxis = (stop: Stop, index: number): boolean => {
    const nearby = stops.slice(Math.max(0, index - STOPS_NEARBY), index + STOPS_NEARBY + 1);
    const largest = nearby.reduce((size, { value }) => Math.max(size, Math.abs(value) || 0), 0);
    return Math.abs(stop.value) + errorOf(stop) <= MOST_ERROR_AT_ZERO * largest;
  };
  const signOf = (stop: Stop): Sign => (stop.value > 0 ? 1 : -1);

  const zeros: FoundZero[] = [];
  /** The points passed since the last gap with the same sign as the last of them, and which of them have been checked. */
  let passed: Stop[] = [];
  const checked = new Set<Stop>();
  const onAxis = new Set<Stop>();
  let unsure: Stop[] = [];
  let firstSign: SignAtEnd = null;
  let isAtStart = true;

  const addZero = ({ x, xError, isKnown }: Candidate, signBefore: Sign, signAfter: Sign, from: number, to: number): void => {
    work.left -= ZERO_COST;
    const exact = snapped(x);
    // The typed end of a domain is where it was typed, to the last digit.
    const isBetter = !isKnown || Math.abs(level.valueAt(exact)) <= Math.abs(level.valueAt(x));
    const position = isBetter && exact > from && exact < to ? exact : x;
    zeros.push({ x: position, xError, changesSign: signBefore !== signAfter, signBefore, signAfter });
  };

  /** The place that is zero to within rounding: one known exactly, or the only one. Several could be one zero, or more than one. */
  const placeOnAxis = (): Candidate | null => {
    const candidates = unsure.flatMap((stop) => (stop.candidate !== null && onAxis.has(stop) ? [stop.candidate] : []));
    const known = candidates.filter(({ isKnown }) => isKnown);
    const [only, ...others] = known.length > 0 ? known : candidates;
    return only === undefined || others.length > 0 ? null : only;
  };

  const crossBetween = (start: Stop, end: Stop): void => {
    const candidate = placeOnAxis();
    if (candidate !== null) {
      addZero(candidate, signOf(start), signOf(end), start.x, end.x);
      return;
    }
    if (unsure.length > MOST_UNSURE_POINTS) return;
    const x = closeInOnZero(level.valueAt, start.x, end.x);
    if (x === null) return;
    const slope = Math.abs(slopeAt === null ? (end.value - start.value) / (end.x - start.x) : slopeAt(x));
    const fromSlope = level.errorAt(x, 0) / slope;
    const xError = X_ROUNDING * Math.abs(x) + (Number.isFinite(fromSlope) ? Math.min(fromSlope, end.x - start.x) : 0);
    addZero({ x, xError, isKnown: false }, signOf(start), signOf(end), start.x, end.x);
  };

  for (const [index, stop] of stops.entries()) {
    if (work.left < 0) break;
    if (Number.isNaN(stop.value)) {
      passed = [];
      unsure = [];
      continue;
    }
    const last = passed.at(-1);
    const needsCheck = last === undefined || unsure.length > 0 || stop.candidate !== null || stop.value === 0 || signOf(stop) !== signOf(last);
    if (needsCheck) {
      if (!isSure(stop)) {
        unsure.push(stop);
        if (stop.candidate !== null && isOnAxis(stop, index)) onAxis.add(stop);
        continue;
      }
      checked.add(stop);
    }
    // The sign has changed, so make sure of the points before it too.
    let start = last;
    while (start !== undefined && signOf(start) !== signOf(stop) && !checked.has(start)) {
      if (isSure(start)) {
        checked.add(start);
        break;
      }
      passed.pop();
      unsure.push(start);
      start = passed.at(-1);
    }
    if (start !== undefined && signOf(start) !== signOf(stop)) {
      crossBetween(start, stop);
      passed = [];
    } else if (start !== undefined) {
      const touching = placeOnAxis();
      if (touching !== null) addZero(touching, signOf(stop), signOf(stop), start.x, stop.x);
    }
    if (isAtStart) firstSign = unsure.length > MOST_UNSURE_POINTS_AT_CUT ? 0 : signOf(stop);
    isAtStart = false;
    passed.push(stop);
    unsure = [];
  }
  const lastStop = passed.at(-1);
  if (isAtStart && unsure.length > 0) firstSign = 0;
  if (unsure.length > MOST_UNSURE_POINTS_AT_CUT || (lastStop === undefined && unsure.length > 0)) return { zeros, firstSign, lastSign: 0 };
  return { zeros, firstSign, lastSign: lastStop === undefined ? null : signOf(lastStop) };
}

/** Between points where the size of the last level dips without a change of sign, where it is least. */
function dipsIn(level: Level, stops: readonly Stop[]): readonly Candidate[] {
  return stops.flatMap((stop, index) => {
    const before = stops[index - 1];
    const after = stops[index + 1];
    if (before === undefined || after === undefined) return [];
    const size = Math.abs(stop.value);
    const [sizeBefore, sizeAfter] = [Math.abs(before.value), Math.abs(after.value)];
    // At least one neighbour is much larger next to a zero. On a nearly flat stretch neither is.
    const isDip = size < sizeBefore && size <= sizeAfter && size <= 0.5 * Math.max(sizeBefore, sizeAfter) && before.value * after.value > 0 && before.value * stop.value >= 0;
    const isClear = ({ x, value }: Stop): boolean => Math.abs(value) > ERROR_MARGIN * level.errorAt(x, 0);
    if (!isDip || !isClear(before) || !isClear(after)) return [];
    // Below the axis if it goes there at all, which shows that there are two zeros and not one.
    const x = lowestPointBetween((position) => Math.sign(before.value) * level.valueAt(position), before.x, after.x);
    return [{ x, xError: Math.sqrt(Number.EPSILON) * Math.max(Math.abs(x), after.x - before.x), isKnown: false }];
  });
}

/**
 * Looks along the range, and a little beyond it, for the zeros of every level. levels[n + 1] is the derivative of
 * levels[n]. Nothing is searched for across a cut. It stops, and says so, when the work passes the limit, so that a
 * hostile line cannot hold up the page.
 */
export function scanForZeros(levelsGiven: readonly Level[], from: number, to: number, cuts: readonly number[], workLimit: number): Scan {
  const padding = paddingFor(from, to);
  const edges = [from - padding, ...cuts.filter((cut) => cut > from - padding && cut < to + padding), to + padding];
  const extra = extraPoints(from, to);
  const work: Work = { left: workLimit };
  let isComplete = true;
  const levels = levelsGiven.map((level): Level => ({
    ...level,
    valueAt: (x) => {
      work.left -= level.cost;
      return level.valueAt(x);
    },
    errorAt: (x, xError) => {
      work.left -= ERROR_COST * level.cost;
      return level.errorAt(x, xError);
    },
  }));

  const lookAt = (x: number): Look => {
    work.left -= LOOK_COST;
    return { x, values: levels.map((level) => level.valueAt(x)) };
  };
  // Half is kept back for reading off the zeros.
  const lookIfAllowed = (x: number): Look | null => (work.left < workLimit / 2 ? null : lookAt(x));

  const scanStretch = (section: Section): ScannedStretch => {
    if (work.left < 0) {
      isComplete = false;
      return { from: section.from, to: section.to, levels: [] };
    }
    const followed = follow(levels, startingPoints(section, from, to, extra.filter((x) => x > section.from && x < section.to)).map(lookAt), from, to, lookIfAllowed);
    isComplete &&= followed.isComplete;
    const margin = (edge: number): number => TOO_CLOSE_TO_CUT * Math.max(1, Math.abs(edge));
    const found: LevelOnStretch[] = [];
    let candidates: readonly Candidate[] = [];
    for (let index = levels.length - 1; index >= 0; index -= 1) {
      const level = levels[index];
      if (level === undefined) continue;
      const ordinary = followed.looks.map((look): Stop => ({ x: look.x, value: look.values[index] ?? NaN, candidate: null }));
      if (index === levels.length - 1) candidates = dipsIn(level, ordinary);
      const known = level.knownZeros.map((x): Candidate => ({ x, xError: X_ROUNDING * Math.abs(x), isKnown: true }));
      const special = separateCandidates([...candidates, ...known])
        .filter(({ x }) => x > section.from + margin(section.from) && x < section.to - margin(section.to))
        .map((candidate): Stop => ({ x: candidate.x, value: level.valueAt(candidate.x), candidate }))
        .filter(({ value }) => !Number.isNaN(value));
      // Two zeros close together need a look between them, or they would seem to be one.
      const midway = special.slice(1).flatMap((stop, order): Stop[] => {
        const x = (stop.x + (special[order]?.x ?? stop.x)) / 2;
        return x < stop.x ? [{ x, value: level.valueAt(x), candidate: null }] : [];
      });
      const stops = special.length === 0 ? ordinary : [...ordinary, ...special, ...midway].sort((first, second) => first.x - second.x);
      const onStretch = levelOnStretch(level, stops, levels[index + 1]?.valueAt ?? null, work);
      found.unshift(onStretch);
      candidates = onStretch.zeros.map(({ x, xError }) => ({ x, xError, isKnown: false }));
    }
    isComplete &&= work.left >= 0;
    return { from: section.from, to: section.to, levels: found };
  };

  const stretches = edges.slice(1).map((edge, index) =>
    scanStretch({ from: edges[index] ?? edge, to: edge, cutAtFrom: index > 0, cutAtTo: index < edges.length - 2 }));
  return { stretches, isComplete };
}

/** What the level does at a cut, judged from the value there and the signs on its two sides. null: not a zero. */
export function zeroAtCut(level: Level, cut: number, before: LevelOnStretch | null, after: LevelOnStretch | null): Zero | null {
  const value = level.valueAt(cut);
  const isZero = value === 0 || Math.abs(value) <= ERROR_MARGIN * level.errorAt(cut, X_ROUNDING * Math.abs(cut));
  if (Number.isNaN(value) || !isZero) return null;
  const signBefore = before?.lastSign ?? null;
  const signAfter = after?.firstSign ?? null;
  // A curve that runs along the axis has no single zero to report.
  if (signBefore === 0 || signAfter === 0) return null;
  return { x: cut, changesSign: signBefore !== null && signAfter !== null && signBefore !== signAfter };
}
