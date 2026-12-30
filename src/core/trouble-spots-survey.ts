// Finds the places where a curve may break and works out what happens at each (spec 2.5).
import { levelsOf, type CurveLevel } from './find-zeros-levels.ts';
import { paddingFor, scanForZeros, searchableRange, snapped, X_ROUNDING, type Scan } from './find-zeros-scan.ts';
import { compile } from './evaluate.ts';
import { innerParts, type Reading } from './trouble-spots-reading.ts';
import { approachOf, type Approach } from './trouble-spots-limit.ts';
import { suspectsIn, zeroOfLine } from './trouble-spots-suspects.ts';
import { substituteParameters } from './references.ts';
import type { TroubleKind } from './trouble-spots.ts';
import type { Expr, ParameterValues, RealFunction, VariableName } from './types.ts';

/** A height and how far out it may be. */
export interface Height { readonly value: number; readonly error: number }

export interface Spot {
  readonly x: number;
  /** How far out x may be. */
  readonly xError: number;
  readonly kind: TroubleKind;
  /** The curve's own value there, or null if it has none. */
  readonly ownHeight: Height | null;
  /** Where the curve is heading from both sides, for a hole. */
  readonly holeHeight: Height | null;
  /** The gradient found from the two sides, for a smooth spot. null if there is none, as where the curve crosses straight up. */
  readonly slope: Height | null;
}

export interface ValuedStretch { readonly from: number; readonly to: number }

/** All that is known about where a curve breaks, over the range and a little beyond it. */
export interface Survey {
  readonly variable: VariableName;
  /** The part searched. */
  readonly from: number;
  readonly to: number;
  /** The curve and its derivatives. */
  readonly levels: readonly CurveLevel[];
  /** True if a derivative was too long to work out, so it is not among the levels. */
  readonly isGivenUp: boolean;
  /** Every place looked at, whether or not anything is wrong there, left to right. */
  readonly cuts: readonly number[];
  readonly spots: readonly Spot[];
  /** True if some part of the curve may break but no place where it does could be found, so there is no telling what kind of break it is. */
  readonly hasUnseenBreaks: boolean;
  /** The gaps between cuts on which the curve has values. */
  readonly valued: readonly ValuedStretch[];
  /** False when there are too many spots to find them all. */
  readonly isComplete: boolean;
}

interface Place { readonly x: number; readonly xError: number }

const SAME_PLACE = 1e-10;
const JUMP_SHARE = 1e-5;
const CORNER_SHARE = 1e-4;
/** A difference smaller than this, compared with the curve a little way off, is not one a student could see or an exam ask for. */
const UNSEEN_SHARE = 1e-7;
const ERRORS_APART = 4;
const WIDEST_LOOK = 0.1;
const CLOSEST_LOOK = 1e-12;
const CLOSEST_LOOK_AT_ZERO = 1e-100;
/** A value more uncertain than this, for its size, is no value. */
const MOST_VALUE_ERROR = 0.1;

/** Derivatives longer than this are left out of the search for one place. The more there is to look at, the shorter they must be. */
const LONGEST_DERIVATIVE = 400;
const SHORTEST_LIMIT = 60;
const WORK_FOR_EACH_PART = 20_000;
/** The work allowed for finding all the places, in additions: about a tenth of a second. */
const PLACES_WORK = 20_000_000;
/** The same for finding the breaks along the whole x-axis, which are few unless there is no end to them. */
const BREAKS_WORK = 3_000_000;
/** A search with too much in it is tried again on these shares of the range. The last makes the whole x-axis into -50 to 50. */
const SMALLER_SHARES = [1e-3, 1e-6, 1e-9, 5e-11];
/** Enough to find the zeros of a wave such as sin x from -50 to 50. A curve with more suspects than this cannot have so much for each. */
const LEAST_WORK = 1_200_000;
const MOST_SUSPECTS_FOR_LEAST_WORK = 8;
/** Looking into one place takes about as much work as this many values. Together they set how many can be looked into. */
const INSPECTION_WORK = 60_000;
const LEAST_PLACES = 50;
const MOST_PLACES = 6_000;
const LONGEST_DERIVATIVE_FOR_SLOPES = 1_000;

const POINTS_ALONG_STRETCH = [0.5, 0.31, 0.77, 0.1, 0.9, 1e-2, 0.99, 1e-3, 0.999];

/** The letter the curve is drawn against: x, unless the expression is in y, t or theta. */
function variableOf(expr: Expr): VariableName {
  const find = (part: Expr): VariableName | null => {
    if (part.kind === 'variable') return part.name;
    for (const inner of innerParts(part)) {
      const found = find(inner);
      if (found !== null) return found;
    }
    return null;
  };
  return find(expr) ?? 'x';
}

function hasReference(expr: Expr): boolean {
  return expr.kind === 'reference' || innerParts(expr).some(hasReference);
}

/** Puts together places found from different suspects, keeping the one placed best. */
function mergePlaces(places: readonly Place[]): readonly Place[] {
  const merged: Place[] = [];
  for (const place of [...places].sort((first, second) => first.x - second.x)) {
    const last = merged.at(-1);
    if (last === undefined || place.x - last.x > SAME_PLACE * Math.max(1, Math.abs(place.x)) + last.xError + place.xError) merged.push(place);
    else if (place.xError < last.xError) merged[merged.length - 1] = place;
  }
  return merged;
}

/** Where a student is most likely to be looking: near 0, or the middle of a range without 0 in it. */
const middleOf = (from: number, to: number): number => (from < 0 && to > 0 ? 0 : (from + to) / 2);

function nearestPlaces(places: readonly Place[], count: number, middle: number): readonly Place[] {
  const byDistance = [...places].sort((first, second) => Math.abs(first.x - middle) - Math.abs(second.x - middle));
  return byDistance.slice(0, count).sort((first, second) => first.x - second.x);
}

/** The zeros of one suspect. If there are too many to find, those in a much smaller part of the range, to show what kind they are. */
function zerosOfSuspect(levels: readonly CurveLevel[], from: number, to: number, cuts: readonly number[], workLimit: number, leastWork: number): { readonly zeros: readonly Place[]; readonly isComplete: boolean } {
  const zerosIn = (scan: Scan): readonly Place[] => scan.stretches.flatMap((stretch) => stretch.levels[0]?.zeros ?? []);
  const whole = scanForZeros(levels, from, to, cuts, workLimit);
  if (whole.isComplete) return { zeros: zerosIn(whole), isComplete: true };
  const middle = middleOf(from, to);
  for (const share of SMALLER_SHARES) {
    const halfWidth = ((to - from) / 2) * share;
    const [near, far] = [Math.max(from, middle - halfWidth), Math.min(to, middle + halfWidth)];
    const part = scanForZeros(levels, near, far, cuts.filter((cut) => cut > near && cut < far), Math.max(leastWork, workLimit / SMALLER_SHARES.length));
    if (part.isComplete) return { zeros: zerosIn(part), isComplete: false };
  }
  return { zeros: zerosIn(whole), isComplete: false };
}

/** The zero of a line, at the exact value beside it if the line is no further from 0 there. */
function placeOfZero(line: Expr, variable: VariableName, zero: number): Place {
  const heightAt = compile(line, variable, {});
  const exact = snapped(zero);
  return { x: Math.abs(heightAt(exact)) <= Math.abs(heightAt(zero)) ? exact : zero, xError: X_ROUNDING * Math.abs(zero) };
}

/** Where a curve may break, over the whole of the x-axis. */
export interface Breaks {
  /** Some of them, if there is no end to them. */
  readonly places: readonly number[];
  readonly isComplete: boolean;
}

interface FoundPlaces { readonly places: readonly Place[]; readonly isComplete: boolean; readonly hasUnseenBreaks: boolean }

function findPlaces(expr: Expr, variable: VariableName, from: number, to: number, mostPlaces: number, work = PLACES_WORK): FoundPlaces {
  let places: readonly Place[] = [];
  let isComplete = true;
  let hasUnseenBreaks = false;
  const suspects = suspectsIn(expr);
  const workForEach = work / suspects.length;
  const leastWork = suspects.length <= MOST_SUSPECTS_FOR_LEAST_WORK ? LEAST_WORK : 0;
  const partLimit = Math.min(LONGEST_DERIVATIVE, Math.max(SHORTEST_LIMIT, workForEach / WORK_FOR_EACH_PART));
  for (const suspect of suspects) {
    const onlyZero = zeroOfLine(suspect);
    if (onlyZero !== null) {
      const padding = paddingFor(from, to);
      if (onlyZero > from - padding && onlyZero < to + padding) places = mergePlaces([...places, placeOfZero(suspect, variable, onlyZero)]);
      continue;
    }
    const { levels } = levelsOf(suspect, variable, 2, partLimit);
    if (places.length > mostPlaces) break;
    const found = zerosOfSuspect(levels, from, to, places.map((place) => place.x), workForEach, leastWork);
    isComplete &&= found.isComplete;
    hasUnseenBreaks ||= !found.isComplete && found.zeros.length === 0;
    places = mergePlaces([...places, ...found.zeros]);
  }
  return places.length > mostPlaces ? { places: nearestPlaces(places, mostPlaces, middleOf(from, to)), isComplete: false, hasUnseenBreaks } : { places, isComplete, hasUnseenBreaks };
}

const isValued = ({ value, error, gap }: Reading): boolean => gap === null && error <= MOST_VALUE_ERROR * Math.max(1, Math.abs(value));

/** Whether two heights or gradients, one from each side, are really different. */
function isDifferent(before: Height, after: Height, share: number, sizeNearby: number): boolean {
  const difference = Math.abs(before.value - after.value);
  const larger = Math.max(Math.abs(before.value), Math.abs(after.value));
  return difference > share * larger && difference > ERRORS_APART * (before.error + after.error) && difference > UNSEEN_SHARE * sizeNearby;
}

const heightOf = (approach: Extract<Approach, { kind: 'settles' }>): Height => ({ value: approach.height, error: approach.heightError });
const between = (before: Height, after: Height): Height => {
  // The side known better counts for more.
  const better = before.error <= after.error ? before : after;
  return { value: before.error > 0 && after.error > 0 && Math.max(before.error, after.error) < 4 * better.error ? (before.value + after.value) / 2 : better.value, error: better.error };
};

function inspect(levels: readonly CurveLevel[], place: Place, roomBefore: number, roomAfter: number): Spot | null {
  const [curve, next] = levels;
  if (curve === undefined) return null;
  const derivative = next !== undefined && next.cost <= LONGEST_DERIVATIVE_FOR_SLOPES ? next : undefined;
  const { x, xError } = place;
  const closest = x === 0 ? CLOSEST_LOOK_AT_ZERO : Math.max(CLOSEST_LOOK * Math.abs(x), 10 * xError);
  const widest = Math.max(WIDEST_LOOK, 1e-7 * Math.abs(x));
  const lookBefore = Math.min(widest, roomBefore / 4);
  const lookAfter = Math.min(widest, roomAfter / 4);

  const before = approachOf((distance) => curve.read(x - distance, 0), lookBefore, closest);
  const after = approachOf((distance) => curve.read(x + distance, 0), lookAfter, closest);
  if (before.kind === 'no-values' && after.kind === 'no-values') return null;

  const own = curve.read(x, xError);
  const ownHeight = isValued(own) ? { value: curve.valueAt(x), error: own.error } : null;
  // At an edge such as the end of a domain, rounding in x can leave the reading a value and the curve none.
  const height = ownHeight === null || !Number.isNaN(ownHeight.value) ? ownHeight : { value: own.value, error: own.error };
  const spot = (kind: TroubleKind, found: Partial<Spot> = {}): Spot => ({ x, xError, kind, ownHeight: height, holeHeight: null, slope: null, ...found });

  // x^0.01 is as steep at 0 as anything that can be typed, but it has a value there, so it goes no further.
  if (height === null && (before.kind === 'grows' || after.kind === 'grows')) return spot('asymptote');
  if (before.kind === 'no-values' || after.kind === 'no-values') return spot('edge');

  const sizeNearby = (read: CurveLevel['read']): number =>
    Math.max(...[read(x - lookBefore, 0), read(x + lookAfter, 0)].map((reading) => (reading.gap === null ? Math.abs(reading.value) : 0)));
  if (before.kind === 'settles' && after.kind === 'settles') {
    if (isDifferent(heightOf(before), heightOf(after), JUMP_SHARE, sizeNearby(curve.read))) return spot('jump');
    if (height === null) return spot('hole', { holeHeight: between(heightOf(before), heightOf(after)) });
  }
  // The two sides cannot be told: a break, but with nothing to say about it.
  if (height === null) return spot('jump');

  const chord = (side: 1 | -1) => (distance: number): Reading => {
    const reading = curve.read(x + side * distance, 0);
    if (reading.gap !== null) return reading;
    return { value: (side * (reading.value - height.value)) / distance, error: (reading.error + height.error) / distance, gap: null };
  };
  const slopeOn = (side: 1 | -1): Approach => {
    const look = side === 1 ? lookAfter : lookBefore;
    const fromDerivative = derivative === undefined ? null : approachOf((distance) => derivative.read(x + side * distance, 0), look, closest);
    if (fromDerivative !== null && (fromDerivative.kind === 'settles' || fromDerivative.kind === 'grows')) return fromDerivative;
    return approachOf(chord(side), look, closest);
  };
  const slopeBefore = slopeOn(-1);
  const slopeAfter = slopeOn(1);
  if (slopeBefore.kind === 'grows' && slopeAfter.kind === 'grows') return spot(slopeBefore.direction === slopeAfter.direction ? 'smooth' : 'corner');
  if (slopeBefore.kind === 'settles' && slopeAfter.kind === 'settles') {
    const nearbySlope = derivative === undefined ? 0 : sizeNearby(derivative.read);
    const isCorner = isDifferent(heightOf(slopeBefore), heightOf(slopeAfter), CORNER_SHARE, nearbySlope);
    return isCorner ? spot('corner') : spot('smooth', { slope: between(heightOf(slopeBefore), heightOf(slopeAfter)) });
  }
  const isHalfSteep = (slopeBefore.kind === 'grows' && slopeAfter.kind === 'settles') || (slopeBefore.kind === 'settles' && slopeAfter.kind === 'grows');
  return spot(isHalfSteep ? 'corner' : 'smooth');
}

/** Between two cuts a curve has values everywhere or nowhere, so a few points settle it. A number too large to work out does not. */
function hasValuesBetween(f: RealFunction, from: number, to: number): boolean {
  const width = to - from;
  if (POINTS_ALONG_STRETCH.some((share) => !Number.isNaN(f(from + share * width)))) return true;
  for (let distance = width * 1e-4; distance > 1e-2; distance /= 10) {
    if (!Number.isNaN(f(from + distance)) || !Number.isNaN(f(to - distance))) return true;
  }
  return from < 0 && to > 0 && !Number.isNaN(f(0));
}

const costOf = (levels: readonly CurveLevel[]): number => levels.reduce((total, level) => total + level.cost, 0);

/** null when there is nothing to look at: an empty range, or a curve that still names another. */
export function surveyOf(expr: Expr, parameters: ParameterValues, range: { readonly from: number; readonly to: number }, derivativesWanted: number): Survey | null {
  const searched = searchableRange({ ...range, includesFrom: true, includesTo: true });
  if (searched === null || hasReference(expr)) return null;
  const curve = substituteParameters(expr, parameters);
  const variable = variableOf(curve);
  const { from, to } = searched;
  const { levels, isGivenUp } = levelsOf(curve, variable, derivativesWanted);
  const workAtPlace = costOf(levels.slice(0, 2).filter(({ cost }) => cost <= LONGEST_DERIVATIVE_FOR_SLOPES));
  const mostPlaces = Math.min(MOST_PLACES, Math.max(LEAST_PLACES, Math.round(INSPECTION_WORK / workAtPlace)));
  const { places, isComplete, hasUnseenBreaks } = findPlaces(curve, variable, from, to, mostPlaces);

  const padding = paddingFor(from, to);
  const edges = [from - padding, ...places.map((place) => place.x), to + padding];
  const spots = places.flatMap((place, index) => {
    const room = (edge: number | undefined): number => (edge === undefined ? Infinity : Math.abs(place.x - edge));
    const spot = inspect(levels, place, room(places[index - 1]?.x), room(places[index + 1]?.x));
    return spot === null ? [] : [spot];
  });
  const f = compile(curve, variable, {});
  const valued = edges.slice(1).flatMap((edge, index) => {
    const start = edges[index] ?? edge;
    // Not beyond the range, where not every place has been looked for: the square root of sin x begins again out there.
    const [startSeen, endSeen] = [Math.max(start, from), Math.min(edge, to)];
    const hasValues = startSeen < endSeen ? hasValuesBetween(f, startSeen, endSeen) : hasValuesBetween(f, start, edge);
    return hasValues ? [{ from: start, to: edge }] : [];
  });
  return { variable, from, to, levels, isGivenUp, cuts: places.map((place) => place.x), spots, hasUnseenBreaks, valued, isComplete };
}

/** Every place on the x-axis where the curve might break, out to a distance. The expression must have no sliders in it. */
export function breaksAlong(curve: Expr, variable: VariableName, distance: number): Breaks {
  const { places, isComplete } = findPlaces(curve, variable, -distance, distance, MOST_PLACES, BREAKS_WORK);
  return { places: places.map((place) => place.x), isComplete };
}
