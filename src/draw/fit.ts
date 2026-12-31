// The window that shows the curves (spec 3, E9), when the student has not chosen one. It is worked out while they
// type, so it uses the quick look of scan.ts and never waits for the features themselves (spec 4.8).
import { compile } from '../core/evaluate.ts';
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
/** A curve given by an angle or by t runs off without end if it goes this far, and this many times further than usual for it. */
const RUNS_OFF = 200;
const RUNS_OFF_TIMES = 20;
const PLACES_ROUND = 2000;
/** The size of the picture used only to see where an equation in x and y has points. */
const LOOK_PX = 300;
/** A closed curve smaller than this share of -10 to 10 is shown close up. */
const SMALL_SHARE = 0.25;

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

const padded = ({ low, high }: Span): Span => ({ low: low - (high - low) * MARGIN_SHARE, high: high + (high - low) * MARGIN_SHARE });

/** The span of these values with its margin, at least leastSpan across, and with 0 in it when 0 is not far away. */
function spanOf(values: readonly number[], leastSpan: number): Span | null {
  const usable = values.filter((value) => Math.abs(value) <= FAR);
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

const waveRange = (unit: AngleUnit): Span => (unit === 'degrees' ? { low: 0, high: 360 } : reaching(2 * Math.PI));

/** Where to look along a curve: its typed domain, a turn or two of a wave, or -10 to 10. */
function searchSpan(domain: Interval | null, curve: RealFunction, isWave: boolean, unit: AngleUnit): Span {
  if (domain === null) return isWave ? waveRange(unit) : reaching(USUAL_REACH);
  const { from, to } = domain;
  const width = isWave ? waveRange(unit).high : USUAL_REACH;
  if (Number.isFinite(from) && Number.isFinite(to)) return { low: from, high: to };
  if (!Number.isFinite(from) && !Number.isFinite(to)) return isWave ? waveRange(unit) : reaching(width);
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

interface AlongAndAcross { readonly along: Span; readonly across: Span }

/** The window for a height given at each x, or for an x given at each y. */
function spansOfCurve(curve: RealFunction, domain: Interval | null, isWave: boolean, unit: AngleUnit): AlongAndAcross | null {
  const search = searchSpan(domain, curve, isWave, unit);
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
  places = [...places, ...intercept].filter(({ x, y }) => Math.abs(x) <= FAR && Math.abs(y) <= FAR);
  const placeHeights = places.map(({ y }) => y);

  if (domain !== null || isWave) {
    if (!found.hasValues && places.length === 0) return null;
    const along = padded(domain === null ? union(search, spanOf(places.map(({ x }) => x), 0) ?? search) : search);
    // Its own height, unless it shoots off, when there is no such thing.
    const across = poles.length > 0 ? spanOf([0, ...placeHeights], LEAST_SPAN) : spanOf([found.lowest, found.highest, ...placeHeights], 0);
    return { along, across: across ?? reaching(LEAST_SPAN / 2) };
  }

  const levels = levelsFarOut(curve);
  const along = spanOf([...places.map(({ x }) => x), ...poles], LEAST_SPAN);
  if (along === null) return null;
  const across = spanOf([...placeHeights, ...levels], LEAST_SPAN) ?? reaching(LEAST_SPAN / 2);
  const inWindow = scan(curve, along.low, along.high);
  const height = inWindow.highest - inWindow.lowest;
  // sin^-1 x is only 2 across, and as high as 180 in degrees: it is shown at its own size.
  const ends = found.places.filter(({ x }) => Number.isFinite(curve(x))).map(({ x }) => x);
  const isNarrow = ends.length > 1 && !Number.isFinite(curve(lowestOf(ends) - 1e-3)) && !Number.isFinite(curve(highestOf(ends) + 1e-3))
    && highestOf(ends) - lowestOf(ends) < FLAT_SHARE * (along.high - along.low);
  if (isNarrow) return { along: spanOf(ends, 0) ?? along, across: spanOf([found.lowest, found.highest], 0) ?? across };
  const isFlat = inWindow.poles.length === 0 && height > 0 && height < FLAT_SHARE * (across.high - across.low);
  return { along, across: isFlat ? (spanOf([inWindow.lowest, inWindow.highest, ...placeHeights], 0) ?? across) : across };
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

/** An equation in x and y, or the edge of a region: -10 to 10 if any of it is there, otherwise the first box that has some. */
function frameOfGraph(pointsIn: (view: Viewport) => readonly Point[]): Frame | null {
  const look = (reach: number): readonly Point[] => pointsIn({ left: -reach, right: reach, bottom: -reach, top: reach, widthPx: LOOK_PX, heightPx: LOOK_PX });
  const isClosedIn = (points: readonly Point[], reach: number): boolean => points.every(({ x, y }) => Math.max(Math.abs(x), Math.abs(y)) < reach * 0.99);
  const usual = look(USUAL_REACH);
  if (usual.length > 0 && isClosedIn(usual, USUAL_REACH)) {
    const { x, y } = boxOf(usual);
    const size = Math.max(x.high - x.low, y.high - y.low);
    const isSmall = size > 0 && size < SMALL_SHARE * 2 * USUAL_REACH;
    const nearOrigin = bothFrames({ x, y }, { x: reaching(0), y: reaching(0) });
    const isAtOrigin = Math.max(nearOrigin.x.high - nearOrigin.x.low, nearOrigin.y.high - nearOrigin.y.low) < SMALL_SHARE * 2 * USUAL_REACH;
    return isSmall && isAtOrigin ? { x: padded(nearOrigin.x), y: padded(nearOrigin.y) } : USUAL_FRAME;
  }
  for (const reach of WIDER_BOXES) {
    const points = look(reach);
    if (points.length === 0) continue;
    if (isClosedIn(points, reach)) {
      const { x, y } = boxOf(points);
      return bothFrames({ x: padded(x), y: padded(y) }, usual.length > 0 ? USUAL_FRAME : { x: reaching(0), y: reaching(0) });
    }
    // It runs on past -10 to 10, and there is enough of it there.
    if (usual.length > 0) return USUAL_FRAME;
    return { x: reaching(reach), y: reaching(reach) };
  }
  return usual.length > 0 ? USUAL_FRAME : null;
}

const explicitCurve = (expr: Expr, variable: VariableName, parameters: ParameterValues): RealFunction => compile(expr, variable, parameters);

/** What one curve needs, or null when no part of it can be found. */
function frameOf(prepared: Extract<PreparedLine, { status: 'ready' }>, parameters: ParameterValues, unit: AngleUnit): Frame | null {
  const { drawable, statement } = prepared;
  switch (drawable.kind) {
    case 'cartesian': {
      const domain = statement.kind === 'cartesian' ? statement.domain : null;
      const spans = spansOfCurve(explicitCurve(drawable.expr, 'x', parameters), domain, hasWaves(drawable.expr), unit);
      return spans === null ? null : { x: spans.along, y: spans.across };
    }
    case 'sideways': {
      const isWave = hasWaves(drawable.expr);
      const spans = spansOfCurve(explicitCurve(drawable.expr, 'y', parameters), drawable.domain, isWave, unit);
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
    case 'implicit': return frameOfGraph((view) => sampleImplicit(drawable.left, drawable.right, parameters, view).flatMap((piece) => piece.points));
    case 'region': return frameOfGraph((view) => sampleRegion(drawable.left, drawable.relation, drawable.right, parameters, view).boundary.flatMap((piece) => piece.points));
    default: {
      const unreachable: never = drawable;
      return unreachable;
    }
  }
}

/** Where y = ... curves meet between -10 and 10 (E9). */
function frameOfMeetings(lines: readonly PreparedLine[], parameters: ParameterValues): Frame | null {
  const scans = lines.flatMap((line) => (line.status === 'ready' && line.drawable.kind === 'cartesian'
    ? [scan(compile(line.drawable.expr, 'x', parameters), -USUAL_REACH, USUAL_REACH)] : []));
  const places = scans.flatMap((first, index) => scans.slice(index + 1).flatMap((second) => meetingPlaces(first, second, -USUAL_REACH, USUAL_REACH)))
    .filter(({ y }) => Math.abs(y) <= FAR);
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

export function fittedView(lines: readonly PreparedLine[], parameters: ParameterValues, unit: AngleUnit, size: Size): Viewport {
  const frames = [
    ...lines.map((line) => (line.status === 'ready' ? frameOf(line, parameters, unit) : null)),
    frameOfMeetings(lines, parameters),
  ].filter((frame) => frame !== null);
  const { x, y } = frames.length === 0 ? USUAL_FRAME : frames.reduce(bothFrames);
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
