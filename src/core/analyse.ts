import { findEndAsymptotes, tidied } from './analyse-ends.ts';
import { levelsOf, type CurveLevel } from './find-zeros-levels.ts';
import { canSearchAllOf, isEmptyRange, isInRange, X_ROUNDING, scanForZeros, zeroAtCut, type FoundZero, type LevelOnStretch, type Scan, type Zero } from './find-zeros-scan.ts';
import { substituteParameters } from './references.ts';
import { breaksAlong, surveyOf, type Spot, type Survey } from './trouble-spots-survey.ts';
import type { Expr, Feature, FeatureReport, Interval, ParameterValues, Point, VariableName } from './types.ts';

const MOST_OF_A_KIND = 40;
/** Far more work than finding 40 features of each kind takes, in additions: about a tenth of a second. */
const SEARCH_WORK = 20_000_000;
/** The order features are reported in: that of the Feature type. */
const KINDS_IN_ORDER: readonly Feature['kind'][] = ['root', 'y-intercept', 'turning-point', 'inflection', 'corner', 'hole', 'vertical-asymptote', 'end-asymptote'];
/** Poles, corners and gaps are looked for this far out before the ends of the curve are judged. */
const FURTHEST_BREAK = 1e12;
/** A gradient found from two sides is 0 if it is no more than this, or than its error. */
const FLAT = 1e-9;
/** The height of a hole must be right to the 3 figures the interface shows, or the hole is left out. */
const MOST_HOLE_ERROR = 1e-4;

/** The search for zeros of the curve and its derivatives, on the stretches where the curve has values. */
interface SearchedCurve {
  readonly survey: Survey;
  readonly curve: CurveLevel;
  readonly scan: Scan;
}

function searchCurve(expr: Expr, parameters: ParameterValues, range: Interval, derivativesWanted: number): SearchedCurve | null {
  const survey = surveyOf(expr, parameters, range, derivativesWanted);
  const curve = survey?.levels[0];
  if (survey === null || curve === undefined) return null;
  return { survey, curve, scan: scanForZeros(survey.levels, survey.from, survey.to, survey.cuts, SEARCH_WORK) };
}

/** The search results on each side of a spot. */
function sidesOf(scan: Scan, x: number): readonly [readonly LevelOnStretch[], readonly LevelOnStretch[]] {
  return [scan.stretches.find((stretch) => stretch.to === x)?.levels ?? [], scan.stretches.find((stretch) => stretch.from === x)?.levels ?? []];
}

/** Every root, whether it is between the spots or at one of them, such as the start of the curve or a corner. */
function rootsOf({ survey, curve, scan }: SearchedCurve, range: Interval): readonly Zero[] {
  const between = scan.stretches.flatMap((stretch) => stretch.levels[0]?.zeros ?? []).filter(({ x, xError }) => isInRange(x, range, xError));
  const atSpots = survey.spots.flatMap((spot) => {
    if (spot.ownHeight === null || !isInRange(spot.x, range)) return [];
    const [before, after] = sidesOf(scan, spot.x);
    const zero = zeroAtCut(curve, spot.x, before[0] ?? null, after[0] ?? null);
    // Where the curve has values on one side only it neither touches nor crosses. It just starts.
    return zero === null ? [] : [{ x: zero.x, changesSign: zero.changesSign || spot.kind === 'edge' }];
  });
  return [...between, ...atSpots].sort((first, second) => first.x - second.x);
}

/** The height of the curve at x: exactly 0 when it is 0 to within rounding. */
function heightAt(curve: CurveLevel, x: number, xError: number): number {
  const value = curve.valueAt(x);
  return Math.abs(value) <= 2 * curve.errorAt(x, xError) ? 0 : value;
}

function turningPoint(curve: CurveLevel, x: number, xError: number, signBefore: number): Feature {
  return { kind: 'turning-point', nature: signBefore > 0 ? 'maximum' : 'minimum', x, y: heightAt(curve, x, xError) };
}

const isZeroAt = (level: CurveLevel, { x, xError }: FoundZero): boolean => Math.abs(level.valueAt(x)) <= 2 * level.errorAt(x, xError);

/** Turning points and inflections between the spots. */
function bendsBetweenSpots({ survey, curve, scan }: SearchedCurve, range: Interval): readonly Feature[] {
  const [, gradient] = survey.levels;
  return scan.stretches.flatMap((stretch) => {
    if (!survey.valued.some((valued) => valued.from === stretch.from && valued.to === stretch.to)) return [];
    const isOnCurve = ({ x, xError, changesSign }: FoundZero): boolean => changesSign && isInRange(x, range, xError);
    const turns = (stretch.levels[1]?.zeros ?? []).filter(isOnCurve).map(({ x, xError, signBefore }) => turningPoint(curve, x, xError, signBefore));
    const inflections = (stretch.levels[2]?.zeros ?? []).filter(isOnCurve).map((zero): Feature =>
      ({ kind: 'inflection', stationary: gradient !== undefined && isZeroAt(gradient, zero), x: zero.x, y: heightAt(curve, zero.x, zero.xError) }));
    return [...turns, ...inflections];
  });
}

/** The same at a spot that turned out to be smooth, where a derivative may have no value of its own, as cos|x| at 0. */
function bendAtSpot({ survey, curve, scan }: SearchedCurve, spot: Spot): readonly Feature[] {
  if (spot.kind !== 'smooth' || spot.ownHeight === null || spot.slope === null) return [];
  const { x } = spot;
  const xError = X_ROUNDING * Math.abs(x);
  const [before, after] = sidesOf(scan, x);
  const changeOf = (order: number): number | null => {
    const signBefore = before[order]?.lastSign ?? 0;
    const signAfter = after[order]?.firstSign ?? 0;
    return signBefore * signAfter < 0 ? signBefore : null;
  };
  const isFlat = Math.abs(spot.slope.value) <= Math.max(FLAT, 2 * spot.slope.error);
  const slopeChange = changeOf(1);
  if (isFlat && slopeChange !== null) return [turningPoint(curve, x, xError, slopeChange)];
  const bending = survey.levels[2];
  if (bending === undefined || changeOf(2) === null || !settlesOnZero(bending, x)) return [];
  return [{ kind: 'inflection', stationary: isFlat, x, y: heightAt(curve, x, xError) }];
}

/** Whether the second derivative comes down to 0 from both sides, as it must at an inflection, and does not jump or shoot up. */
function settlesOnZero(level: CurveLevel, x: number): boolean {
  return ([-1, 1] as const).every((side) => {
    const sizeAt = (distance: number): number => Math.abs(level.valueAt(x + side * distance));
    const nearer = sizeAt(1e-6 * Math.max(1, Math.abs(x)));
    return nearer <= 0.1 * sizeAt(1e-2 * Math.max(1, Math.abs(x))) || nearer <= FLAT;
  });
}

function featureOfSpot(curve: CurveLevel, spot: Spot): readonly Feature[] {
  const { x, kind, ownHeight, holeHeight } = spot;
  switch (kind) {
    case 'asymptote': return [{ kind: 'vertical-asymptote', x }];
    case 'corner': return ownHeight === null ? [] : [{ kind: 'corner', x, y: heightAt(curve, x, X_ROUNDING * Math.abs(x)) }];
    case 'hole': return holeHeight === null || holeHeight.error > MOST_HOLE_ERROR * Math.max(1, Math.abs(holeHeight.value)) ? [] : [{ kind: 'hole', x, y: tidied(holeHeight).value }];
    case 'jump':
    case 'edge':
    case 'smooth': return [];
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
}

function yIntercept({ survey, curve }: SearchedCurve, range: Interval): readonly Feature[] {
  const spot = survey.spots.find(({ x }) => x === 0);
  if (!isInRange(0, range) || (spot !== undefined && spot.ownHeight === null) || curve.read(0, 0).gap !== null) return [];
  return [{ kind: 'y-intercept', y: heightAt(curve, 0, 0) }];
}

const placeOf = (feature: Feature): number => {
  switch (feature.kind) {
    case 'y-intercept': return 0;
    case 'end-asymptote': return feature.side === 'right' ? 1 : 0;
    case 'root':
    case 'turning-point':
    case 'inflection':
    case 'corner':
    case 'hole':
    case 'vertical-asymptote': return feature.x;
    default: {
      const unreachable: never = feature;
      return unreachable;
    }
  }
};

/** Whether some of a kind could not be looked for, so that the ones found must not be shown as if they were all of them. */
function isPartlyMissing(kind: Feature['kind'], { survey, scan }: SearchedCurve, countFound: number): boolean {
  const isDerivativeMissing = (order: number): boolean => survey.isGivenUp && survey.levels.length <= order;
  const isSearchCutShort = !scan.isComplete || (!survey.isComplete && countFound > 0);
  const isSpotMissing = (spotKind: Spot['kind']): boolean => survey.hasUnseenBreaks || (!survey.isComplete && survey.spots.some((spot) => spot.kind === spotKind));
  switch (kind) {
    case 'root': return isSearchCutShort;
    case 'turning-point': return isSearchCutShort || isDerivativeMissing(1);
    case 'inflection': return isSearchCutShort || isDerivativeMissing(2);
    case 'corner': return isSpotMissing('corner');
    case 'hole': return isSpotMissing('hole');
    case 'vertical-asymptote': return isSpotMissing('asymptote');
    case 'y-intercept':
    case 'end-asymptote': return false;
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
}

/** Everything worth labelling on y = expr, sorted by kind (in the order of the Feature type) and then by x. */
export function findFeatures(expr: Expr, parameters: ParameterValues, range: Interval): FeatureReport {
  const searched = searchCurve(expr, parameters, range, 2);
  if (searched === null) return { features: [], tooMany: [] };
  const { survey, curve } = searched;
  const spots = survey.spots.filter(({ x }) => isInRange(x, range));

  const ends = findEndAsymptotes(curve, breaksAlong(curve.expr, survey.variable, FURTHEST_BREAK));

  const found: readonly Feature[] = [
    ...rootsOf(searched, range).map(({ x, changesSign }): Feature => ({ kind: 'root', x, touches: !changesSign })),
    ...yIntercept(searched, range),
    ...bendsBetweenSpots(searched, range),
    ...spots.flatMap((spot) => bendAtSpot(searched, spot)),
    ...spots.flatMap((spot) => featureOfSpot(curve, spot)),
    ...ends.asymptotes,
  ];

  const features: Feature[] = [];
  const tooMany: Feature['kind'][] = [];
  for (const kind of KINDS_IN_ORDER) {
    const ofKind = found.filter((feature) => feature.kind === kind).sort((first, second) => placeOf(first) - placeOf(second));
    if (ofKind.length > MOST_OF_A_KIND || isPartlyMissing(kind, searched, ofKind.length) || (kind === 'end-asymptote' && !ends.isComplete)) tooMany.push(kind);
    else features.push(...ofKind);
  }
  return { features, tooMany };
}

/** The roots of a curve, the letter it is drawn against, and whether they are all of them. */
interface Roots { readonly zeros: readonly Zero[]; readonly isComplete: boolean; readonly variable: VariableName }

/** null when there is nothing to search: an empty range, or a curve that still names another. */
function searchRoots(expr: Expr, parameters: ParameterValues, range: Interval): Roots | null {
  const searched = searchCurve(expr, parameters, range, 2);
  if (searched === null) return null;
  const { survey, scan } = searched;
  return { zeros: rootsOf(searched, range), isComplete: survey.isComplete && scan.isComplete && canSearchAllOf(range), variable: survey.variable };
}

/** isComplete is false when some may be missing, because the curve wiggles too fast to follow. */
export interface Zeros { readonly zeros: readonly Zero[]; readonly isComplete: boolean }

/** Every zero of the expression in the range, left to right, with no limit on how many. */
export function findZeros(expr: Expr, parameters: ParameterValues, range: Interval): Zeros {
  const roots = searchRoots(expr, parameters, range);
  if (roots === null) return { zeros: [], isComplete: isEmptyRange(range) };
  return { zeros: roots.zeros.map(({ x, changesSign }) => ({ x, changesSign })), isComplete: roots.isComplete };
}

/** isComplete is false when some may be missing, because the curves wiggle too fast to follow. */
export interface Intersections { readonly points: readonly Point[]; readonly isComplete: boolean }

/** Where two curves meet, left to right. None if they are the same curve. */
export function findIntersections(first: Expr, second: Expr, parameters: ParameterValues, range: Interval): Intersections {
  const difference: Expr = { kind: 'binary', operator: 'subtract', left: first, right: second };
  const roots = searchRoots(difference, parameters, range);
  if (roots === null) return { points: [], isComplete: isEmptyRange(range) };
  const [curve] = levelsOf(substituteParameters(first, parameters), roots.variable, 0).levels;
  if (curve === undefined) return { points: [], isComplete: false };
  const points = roots.zeros.map(({ x }) => ({ x, y: heightAt(curve, x, X_ROUNDING * Math.abs(x)) }));
  return { points, isComplete: roots.isComplete };
}
