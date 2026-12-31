// The window that shows the curves (spec 3, E9), when the student has not chosen one. It is worked out while they
// type, so it uses the quick look of scan.ts and never waits for the features themselves (spec 4.8).
import { compile } from '../core/evaluate.ts';
import { quadraticOf } from '../core/inverse-formula.ts';
import { withEqualScales } from '../core/view.ts';
import { sampleImplicit, sampleRegion } from '../core/sample.ts';
import type { AngleUnit, AppState, Expr, Interval, ParameterValues, Point, RealFunction, VariableName, Viewport } from '../core/types.ts';
import { containsCall, hasWaves, visit, type Drawable, type PreparedLine } from './prepare.ts';
import { meetingPlaces, scan, type Scan } from './scan.ts';

export interface Size { readonly widthPx: number; readonly heightPx: number }

/** Features are looked for between -10 and 10, and with none that is the window. */
const USUAL_REACH = 10;
/** Around features the window is at least this wide and this high, or a parabola would look like a letter V. */
const LEAST_SPAN = 10;
const MARGIN_SHARE = 0.15;
/** Where to look when there is nothing to see between -10 and 10. */
const WIDER_REACHES = [30, 100, 1000] as const;
const WIDER_BOXES = [20, 30, 50, 100, 200, 500, 1000] as const;
/** A curve lower than this share of the window is nearly flat, so the window is brought down to its own height. */
const FLAT_SHARE = 0.25;
/** 0 is brought into view unless it is further off than this many times the size of what there is to see. */
const NEAR_ORIGIN = 1.5;
/** Nothing further from 0 than this is worth a window (spec 2.10). */
const FAR = 1e6;
/**
 * A quadratic's roots and turning point are shown up to this far out, so that x(2400 - x) has its maximum. With a margin,
 * -3e6 to 3e6 is still a window the zoom can show, which stops at 1e7 across (spec 2.10).
 */
const QUADRATIC_FAR = 3e6;
/** A curve given by an angle or by t runs off without end if it goes this far, and this many times further than usual for it. */
const RUNS_OFF = 200;
const RUNS_OFF_TIMES = 20;
const PLACES_ROUND = 2000;
/** A graph narrower than this has room for one turn of a wave in radians, not two. */
const NARROW_PX = 480;
/** Between two asymptotes a curve is in view if this share of it is. */
const BRANCH_SHARE = 1 / 3;
/** If it is not, the window reaches this many times as high as the nearest part of it, which is this share of it. */
const BRANCH_REACH = 2;
const NEAREST_SHARE = 1 / 8;
/** A branch narrower than this share of the widest one is only a sliver beside an asymptote. */
const SLIVER_SHARE = 0.25;
/** A curve that stays clear of the x-axis, such as x^2 + 50, is shown to this many times as high as it begins. */
const CLEAR_RISE = 1.5;
/** The size of the picture used only to see where an equation in x and y has points. */
const LOOK_PX = 300;
/** A closed curve smaller than this share of -10 to 10 is shown close up. */
const SMALL_SHARE = 0.25;
/** The margin round a closed curve too big for -10 to 10. */
const BIG_MARGIN_SHARE = 0.1;
/** A curve that is still running on in a box this big has no end worth looking for when part of it is near the origin. */
const FURTHEST_CLOSE = 100;
/** Nor has one in more pieces than this, such as sin(xy) = 0.5, which is also slow to look at. */
const MOST_PIECES = 12;

interface Span { readonly low: number; readonly high: number }
/** The part of the plane one curve needs. */
interface Frame { readonly x: Span; readonly y: Span }

const reaching = (reach: number): Span => ({ low: -reach, high: reach });
const USUAL_FRAME: Frame = { x: reaching(USUAL_REACH), y: reaching(USUAL_REACH) };

const lowestOf = (values: readonly number[]): number => values.reduce((least, value) => Math.min(least, value), Infinity);
const highestOf = (values: readonly number[]): number => values.reduce((most, value) => Math.max(most, value), -Infinity);

function widenedTo({ low, high }: Span, leastSpan: number): Span {
  const spare = Math.max(0, leastSpan - (high - low)) / 2;
  return { low: low - spare, high: high + spare };
}

const padded = ({ low, high }: Span, share = MARGIN_SHARE): Span => ({ low: low - (high - low) * share, high: high + (high - low) * share });

/** The span of these values with its margin, at least leastSpan across, and with 0 in it when 0 is not far away. */
function spanOf(values: readonly number[], leastSpan: number, furthest = FAR): Span | null {
  const usable = values.filter((value) => Math.abs(value) <= furthest);
  if (usable.length === 0) return null;
  const [low, high] = [lowestOf(usable), highestOf(usable)];
  const reach = NEAR_ORIGIN * Math.max(high - low, leastSpan);
  const withOrigin = low > 0 && low <= reach ? { low: 0, high } : high < 0 && -high <= reach ? { low, high: 0 } : { low, high };
  const span = widenedTo(padded(withOrigin), leastSpan);
  // One height alone, such as y = 0.02, goes in the middle of an ordinary window.
  return span.high > span.low ? span : widenedTo(span, LEAST_SPAN);
}

const union = (first: Span, second: Span): Span => ({ low: Math.min(first.low, second.low), high: Math.max(first.high, second.high) });
const bothFrames = (first: Frame, second: Frame): Frame => ({ x: union(first.x, second.x), y: union(first.y, second.y) });

/** The part of a wave that is shown. */
const waveRange = (unit: AngleUnit, isNarrow: boolean): Span => (unit === 'degrees' ? { low: 0, high: 360 } : reaching(isNarrow ? Math.PI : 2 * Math.PI));
const fullTurn = (unit: AngleUnit): number => (unit === 'degrees' ? 360 : 2 * Math.PI);

/** Where to look along a curve: its typed domain, a turn or two of a wave, or -10 to 10. `wave` is null for no wave. */
function searchSpan(domain: Interval | null, curve: RealFunction, wave: Span | null, unit: AngleUnit): Span {
  const isWave = wave !== null;
  if (domain === null) return wave ?? reaching(USUAL_REACH);
  const { from, to } = domain;
  const width = isWave ? fullTurn(unit) : USUAL_REACH;
  if (Number.isFinite(from) && Number.isFinite(to)) return { low: from, high: to };
  if (!Number.isFinite(from) && !Number.isFinite(to)) return wave ?? reaching(width);
  const whole = Number.isFinite(from) ? { low: from, high: from + width } : { low: to - width, high: to };
  // With nothing to see but its one end, half as much of it is enough: x^2 for x >= 0 climbs fast.
  const { roots, poles, turnCount } = scan(curve, whole.low, whole.high);
  if (isWave || roots.length + poles.length + turnCount > 1) return whole;
  return Number.isFinite(from) ? { low: from, high: from + width / 2 } : { low: to - width / 2, high: to };
}

/** The heights a curve settles on a long way out. */
function levelsFarOut(curve: RealFunction): readonly number[] {
  return [-1, 1].flatMap((side) => {
    const [near = NaN, far = NaN, further = NaN] = [1e3, 1e5, 1e7].map((distance) => curve(side * distance));
    const hasSettled = Math.abs(further - far) <= 1e-3 * Math.max(1, Math.abs(further)) && Math.abs(far - near) <= 0.1 * Math.max(1, Math.abs(far));
    return hasSettled ? [further] : [];
  });
}

/** With the x-axis in view too, a curve far above it would be cut off just where it begins to rise. */
function riseClearOfAxis({ lowest, highest, poles }: Scan): readonly number[] {
  if (poles.length > 0 || !(lowest * highest > 0)) return [];
  return [lowest > 0 ? Math.min(highest, CLEAR_RISE * lowest) : Math.max(lowest, CLEAR_RISE * highest)];
}

interface AlongAndAcross { readonly along: Span; readonly across: Span }

/** A curve as first looked at, before its window is chosen. */
interface Look {
  readonly curve: RealFunction;
  readonly domain: Interval | null;
  readonly isWave: boolean;
  readonly search: Span;
  readonly found: Scan;
  readonly places: readonly Point[];
  readonly poles: readonly number[];
}

/** `wave` is the part of a wave that is shown, or null for no wave. */
function lookAlong(curve: RealFunction, domain: Interval | null, wave: Span | null, unit: AngleUnit): Look {
  const isWave = wave !== null;
  const search = searchSpan(domain, curve, wave, unit);
  const found = scan(curve, search.low, search.high);
  const isPlaced = ({ roots, poles }: Scan): boolean => roots.length > 0 || poles.length > 0;
  let places = found.places;
  let poles = found.poles;
  if (domain === null && !isPlaced(found) && (!isWave || !found.hasValues)) {
    for (const reach of WIDER_REACHES) {
      const wider = scan(curve, -reach, reach);
      if (!isPlaced(wider) && (found.hasValues || !wider.hasValues)) continue;
      places = [...places, ...(found.hasValues ? wider.roots.map((x) => ({ x, y: 0 })) : wider.places)];
      poles = wider.poles;
      break;
    }
  }
  const intercept = search.low <= 0 && search.high >= 0 && Number.isFinite(curve(0)) ? [{ x: 0, y: curve(0) }] : [];
  return { curve, domain, isWave, search, found, places: [...places, ...intercept], poles };
}

/**
 * The window for a height given at each x, or for an x given at each y. With `holdsAxes` 0 is always in it, both ways.
 * `alsoShown` are places it must hold as well as the ones found, and nothing further than `furthest` from 0 is worth it.
 */
function spansOfCurve(look: Look, holdsAxes: boolean, alsoShown: readonly Point[], furthest: number): AlongAndAcross | null {
  const { curve, domain, isWave, search, found, poles } = look;
  const axis = holdsAxes ? [0] : [];
  const places = [...look.places, ...alsoShown].filter(({ x, y }) => Math.abs(x) <= furthest && Math.abs(y) <= furthest);
  const placeHeights = places.map(({ y }) => y);
  const spanAround = (values: readonly number[], leastSpan: number): Span | null => spanOf(values, leastSpan, furthest);

  if (domain !== null || isWave) {
    if (!found.hasValues && places.length === 0) return null;
    // A typed range keeps its own x range, but reaches as far as what must be shown where it is open-ended.
    const reached = domain === null ? spanAround(places.map(({ x }) => x), 0) : alsoShown.length > 0 ? boxOf(alsoShown).x : null;
    const along = padded(union(search, reached ?? search));
    // Its own height, unless it shoots off, when there is no such thing.
    if (poles.length === 0) return { along, across: spanAround([...axis, found.lowest, found.highest, ...placeHeights], 0) ?? reaching(LEAST_SPAN / 2) };
    return { along, across: spanAround([0, ...placeHeights], LEAST_SPAN) ?? reaching(LEAST_SPAN / 2) };
  }

  const levels = levelsFarOut(curve);
  if (places.length + poles.length === 0) return null;
  const along = spanAround([...axis, ...places.map(({ x }) => x), ...poles], LEAST_SPAN);
  if (along === null) return null;
  const inWindow = scan(curve, along.low, along.high);
  const across = spanAround([...axis, ...placeHeights, ...levels, ...(holdsAxes ? riseClearOfAxis(inWindow) : [])], LEAST_SPAN) ?? reaching(LEAST_SPAN / 2);
  const height = inWindow.highest - inWindow.lowest;
  // sin^-1 x is only 2 across, and as high as 180 in degrees: it is shown at its own size.
  const ends = found.places.filter(({ x }) => Number.isFinite(curve(x))).map(({ x }) => x);
  const isNarrow = ends.length > 1 && !Number.isFinite(curve(lowestOf(ends) - 1e-3)) && !Number.isFinite(curve(highestOf(ends) + 1e-3))
    && highestOf(ends) - lowestOf(ends) < FLAT_SHARE * (along.high - along.low);
  if (isNarrow) return { along: spanAround([...axis, ...ends], 0) ?? along, across: spanAround([...axis, found.lowest, found.highest], 0) ?? across };
  const isFlat = inWindow.poles.length === 0 && height > 0 && height < FLAT_SHARE * (across.high - across.low);
  const ownHeight = isFlat ? spanAround([...axis, inWindow.lowest, inWindow.highest, ...placeHeights], 0) : null;
  return { along, across: ownHeight !== null && ownHeight.high - ownHeight.low < across.high - across.low ? ownHeight : across };
}

/** The turning point and the roots of a quadratic, as (input, height), wherever they are. None for any other curve. */
function quadraticPlaces(expr: Expr, curve: RealFunction, parameters: ParameterValues): readonly Point[] {
  const quadratic = quadraticOf(expr, parameters);
  if (quadratic === null) return [];
  const { squareCoefficient: a, linearCoefficient: b, constantTerm: c } = quadratic;
  const turningAt = -b / (2 * a);
  const discriminant = b * b - 4 * a * c;
  // Written this way round, no root is lost to the difference of two nearly equal numbers.
  const half = -(b + (b < 0 ? -1 : 1) * Math.sqrt(Math.max(0, discriminant))) / 2;
  const roots = discriminant > 0 ? [half / a, c / half] : [];
  return [{ x: turningAt, y: curve(turningAt) }, ...roots.map((x) => ({ x, y: 0 }))].filter(({ x }) => Number.isFinite(curve(x)));
}

/**
 * The window for one curve, holding a quadratic's roots and turning point as far as a typed domain allows. It is left
 * exactly as it was when it holds them already, or when any of them is too far out: then none of them is added.
 */
function spansShowingQuadratic(expr: Expr, look: Look, parameters: ParameterValues, holdsAxes: boolean): AlongAndAcross | null {
  const usual = spansOfCurve(look, holdsAxes, [], FAR);
  const { curve, domain } = look;
  const wanted = quadraticPlaces(expr, curve, parameters).filter(({ x }) => domain === null || (x >= domain.from && x <= domain.to));
  const isInside = (value: number, { low, high }: Span): boolean => value > low && value < high;
  const isHeld = wanted.every(({ x, y }) => usual !== null && isInside(x, usual.along) && isInside(y, usual.across));
  const isTooFar = wanted.some(({ x, y }) => Math.abs(x) > QUADRATIC_FAR || Math.abs(y) > QUADRATIC_FAR);
  return isHeld || isTooFar ? usual : spansOfCurve(look, holdsAxes, wanted, QUADRATIC_FAR);
}

const boxOf = (points: readonly Point[]): Frame => ({
  x: { low: lowestOf(points.map(({ x }) => x)), high: highestOf(points.map(({ x }) => x)) },
  y: { low: lowestOf(points.map(({ y }) => y)), high: highestOf(points.map(({ y }) => y)) },
});

/** A curve given by an angle or by t, at its own size. One that runs off without end is cut at about 10 from the origin. */
function frameOfPath(pointAt: (input: number) => Point, range: Interval, isCut: boolean): Frame | null {
  const points = Array.from({ length: PLACES_ROUND + 1 }, (_, index) => pointAt(range.from + ((range.to - range.from) * index) / PLACES_ROUND))
    .filter(({ x, y }) => Number.isFinite(x) && Number.isFinite(y));
  const distance = ({ x, y }: Point): number => Math.max(Math.abs(x), Math.abs(y));
  const near = points.filter((point) => distance(point) <= USUAL_REACH);
  const distances = points.map(distance).sort((first, second) => first - second);
  const usualDistance = distances[Math.floor(distances.length / 2)] ?? 0;
  const runsOff = isCut || highestOf(distances) > Math.max(RUNS_OFF, RUNS_OFF_TIMES * usualDistance);
  const shown = runsOff && near.length > 1 ? near : points.filter((point) => distance(point) <= FAR);
  if (shown.length === 0) return null;
  const { x, y } = boxOf(shown);
  const [across, up] = [padded(x), padded(y)];
  // A straight path has no width of its own to fit.
  const size = Math.max(across.high - across.low, up.high - up.low);
  if (size === 0) return { x: widenedTo(union(across, reaching(0)), LEAST_SPAN), y: widenedTo(union(up, reaching(0)), LEAST_SPAN) };
  const isThin = (span: Span): boolean => span.high - span.low < 1e-9 * size;
  return { x: isThin(across) ? widenedTo(across, size) : across, y: isThin(up) ? widenedTo(up, size) : up };
}

/**
 * An equation in x and y, or the edge of a region: the whole of it if it is closed. If it runs on without end, -10 to 10
 * if any of it is there, otherwise the first box that has some.
 */
function frameOfGraph(piecesIn: (view: Viewport) => readonly { readonly points: readonly Point[] }[]): Frame | null {
  const piecesWithin = (reach: number): readonly { readonly points: readonly Point[] }[] => piecesIn({ left: -reach, right: reach, bottom: -reach, top: reach, widthPx: LOOK_PX, heightPx: LOOK_PX });
  const look = (reach: number): readonly Point[] => piecesWithin(reach).flatMap(({ points }) => points);
  const isClosedIn = (points: readonly Point[], reach: number): boolean => points.every(({ x, y }) => Math.max(Math.abs(x), Math.abs(y)) < reach * 0.99);
  const usualPieces = piecesWithin(USUAL_REACH);
  const usual = usualPieces.flatMap(({ points }) => points);
  if (usual.length > 0 && isClosedIn(usual, USUAL_REACH)) {
    const { x, y } = boxOf(usual);
    const size = Math.max(x.high - x.low, y.high - y.low);
    const isSmall = size > 0 && size < SMALL_SHARE * 2 * USUAL_REACH;
    const nearOrigin = bothFrames({ x, y }, { x: reaching(0), y: reaching(0) });
    const isAtOrigin = Math.max(nearOrigin.x.high - nearOrigin.x.low, nearOrigin.y.high - nearOrigin.y.low) < SMALL_SHARE * 2 * USUAL_REACH;
    return isSmall && isAtOrigin ? { x: padded(nearOrigin.x), y: padded(nearOrigin.y) } : USUAL_FRAME;
  }
  if (usualPieces.length > MOST_PIECES) return USUAL_FRAME;
  let firstReach = usual.length > 0 ? USUAL_REACH : null;
  for (const reach of WIDER_BOXES) {
    if (firstReach !== null && reach > FURTHEST_CLOSE) break;
    const points = look(reach);
    if (points.length === 0) continue;
    // The next box up is asked too: in a big box a thin part of a curve that runs on can be missed.
    if (isClosedIn(points, reach) && isClosedIn(look(2 * reach), reach)) {
      const { x, y } = boxOf(points);
      const whole = bothFrames({ x, y }, { x: reaching(0), y: reaching(0) });
      const own = { x: padded(whole.x, BIG_MARGIN_SHARE), y: padded(whole.y, BIG_MARGIN_SHARE) };
      return usual.length > 0 ? bothFrames(own, USUAL_FRAME) : own;
    }
    firstReach ??= reach;
  }
  return firstReach === null ? null : { x: reaching(firstReach), y: reaching(firstReach) };
}

const explicitCurve = (expr: Expr, variable: VariableName, parameters: ParameterValues): RealFunction => compile(expr, variable, parameters);

/** What one curve needs, or null when no part of it can be found. */
function frameOf(prepared: Extract<PreparedLine, { status: 'ready' }>, parameters: ParameterValues, unit: AngleUnit, isNarrow: boolean): Frame | null {
  const { drawable, statement } = prepared;
  switch (drawable.kind) {
    case 'cartesian': {
      const domain = statement.kind === 'cartesian' ? statement.domain : null;
      const wave = hasWaves(drawable.expr) ? waveRange(unit, isNarrow) : null;
      const look = lookAlong(explicitCurve(drawable.expr, 'x', parameters), domain, wave, unit);
      const spans = spansShowingQuadratic(drawable.expr, look, parameters, true);
      return spans === null ? null : { x: spans.along, y: spans.across };
    }
    case 'sideways': {
      const isWave = hasWaves(drawable.expr);
      // Its wave runs up the graph, so a narrow graph has room for all of it.
      const wave = isWave ? waveRange(unit, false) : null;
      const look = lookAlong(explicitCurve(drawable.expr, 'y', parameters), drawable.domain, wave, unit);
      const spans = spansShowingQuadratic(drawable.expr, look, parameters, false);
      if (spans === null) return null;
      // These have no features (spec 3), so they get the whole of -10 to 10 unless they need more, or are flat in it.
      const isUsual = drawable.domain === null && !isWave && spans.across.high - spans.across.low >= LEAST_SPAN;
      const own: Frame = { x: spans.across, y: spans.along };
      return isUsual ? bothFrames(own.x.low > USUAL_REACH || own.x.high < -USUAL_REACH ? own : bothFrames(own, USUAL_FRAME), { x: own.x, y: reaching(USUAL_REACH) }) : own;
    }
    case 'polar': {
      const radius = compile(drawable.expr, 'theta', parameters);
      return frameOfPath((angle) => ({ x: radius(angle) * Math.cos(angle), y: radius(angle) * Math.sin(angle) }), drawable.range, false);
    }
    case 'parametric': {
      const [x, y] = [compile(drawable.x, 't', parameters), compile(drawable.y, 't', parameters)];
      const hasOwnRange = (statement.kind === 'parametric' && statement.domain !== null) || hasWaves(drawable.x) || hasWaves(drawable.y);
      return frameOfPath((t) => ({ x: x(t), y: y(t) }), drawable.range, !hasOwnRange);
    }
    case 'point': {
      const { x, y } = drawable;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      return { x: widenedTo(padded(union({ low: x, high: x }, reaching(0))), LEAST_SPAN), y: widenedTo(padded(union({ low: y, high: y }, reaching(0))), LEAST_SPAN) };
    }
    case 'polar-line': return Number.isFinite(drawable.angle) ? USUAL_FRAME : null;
    case 'implicit': return frameOfGraph((view) => sampleImplicit(drawable.left, drawable.right, parameters, view));
    case 'region': return frameOfGraph((view) => sampleRegion(drawable.left, drawable.relation, drawable.right, parameters, view).boundary);
    default: {
      const unreachable: never = drawable;
      return unreachable;
    }
  }
}

/**
 * Where y = ... curves meet between -10 and 10 (E9). On a narrow graph in radians a wave meets another curve again and
 * again, so only the meetings between -pi and pi count, or the nearest one to 0 when there is none there.
 */
function frameOfMeetings(lines: readonly PreparedLine[], parameters: ParameterValues, unit: AngleUnit, isNarrow: boolean): Frame | null {
  const looks = lines.flatMap((line) => (line.status === 'ready' && line.drawable.kind === 'cartesian'
    ? [{ isWave: hasWaves(line.drawable.expr), found: scan(compile(line.drawable.expr, 'x', parameters), -USUAL_REACH, USUAL_REACH) }] : []));
  const { low, high } = waveRange(unit, isNarrow);
  const places = looks.flatMap((first, index) => looks.slice(index + 1).flatMap((second) => {
    const isOneTurn = isNarrow && unit === 'radians' && (first.isWave || second.isWave);
    const meetings = meetingPlaces(first.found, second.found, -USUAL_REACH, USUAL_REACH).filter(({ y }) => Math.abs(y) <= FAR);
    if (!isOneTurn) return meetings;
    const inTurn = meetings.filter(({ x }) => x >= low && x <= high);
    if (inTurn.length > 0) return inTurn;
    const [nearest] = [...meetings].sort((one, other) => Math.abs(one.x) - Math.abs(other.x));
    // Counted from the origin, which is in the window anyway, so that a meeting on its own still gets a margin.
    return nearest === undefined ? [] : [nearest, { x: 0, y: 0 }];
  }));
  if (places.length === 0) return null;
  const { x, y } = boxOf(places);
  return { x: padded(x), y: padded(y) };
}

const HYPERBOLIC: ReadonlySet<string> = new Set(['sinh', 'cosh', 'tanh', 'sech', 'cosech', 'coth']);

function dividesByT(expr: Expr): boolean {
  let isFound = false;
  visit(expr, (part) => {
    if (part.kind === 'binary' && part.operator === 'divide') visit(part.right, (under) => { isFound ||= under.kind === 'variable'; });
  });
  return isFound;
}

/** Whether both parts of a pair are of the kind that makes circles, ellipses and hyperbolas, whose shape matters. */
function isRoundPair({ x, y }: Extract<Drawable, { kind: 'parametric' }>): boolean {
  const isRound = (expr: Expr): boolean => hasWaves(expr) || containsCall(expr, HYPERBOLIC) || dividesByT(expr);
  return isRound(x) && isRound(y);
}

/** Polar curves, circles and regions always get equal scales (E9). It does not depend on a slider, or the scales would jump. */
export function needsEqualScales(lines: readonly PreparedLine[]): boolean {
  return lines.some((line) => {
    if (line.status !== 'ready') return false;
    const { drawable } = line;
    return drawable.kind === 'parametric' ? isRoundPair(drawable) : ['polar', 'polar-line', 'implicit', 'region'].includes(drawable.kind);
  });
}

/**
 * The window made high enough for the curve to be seen between its asymptotes. 100/x is at least 20 high from -5 to 5,
 * and an ordinary window would be blank. It is left as it is when it already shows enough of the curve.
 */
function showingBranches(window: Frame, prepared: PreparedLine, parameters: ParameterValues): Frame {
  if (prepared.status !== 'ready' || prepared.drawable.kind !== 'cartesian') return window;
  const domain = prepared.statement.kind === 'cartesian' ? prepared.statement.domain : null;
  const [from, to] = [Math.max(window.x.low, domain?.from ?? -Infinity), Math.min(window.x.high, domain?.to ?? Infinity)];
  if (!(from < to)) return window;
  const { heights, poles } = scan(compile(prepared.drawable.expr, 'x', parameters), from, to);
  if (poles.length === 0) return window;
  const inOrder = [...poles].sort((one, other) => one - other);
  const branches = inOrder.map((): number[] => []).concat([[]]);
  let polesPassed = 0;
  heights.forEach((height, index) => {
    const x = from + ((to - from) * index) / (heights.length - 1);
    while ((inOrder[polesPassed] ?? Infinity) < x) polesPassed += 1;
    if (Number.isFinite(height)) branches[polesPassed]?.push(height);
  });
  const widest = highestOf(branches.map((branch) => branch.length));
  const reaches = branches.filter((branch) => branch.length > 0 && branch.length >= SLIVER_SHARE * widest).flatMap((branch) => {
    const shownCount = branch.filter((height) => height >= window.y.low && height <= window.y.high).length;
    if (shownCount >= BRANCH_SHARE * branch.length) return [];
    const nearest = [...branch].sort((one, other) => Math.abs(one) - Math.abs(other))[Math.floor(branch.length * NEAREST_SHARE)] ?? 0;
    return [BRANCH_REACH * nearest];
  });
  const across = reaches.length === 0 ? null : spanOf([0, ...reaches], 0);
  return across === null ? window : { x: window.x, y: union(window.y, across) };
}

export function fittedView(lines: readonly PreparedLine[], parameters: ParameterValues, unit: AngleUnit, size: Size): Viewport {
  const isNarrow = size.widthPx < NARROW_PX;
  const frames = [
    ...lines.map((line) => (line.status === 'ready' ? frameOf(line, parameters, unit, isNarrow) : null)),
    frameOfMeetings(lines, parameters, unit, isNarrow),
  ].filter((frame) => frame !== null);
  const ordinary = frames.length === 0 ? USUAL_FRAME : frames.reduce(bothFrames);
  const { x, y } = lines.reduce((window, line) => showingBranches(window, line, parameters), ordinary);
  const fitted: Viewport = { left: x.low, right: x.high, bottom: y.low, top: y.high, ...size };
  return needsEqualScales(lines) ? withEqualScales(fitted) : fitted;
}

/** The view for a stored window, widened to equal scales where the curves need them. */
export function viewOfWindow(shownWindow: NonNullable<AppState['window']>, lines: readonly PreparedLine[], size: Size): Viewport {
  const view: Viewport = { ...shownWindow, ...size };
  return needsEqualScales(lines) ? withEqualScales(view) : view;
}

/** The same scale and centre at another size (spec 4.1). */
export function resized(view: Viewport, size: Size): Viewport {
  const unitsPerPxAcross = (view.right - view.left) / view.widthPx;
  const unitsPerPxUp = (view.top - view.bottom) / view.heightPx;
  const centreX = (view.left + view.right) / 2;
  const centreY = (view.bottom + view.top) / 2;
  const halfWidth = (unitsPerPxAcross * size.widthPx) / 2;
  const halfHeight = (unitsPerPxUp * size.heightPx) / 2;
  return { left: centreX - halfWidth, right: centreX + halfWidth, bottom: centreY - halfHeight, top: centreY + halfHeight, ...size };
}
