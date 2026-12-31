// A quick look along a curve, by numbers alone: where it crosses, turns, bends, breaks and shoots off. It takes about
// a millisecond, so the window can be chosen while someone is typing. It is only good enough to choose a window and to
// guess how much work a curve will be: what is written on the graph always comes from the core.
import type { Point, RealFunction } from '../core/types.ts';

/** 96 steps to a unit across -10 to 10, so that halves, thirds and quarters are looked at exactly. */
const STEPS = 1920;
const HALVINGS = 60;
/** Enough to tell a meeting from an asymptote, whose gap grows a thousandfold in ten halvings. */
const MEETING_HALVINGS = 16;
/** A curve that breaks this often is not one whose every break matters to the window. */
const MOST_BREAKS_LOOKED_AT = 200;
/** A change smaller than this share of the height is rounding, not the shape of the curve. */
const ROUNDING_SHARE = 1e-12;
const NEARLY_ZERO = 1e-9;
/** A corner bends this many times as sharply as the curve on each side of it. */
const CORNER_SHARPNESS = 1000;
/** How near to a break the curve is asked, as shares of a step, to tell shooting off from stopping. */
const APPROACHES = [1e-1, 1e-3, 1e-5, 1e-7] as const;
/** So many steps from where a curve shoots off, a place seen may be only the climb, looked at in steps too long for it. */
const BESIDE_POLE_STEPS = 2;
/** How close to a pole two curves are compared, as a share of a step. */
const POLE_EDGE_SHARE = 1e-9;

export interface Scan {
  readonly curve: RealFunction;
  /** Crossings, turns, bends, corners, holes and ends of the curve. */
  readonly places: readonly Point[];
  readonly roots: readonly number[];
  /** Where the curve shoots off up or down. */
  readonly poles: readonly number[];
  readonly hasValues: boolean;
  /** The lowest and highest heights seen. Infinity the wrong way round when there are none. */
  readonly lowest: number;
  readonly highest: number;
  /** How many times it turns or breaks: a measure of the work it will be. */
  readonly turnCount: number;
  readonly heights: readonly number[];
}

const placeAt = (from: number, to: number, index: number): number => from + ((to - from) * index) / STEPS;

/** Whether the curve grows without end as it nears x from one side. */
function shootsOff(curve: RealFunction, x: number, side: 1 | -1, step: number): boolean {
  const [first = NaN, second = NaN, third = NaN, fourth = NaN] = APPROACHES.map((share) => curve(x + side * share * step));
  if (![first, second, third, fourth].every(Number.isFinite)) return false;
  const later = Math.abs(fourth - third);
  const earlier = Math.abs(third - second);
  return Math.abs(fourth) > Math.abs(second) && later >= 0.5 * earlier && earlier > NEARLY_ZERO * Math.max(1, Math.abs(third));
}

/** Halves a gap until its two ends all but touch, keeping what isLeft says is true of the left end. */
function closeIn(left: number, right: number, isLeft: (x: number) => boolean, halvings = HALVINGS): readonly [number, number] {
  let low = left;
  let high = right;
  for (let halving = 0; halving < halvings; halving += 1) {
    const middle = (low + high) / 2;
    if (middle === low || middle === high) break;
    if (isLeft(middle)) low = middle;
    else high = middle;
  }
  return [low, high];
}

/** The x between two others where the curve is furthest from 0, for a spike that keeps its sign. */
function peakBetween(curve: RealFunction, left: number, right: number): number {
  let low = left;
  let high = right;
  const size = (x: number): number => {
    const height = curve(x);
    return Number.isFinite(height) ? Math.abs(height) : Infinity;
  };
  for (let round = 0; round < HALVINGS; round += 1) {
    const third = (high - low) / 3;
    if (size(low + third) < size(high - third)) low += third;
    else high -= third;
  }
  return (low + high) / 2;
}

export function scan(curve: RealFunction, from: number, to: number): Scan {
  const step = (to - from) / STEPS;
  const at = (index: number): number => placeAt(from, to, index);
  const heights = Array.from({ length: STEPS + 1 }, (_, index) => curve(at(index)));
  const heightAt = (index: number): number => heights[index] ?? NaN;
  const has = (index: number): boolean => Number.isFinite(heightAt(index));
  const places: Point[] = [];
  const roots: number[] = [];
  const poles: number[] = [];
  /** Gaps between two neighbours that the curve does not run through. */
  const broken = new Set<number>();
  let breaksLeft = MOST_BREAKS_LOOKED_AT;

  const addRoot = (x: number): void => {
    roots.push(x);
    places.push({ x, y: 0 });
  };

  /** One place without a value has a gap on each side of it, and is still one pole. */
  const addPole = (x: number): void => {
    if (!poles.some((pole) => Math.abs(pole - x) <= step)) poles.push(x);
  };

  const lookAtGap = (index: number): void => {
    const [left, right] = [at(index), at(index + 1)];
    if (has(index) !== has(index + 1)) {
      broken.add(index);
      if ((breaksLeft -= 1) < 0) return;
      const side = has(index) ? -1 : 1;
      const ends = closeIn(left, right, (x) => Number.isFinite(curve(x)) === has(index));
      const edge = side === -1 ? ends[0] : ends[1];
      if (shootsOff(curve, edge, side, step)) addPole(edge);
      else if (Math.abs(curve(edge)) > 1e-6) places.push({ x: edge, y: curve(edge) });
      // Where e^x has grown too big to hold, 1/e^x stops with a height that only looks like 0, and is no end at all.
      else if (Math.abs(heightAt(side === -1 ? index : index + 1)) > NEARLY_ZERO) addRoot(edge);
      return;
    }
    const [before, after] = [heightAt(index), heightAt(index + 1)];
    if (!has(index) || before * after >= 0) return;
    if ((breaksLeft -= 1) < 0) return;
    const isPositiveFirst = before > 0;
    const [low, high] = closeIn(left, right, (x) => (curve(x) > 0) === isPositiveFirst);
    // One end may have landed on the very place that has no value.
    const near = Math.max(...[curve(low), curve(high)].filter(Number.isFinite).map(Math.abs));
    if (near <= Math.min(Math.abs(before), Math.abs(after))) return addRoot(low);
    broken.add(index);
    // The lower of the two: a step may land on the pole itself, where rounding leaves a height of 10^16 and not none.
    if (near > 1000 * Math.max(1, Math.min(Math.abs(before), Math.abs(after)))) addPole(low);
  };

  let turnCount = 0;
  let lastBend = 0;
  for (let index = 0; index <= STEPS; index += 1) {
    if (index < STEPS) lookAtGap(index);
    const [before, height, after] = [heightAt(index - 1), heightAt(index), heightAt(index + 1)];
    // A run of zeros is a height too small to hold, such as e^x far to the left, and not a crossing.
    if (height === 0 && before !== 0 && after !== 0) addRoot(at(index));
    if (!has(index - 1) || !has(index) || !has(index + 1) || broken.has(index - 1) || broken.has(index)) {
      lastBend = 0;
      continue;
    }
    const least = ROUNDING_SHARE * (1 + Math.max(Math.abs(before), Math.abs(height), Math.abs(after)));
    const [rise, fall] = [height - before, after - height];
    const bend = fall - rise;
    if (rise * fall <= 0 && Math.abs(bend) > least && rise !== 0) {
      turnCount += 1;
      const isSpike = Math.abs(height) >= Math.abs(before) && Math.abs(height) >= Math.abs(after);
      const peak = isSpike && breaksLeft > 0 ? peakBetween(curve, at(index - 1), at(index + 1)) : NaN;
      if (isSpike) breaksLeft -= 1;
      if (Number.isFinite(peak) && (shootsOff(curve, peak, 1, step) || shootsOff(curve, peak, -1, step))) {
        addPole(peak);
        broken.add(index - 1).add(index);
        lastBend = 0;
        continue;
      }
      places.push({ x: at(index), y: height });
    }
    if (Math.abs(bend) <= 4 * least) continue;
    if (lastBend * bend < 0) places.push({ x: at(index), y: height });
    lastBend = bend;
    const [bendBefore, bendAfter] = [heightAt(index - 4) - 2 * heightAt(index - 3) + heightAt(index - 2), heightAt(index + 2) - 2 * heightAt(index + 3) + heightAt(index + 4)];
    if (Math.abs(bend) > 1e-9 * (1 + Math.abs(height)) && Math.abs(bend) > CORNER_SHARPNESS * Math.max(Math.abs(bendBefore), Math.abs(bendAfter))) places.push({ x: at(index), y: height });
  }

  // One point missing on its own: a hole, unless the curve shoots off there.
  heights.forEach((_, index) => {
    if (has(index) || !has(index - 1) || !has(index + 1) || poles.some((pole) => Math.abs(pole - at(index)) <= step)) return;
    places.push({ x: at(index), y: (heightAt(index - 1) + heightAt(index + 1)) / 2 });
  });

  // Beside a pole, a turn or bend that is higher than the curve a little further out is only part of the climb.
  const isPartOfClimb = ({ x, y }: Point): boolean => {
    const pole = y === 0 ? undefined : poles.find((near) => Math.abs(near - x) <= BESIDE_POLE_STEPS * step);
    return pole !== undefined && Math.abs(y) > Math.abs(curve(pole + (x < pole ? -3 : 3) * BESIDE_POLE_STEPS * step));
  };

  const real = heights.filter(Number.isFinite);
  return {
    curve, places: places.filter((place) => !isPartOfClimb(place)), roots, poles, heights, hasValues: real.length > 0,
    lowest: real.reduce((least, height) => Math.min(least, height), Infinity),
    highest: real.reduce((most, height) => Math.max(most, height), -Infinity),
    turnCount: turnCount + broken.size,
  };
}

/** Where two curves already looked at over the same range meet, crossing or only touching. */
export function meetingPlaces(first: Scan, second: Scan, from: number, to: number): readonly Point[] {
  const gaps = first.heights.map((height, index) => height - (second.heights[index] ?? NaN));
  // The same curve twice meets everywhere, which is no place at all.
  if (gaps.filter((gap) => gap === 0).length > STEPS / 10) return [];
  const step = (to - from) / STEPS;
  const poles = [...new Set([...first.poles, ...second.poles])].sort((one, other) => one - other);
  let poleCount = 0;
  const gapAt = (x: number): number => first.curve(x) - second.curve(x);
  /** A gap that changes sign closes to nothing where they cross, and grows where one of them shoots off. */
  const crossingIn = (left: number, right: number): readonly Point[] => {
    const [atLeft, atRight] = [gapAt(left), gapAt(right)];
    if (!(atLeft * atRight < 0)) return [];
    const [low, high] = closeIn(left, right, (x) => (gapAt(x) > 0) === atLeft > 0, MEETING_HALVINGS);
    const x = Math.abs(gapAt(low)) <= Math.abs(gapAt(high)) ? low : high;
    return Math.abs(gapAt(x)) <= Math.min(Math.abs(atLeft), Math.abs(atRight)) ? [{ x, y: first.curve(x) }] : [];
  };
  return gaps.flatMap((gap, index): readonly Point[] => {
    const [x, nextX] = [placeAt(from, to, index), placeAt(from, to, index + 1)];
    const next = gaps[index + 1] ?? NaN;
    const before = gaps[index - 1] ?? NaN;
    const height = first.heights[index] ?? NaN;
    const firstPole = poleCount;
    while ((poles[poleCount] ?? Infinity) <= nextX) poleCount += 1;
    if (gap === 0) return [{ x, y: height }];
    // They may meet in the very step where one of them shoots off, so each side of the pole is looked at.
    const polesHere = poles.slice(firstPole, poleCount);
    if (index < STEPS && polesHere.length > 0) {
      const edge = POLE_EDGE_SHARE * step;
      const starts = [x, ...polesHere.map((pole) => pole + edge)];
      const ends = [...polesHere.map((pole) => pole - edge), nextX];
      return starts.flatMap((start, part) => crossingIn(start, ends[part] ?? start));
    }
    if (gap * next < 0) return crossingIn(x, nextX);
    const bend = before - 2 * gap + next;
    const isLeast = Math.abs(gap) <= Math.abs(before) && Math.abs(gap) <= Math.abs(next);
    const touches = isLeast && before * next > 0 && Math.abs(gap - (next - before) ** 2 / (8 * bend)) <= 1e-6 * (1 + Math.abs(height));
    return touches ? [{ x, y: height }] : [];
  });
}
