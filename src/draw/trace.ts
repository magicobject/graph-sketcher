// The dot that runs along a curve (spec 3, E8 and P5): where it is, what it reads, and how it stops at features.
import { compile } from '../core/evaluate.ts';
import type { Expr, Interval, ParameterValues, Point, RealFunction } from '../core/types.ts';
import { ROUNDING_HEIGHT, ROUNDING_SHARE, writeHeight, type AsymptoteLine, type LineFeatures } from './features.ts';
import { coordinates, shown, writeApproximately, writeTraced, writeValue, type Written } from './numbers.ts';
import type { Place } from './labels.ts';
import { visit, type PreparedLine } from './prepare.ts';

type Ready = Extract<PreparedLine, { status: 'ready' }>;

export interface TraceReading {
  readonly x: number;
  readonly y: number;
  /** "(2, 0)" */
  readonly where: string;
  /** What the label on the graph may say, longest first. */
  readonly labels: readonly string[];
  /** For the panel and a screen reader. */
  readonly words: string;
}

/** Which letter the dot moves along, or null for a curve that cannot be traced. */
export function traceLetter(prepared: PreparedLine): 'x' | 'y' | '\u03b8' | 't' | null {
  if (prepared.status !== 'ready') return null;
  switch (prepared.drawable.kind) {
    case 'cartesian': return 'x';
    case 'sideways': return 'y';
    case 'polar': return '\u03b8';
    case 'parametric': return 't';
    case 'polar-line':
    case 'implicit':
    case 'region':
    case 'point': return null;
    default: {
      const unreachable: never = prepared.drawable;
      return unreachable;
    }
  }
}

/** cos(pi/2) comes out as 6 x 10^-17: a part that small beside the radius is the computer's 0, not a number to show. */
const withoutNoise = (part: number, radius: number): number => (Math.abs(part) <= Math.abs(radius) * 1e-12 ? 0 : part);

/** The values of the letter that are drawn: a typed domain, or the turn or two that a polar curve is given. */
export function traceRange(prepared: PreparedLine): Interval | null {
  if (prepared.status !== 'ready') return null;
  const { drawable, statement } = prepared;
  if (drawable.kind === 'polar' || drawable.kind === 'parametric') return drawable.range;
  if (drawable.kind === 'sideways') return drawable.domain;
  return statement.kind === 'cartesian' ? statement.domain : null;
}

const isWithin = (at: number, { from, to, includesFrom, includesTo }: Interval): boolean =>
  (at > from || (at === from && includesFrom)) && (at < to || (at === to && includesTo));

/** Whether every value can be believed as it stands: sums, products, whole powers and moduli never merely get close. */
function isWorkedOutExactly(expr: Expr): boolean {
  let isExact = true;
  visit(expr, (part) => {
    if (part.kind === 'call') isExact &&= part.name === 'abs';
    else if (part.kind === 'log' || part.kind === 'root' || part.kind === 'reference') isExact = false;
    else if (part.kind === 'binary' && part.operator === 'divide') visit(part.right, (under) => { isExact &&= under.kind !== 'variable'; });
    else if (part.kind === 'binary' && part.operator === 'power') isExact &&= part.right.kind === 'number' && Number.isInteger(part.right.value) && part.right.value >= 0;
  });
  return isExact;
}

/** Further out and closer in than the dot, as distances and as shares. None is a round number (spec 2.5). */
const FURTHER = [1.37, 3.91] as const;
const CLOSER = [0.53, 0.29, 0.11, 0.013] as const;
const SETTLED = 1e-9;

/**
 * Whether the curve runs along a straight line from here outwards without having been on it all along: tanh x at 30 is
 * so near 1 that the computer says 1. This asks the curve itself, so it is right even before the asymptotes are known.
 */
function isOnlyNearing(expr: Expr, value: RealFunction, at: number, height: number): boolean {
  if (isWorkedOutExactly(expr)) return false;
  const side = at < 0 ? -1 : 1;
  const [near, far] = FURTHER;
  const gradient = (value(at + side * near) - height) / (side * near);
  const isOnLine = (x: number): boolean => Math.abs(value(x) - (height + gradient * (x - at))) <= SETTLED * Math.max(1, Math.abs(height));
  return isOnLine(at + side * far) && CLOSER.some((share) => Number.isFinite(value(at * share)) && !isOnLine(at * share));
}

/** The value, or 0 where only rounding keeps it from 0: 1 + 2cos \u03b8 changes sign at 2\u03c0/3 but comes out as 10^-16. */
function withoutRounding(value: RealFunction, at: number): number {
  const result = value(at);
  const reach = ROUNDING_SHARE * Math.abs(at);
  return Math.abs(result) < ROUNDING_HEIGHT && value(at - reach) * value(at + reach) < 0 ? 0 : result;
}

export function traceReading(prepared: Ready, parameters: ParameterValues, at: number, asymptotes: readonly AsymptoteLine[] = []): TraceReading | null {
  const { drawable } = prepared;
  const range = traceRange(prepared);
  if (range !== null && !isWithin(at, range)) return null;
  const reading = (x: number, y: number, writtenX = writeValue(x), writtenY = writeValue(y), lead = ''): TraceReading | null => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const where = coordinates(writtenX, writtenY);
    const full = lead === '' ? where : `${lead}, (x, y) = ${where}`;
    return { x, y, where, labels: lead === '' ? [where] : [full, lead], words: full };
  };
  const written = (expr: Expr, value: RealFunction, result: number): Written => (isOnlyNearing(expr, value, at, result) ? writeApproximately(result) : writeValue(result));
  switch (drawable.kind) {
    case 'cartesian': {
      const value = compile(drawable.expr, 'x', parameters);
      const y = value(at);
      if (!Number.isFinite(y)) return null;
      return reading(at, y, writeTraced(at), isOnlyNearing(drawable.expr, value, at, y) ? writeApproximately(y) : writeHeight(drawable.expr, parameters, at, y, asymptotes));
    }
    case 'sideways': {
      const value = compile(drawable.expr, 'y', parameters);
      const x = withoutRounding(value, at);
      return reading(x, at, written(drawable.expr, value, x), writeTraced(at));
    }
    case 'polar': {
      const radius = compile(drawable.expr, 'theta', parameters);
      const r = withoutRounding(radius, at);
      const lead = `(r, \u03b8) = (${shown(written(drawable.expr, radius, r))}, ${shown(writeTraced(at))})`;
      return Number.isFinite(r) ? reading(withoutNoise(r * Math.cos(at), r), withoutNoise(r * Math.sin(at), r), undefined, undefined, lead) : null;
    }
    case 'parametric': {
      const [xAt, yAt] = [compile(drawable.x, 't', parameters), compile(drawable.y, 't', parameters)];
      const [x, y] = [withoutRounding(xAt, at), withoutRounding(yAt, at)];
      return reading(x, y, written(drawable.x, xAt, x), written(drawable.y, yAt, y), `t = ${shown(writeTraced(at))}`);
    }
    case 'point': return reading(drawable.x, drawable.y);
    case 'polar-line':
    case 'implicit':
    case 'region': return null;
    default: {
      const unreachable: never = drawable;
      return unreachable;
    }
  }
}

/** The values of the letter at which something happens, for the dot to stop at: features, and the ends of the curve. */
export function traceStops(prepared: PreparedLine, parameters: ParameterValues, features: LineFeatures | null): readonly number[] {
  const range = traceRange(prepared);
  const ends = range === null ? [] : [range.from, range.to].filter(Number.isFinite);
  const spots = traceLetter(prepared) === 'x' ? (features?.spots ?? []).map((spot) => spot.x) : [];
  return [...new Set([...spots, ...ends])].filter((stop) => pointAt(prepared, parameters, stop) !== null).sort((a, b) => a - b);
}

/** A round step for moving the dot, so that the numbers read are short ones: about one pixel. */
export function traceStep(unitsPerPx: number, letter: 'x' | 'y' | '\u03b8' | 't'): number {
  if (letter === '\u03b8') return Math.PI / 180;
  const power = 10 ** Math.floor(Math.log10(unitsPerPx));
  return ([1, 2, 5, 10].find((multiple) => multiple * power >= unitsPerPx) ?? 10) * power;
}

/** The nearest whole number of steps, without rounding noise. Fewer figures would put a step of π/180 too far from π/2 for its cosine to be read as 0. */
export function snapToStep(value: number, step: number): number {
  return Number((Math.round(value / step) * step).toPrecision(15));
}

/** Where the dot goes when it is moved from one place towards another: a stop on the way holds it (E8). */
export function traceMove(from: number, towards: number, stops: readonly number[], reach: number): number {
  const passed = stops.filter((stop) => (towards > from ? stop > from && stop <= towards : stop < from && stop >= towards));
  const first = towards > from ? passed[0] : passed.at(-1);
  if (first !== undefined) return first;
  const near = stops.find((stop) => Math.abs(stop - towards) <= reach);
  return near ?? towards;
}

/** Places tried along the curve, first all along it and then more closely round the best of them. */
const FIRST_LOOK = 720;
const CLOSER_LOOK = 40;
const CLOSER_LOOKS = 3;
/** A round number is taken if it moves the dot no further than this. */
const ROUNDING_PX = 2;
/** Tenths of a step are tried this many times over before giving up on a round number. */
const FINEST_TENTHS = 8;

/** The value of the letter for the point of the curve nearest a place on the screen, as round a number as it can be. */
export function nearestValue(prepared: PreparedLine, parameters: ParameterValues, target: Place, placeOf: (point: Point) => Place, search: { readonly from: number; readonly to: number }, roundTo: number): number | null {
  const distancePx = (value: number, from: Place): number => {
    const point = pointAt(prepared, parameters, value);
    if (point === null) return Infinity;
    const place = placeOf(point);
    return Math.hypot(place.x - from.x, place.y - from.y);
  };
  const range = traceRange(prepared);
  const least = Math.max(search.from, range?.from ?? -Infinity);
  const most = Math.min(search.to, range?.to ?? Infinity);
  let [low, high] = [least, most];
  let best = NaN;
  let bestPx = Infinity;
  for (let look = 0; look <= CLOSER_LOOKS; look += 1) {
    const step = (high - low) / (look === 0 ? FIRST_LOOK : CLOSER_LOOK);
    for (let value = low, index = 0; value <= high && index <= FIRST_LOOK; index += 1, value = low + index * step) {
      const px = distancePx(value, target);
      if (px < bestPx) [best, bestPx] = [value, px];
    }
    if (bestPx === Infinity) return null;
    [low, high] = [Math.max(least, best - step), Math.min(most, best + step)];
  }
  const point = pointAt(prepared, parameters, best);
  if (point === null) return null;
  const nearest = placeOf(point);
  for (let tenths = 0; tenths <= FINEST_TENTHS; tenths += 1) {
    const step = roundTo / 10 ** tenths;
    const round = [best, best - step / 2, best + step / 2].map((value) => snapToStep(value, step)).find((value) => distancePx(value, nearest) <= ROUNDING_PX);
    if (round !== undefined) return round;
  }
  return best;
}

/** How many steps a key press looks ahead for the curve to begin again. */
const MOST_STEPS_OVER_A_GAP = 1000;

/**
 * Where a key press takes the dot: the next round number with a point on the curve, over a gap if there is one, or a
 * stop on the way. With no more curve that way it stays where it is, so that a keyboard user never loses it.
 */
export function traceStepped(prepared: PreparedLine, parameters: ParameterValues, from: number, direction: 1 | -1, step: number, roundTo: number, stops: readonly number[]): number {
  const isAhead = (value: number): boolean => (value - from) * direction > 0;
  const nextStop = (direction === 1 ? stops : [...stops].reverse()).find(isAhead);
  for (let count = 1; count <= MOST_STEPS_OVER_A_GAP; count += 1) {
    const towards = snapToStep(from + direction * count * step, roundTo);
    if (!isAhead(towards)) continue;
    if (nextStop !== undefined && (towards - nextStop) * direction >= 0) return nextStop;
    if (pointAt(prepared, parameters, towards) !== null) return towards;
  }
  return from;
}

export function pointAt(prepared: PreparedLine, parameters: ParameterValues, at: number): Point | null {
  if (prepared.status !== 'ready') return null;
  const reading = traceReading(prepared, parameters, at);
  return reading === null ? null : { x: reading.x, y: reading.y };
}
