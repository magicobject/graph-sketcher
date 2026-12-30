// The points to draw for each kind of curve (spec 2.6). sample-trace.ts follows curves given by a parameter and
// sample-grid.ts those given by an equation or an inequality in x and y.
import { containsVariable, differentiate, isGivenUp } from './differentiate.ts';
import { compile } from './evaluate.ts';
import { findZeros } from './analyse.ts';
import { substituteParameters } from './references.ts';
import { POINT_LIMIT, screenOf, traceStretches, type BreakKind, type Position, type Screen, type Stretch, type TracedPiece } from './sample-trace.ts';
import { findTroubleSpots, type TroubleKind } from './trouble-spots.ts';
import { innerParts } from './trouble-spots-reading.ts';
import type { AngleUnit, CurvePiece, Expr, Interval, ParameterValues, Point, RealFunction, VariableName, Viewport } from './types.ts';

export { sampleImplicit, sampleRegion, type RegionDrawing } from './sample-grid.ts';

const STARTING_POINTS = 128;
/** For y against x, the narrowest a segment is split to. */
const NARROWEST_SPLIT_PX = 0.05;
const POINTS_PER_HALF_TURN = 64;
const LEAST_POINTS_ON_STRETCH = 8;
/** Starting points shared between all the stretches of a curve that breaks very often. */
const MOST_STARTING_POINTS = 8_000;
const BISECTIONS_TO_A_PEAK = 30;
/** Places along a stretch of a polar curve where the sign of r is asked. */
const SIGN_PROBE_SHARES = [0.31, 0.5, 0.77];
/** Gradients are looked at much more closely than heights, so that waves a few pixels long keep their full height. */
const PEAK_PLACES_PER_POINT = 8;
const MOST_PEAK_PLACES = 8_192;

const FULL_TURN = 2 * Math.PI;
const MOST_TURNS = 6;
/** Angles at which a polar curve is compared with itself some turns later. */
const PROBE_ANGLES = [0.1, 0.7, 1.9, 2.8, 4.4];
const SAME_RADIUS = 1e-9;
const DEFAULT_T = 10;

const DIRECT_TRIG: ReadonlySet<string> = new Set(['sin', 'cos', 'tan', 'sec', 'cosec', 'cot']);

/** A break of the curve, or nothing wrong, at a value of the parameter. */
interface Cut { readonly t: number; readonly kind: BreakKind }

interface Spots { readonly cuts: readonly Cut[]; readonly smooth: readonly number[]; readonly isComplete: boolean }

const breakKindOf = (kind: TroubleKind): BreakKind => (kind === 'corner' || kind === 'smooth' ? null : kind);

/** The places where any of the expressions breaks, and those where it only turns sharply. */
function spotsIn(exprs: readonly Expr[], parameters: ParameterValues, range: Interval): Spots {
  const found = exprs.map((expr) => findTroubleSpots(expr, parameters, range));
  const all = found.flatMap(({ spots }) => spots).sort((first, second) => first.x - second.x);
  const cuts = new Map<number, BreakKind>();
  const smooth: number[] = [];
  for (const { x, kind } of all) {
    const breakKind = breakKindOf(kind);
    if (breakKind === null) smooth.push(x);
    else if (cuts.get(x) !== 'asymptote') cuts.set(x, breakKind);
  }
  return { cuts: [...cuts].map(([t, kind]) => ({ t, kind })), smooth, isComplete: found.every(({ isComplete }) => isComplete) };
}

/** The tops and bottoms of spikes between places already being looked at: where the gradient changes sign. */
function peaksBetween(gradient: RealFunction, places: readonly number[]): readonly number[] {
  const peaks: number[] = [];
  let last: { readonly t: number; readonly sign: number } | null = null;
  for (const t of places) {
    const sign = Math.sign(gradient(t));
    if (Number.isNaN(sign)) last = null;
    if (Number.isNaN(sign) || sign === 0) continue;
    if (last !== null && sign !== last.sign) {
      let [low, high] = [last.t, t];
      for (let step = 0; step < BISECTIONS_TO_A_PEAK; step += 1) {
        const middle = (low + high) / 2;
        if (Math.sign(gradient(middle)) === last.sign) low = middle;
        else high = middle;
      }
      peaks.push((low + high) / 2);
    }
    last = { t, sign };
  }
  return peaks;
}

/** The expression's gradient, or null if it is too long to work out. */
function gradientOf(expr: Expr, variable: VariableName, parameters: ParameterValues): RealFunction | null {
  const derivative = differentiate(substituteParameters(expr, parameters), variable);
  return isGivenUp(derivative) ? null : compile(derivative, variable, {});
}

interface StretchPlan {
  readonly range: Interval;
  /** In order. */
  readonly cuts: readonly Cut[];
  /** Places that must be looked at, such as corners. */
  readonly seeds: readonly number[];
  /** The gradients of the coordinates, whose changes of sign are more places to look at. */
  readonly gradients: readonly (RealFunction | null)[];
  /** How many points a stretch of this width starts with. */
  readonly countFor: (width: number) => number;
  readonly narrowestStep: number;
}

/** One stretch between each pair of neighbouring cuts, the ends of the range included. */
function stretchesBetween({ range, cuts, seeds: knownSeeds, gradients, countFor, narrowestStep }: StretchPlan): readonly Stretch[] {
  const kindByPlace = new Map(cuts.map(({ t, kind }) => [t, kind]));
  const kindAt = (t: number): BreakKind => kindByPlace.get(t) ?? null;
  const inside = cuts.map(({ t }) => t).filter((t) => t > range.from && t < range.to);
  const edges = [range.from, ...inside, range.to];
  const most = Math.max(LEAST_POINTS_ON_STRETCH, Math.floor(MOST_STARTING_POINTS / (edges.length - 1)));
  return edges.slice(1).map((to, index) => {
    const from = edges[index] ?? to;
    const startCount = Math.min(most, countFor(to - from));
    const placeCount = Math.min(startCount * PEAK_PLACES_PER_POINT, Math.ceil(MOST_PEAK_PLACES / (edges.length - 1)));
    const places = Array.from({ length: placeCount }, (_, step) => from + ((to - from) * (step + 0.5)) / placeCount);
    const peaks = gradients.flatMap((gradient) => (gradient === null ? [] : peaksBetween(gradient, places)));
    const seeds = [...knownSeeds, ...peaks].filter((t) => t > from && t < to);
    return { from, to, fromKind: kindAt(from), toKind: kindAt(to), startCount, seeds, narrowestStep, isNegativeR: () => false };
  });
}

/** The pieces of a curve, within the point limit. */
function tracedPieces(position: Position, screen: Screen, stretches: readonly Stretch[], areBreaksAllKnown: boolean): readonly CurvePiece[] {
  const traceWithin = (pointLimit: number): readonly TracedPiece[] => traceStretches(position, screen, stretches, areBreaksAllKnown, pointLimit);
  let traced = traceWithin(POINT_LIMIT);
  // Two pieces that meet both have the point where they do, so half as many places can never be too many points.
  if (traced.reduce((sum, { points }) => sum + points.length, 0) > POINT_LIMIT) traced = traceWithin(POINT_LIMIT / 2);
  return traced.map(({ points, isNegativeR }) => ({ points, part: isNegativeR ? 'negative-r' : 'normal' }));
}

/** The curve second = expr(first) across the window, with first along the screen. */
function sampleAlong(expr: Expr, variable: VariableName, parameters: ParameterValues, screen: Screen): readonly CurvePiece[] {
  const range: Interval = { from: screen.view.left, to: screen.view.right, includesFrom: true, includesTo: true };
  const { cuts, smooth, isComplete } = spotsIn([expr], parameters, range);
  const f = compile(expr, variable, parameters);
  const stretches = stretchesBetween({
    range,
    cuts,
    seeds: smooth,
    gradients: [gradientOf(expr, variable, parameters)],
    countFor: () => STARTING_POINTS,
    narrowestStep: NARROWEST_SPLIT_PX * screen.unitsPerPxAcross,
  });
  return tracedPieces((x) => ({ x, y: f(x) }), screen, stretches, isComplete);
}

/** y = expr as unbroken pieces. Never joins across an asymptote or a gap (spec 2.6). */
export function sampleCartesian(expr: Expr, parameters: ParameterValues, view: Viewport): readonly CurvePiece[] {
  const screen = screenOf(view);
  return screen === null ? [] : sampleAlong(expr, 'x', parameters, screen);
}

/** x = expr, where expr is in y: the same thing with the axes swapped. */
export function sampleSideways(expr: Expr, parameters: ParameterValues, domain: Interval | null, view: Viewport): readonly CurvePiece[] {
  const { left, right, bottom, top, widthPx, heightPx } = view;
  const screen = screenOf({ left: bottom, right: top, bottom: left, top: right, widthPx: heightPx, heightPx: widthPx });
  if (screen === null) return [];
  const limited: Expr = domain === null ? expr : { kind: 'restrict', operand: expr, argument: { kind: 'variable', name: 'y' }, domain };
  return sampleAlong(limited, 'y', parameters, screen).map(({ points, part }) => ({ part, points: points.map(({ x, y }) => ({ x: y, y: x })) }));
}

/** Whether a trig function of the angle is in the expression, and whether the angle is also used outside one. */
function usesOfVariable(expr: Expr): { readonly isInTrig: boolean; readonly isOutsideTrig: boolean } {
  if (expr.kind === 'variable') return { isInTrig: false, isOutsideTrig: true };
  if (expr.kind === 'call' && DIRECT_TRIG.has(expr.name)) return { isInTrig: containsVariable(expr.argument), isOutsideTrig: false };
  const uses = innerParts(expr).map(usesOfVariable);
  return { isInTrig: uses.some((use) => use.isInTrig), isOutsideTrig: uses.some((use) => use.isOutsideTrig) };
}

function hasTrig(expr: Expr): boolean {
  if (expr.kind === 'call' && DIRECT_TRIG.has(expr.name)) return true;
  return innerParts(expr).some(hasTrig);
}

/** The number of whole turns after which a polar curve repeats itself, up to 6. */
function turnsToRepeat(expr: Expr): number {
  const radiusAt = compile(expr, 'theta', {});
  const isSame = (first: number, second: number): boolean =>
    Object.is(first, second) || Math.abs(first - second) <= SAME_RADIUS * Math.max(1, Math.abs(first));
  for (let turns = 1; turns < MOST_TURNS; turns += 1) {
    if (PROBE_ANGLES.every((angle) => isSame(radiusAt(angle), radiusAt(angle + turns * FULL_TURN)))) return turns;
  }
  return MOST_TURNS;
}

/** How far the angle (or t) runs when no domain is typed. Takes the expressions as typed, before normaliseAngles. */
export function defaultRange(kind: 'polar' | 'parametric', asTyped: readonly Expr[], unit: AngleUnit): Interval {
  const from = (start: number, to: number): Interval => ({ from: start, to, includesFrom: true, includesTo: true });
  if (kind === 'parametric') {
    if (!asTyped.some(hasTrig)) return from(-DEFAULT_T, DEFAULT_T);
    return from(0, unit === 'degrees' ? 360 : FULL_TURN);
  }
  const [radius] = asTyped;
  if (radius === undefined) return from(0, FULL_TURN);
  const { isInTrig, isOutsideTrig } = usesOfVariable(radius);
  if (isOutsideTrig) return from(0, 2 * FULL_TURN);
  return from(0, isInTrig ? turnsToRepeat(radius) * FULL_TURN : FULL_TURN);
}

const isDrawableRange = ({ from, to }: Interval): boolean => Number.isFinite(to - from) && from < to;

/** A share of the starting points for the whole range, by width. */
const angleCount = (range: Interval) => {
  const total = Math.max(STARTING_POINTS, POINTS_PER_HALF_TURN * Math.ceil((range.to - range.from) / Math.PI));
  return (width: number): number => Math.max(LEAST_POINTS_ON_STRETCH, Math.ceil((total * width) / (range.to - range.from)));
};

export function samplePolar(expr: Expr, parameters: ParameterValues, range: Interval, view: Viewport): readonly CurvePiece[] {
  const screen = screenOf(view);
  if (screen === null || !isDrawableRange(range)) return [];
  const { cuts, smooth, isComplete } = spotsIn([expr], parameters, range);
  const radiusAt = compile(expr, 'theta', parameters);
  const gradients = [gradientOf(expr, 'theta', parameters)];
  const zeros = findZeros(expr, parameters, range);
  // Where r reaches 0 at a break, the break already ends the piece.
  const breaks = new Set(cuts.map(({ t }) => t));
  const signChanges = zeros.zeros.filter(({ x, changesSign }) => changesSign && !breaks.has(x)).map(({ x }) => ({ t: x, kind: 'zero' as const }));
  const allCuts = [...cuts, ...signChanges].sort((first, second) => first.t - second.t);
  const stretches = stretchesBetween({ range, cuts: allCuts, seeds: smooth, gradients, countFor: angleCount(range), narrowestStep: 0 }).map((stretch) => {
    // Between two changes of sign r keeps one sign. It may touch 0, so more than one angle is asked.
    const width = stretch.to - stretch.from;
    const isMostlyNegative = SIGN_PROBE_SHARES.filter((share) => radiusAt(stretch.from + share * width) < 0).length > 1;
    return { ...stretch, isNegativeR: zeros.isComplete ? () => isMostlyNegative : (t: number) => radiusAt(t) < 0 };
  });
  const position: Position = (angle) => {
    const radius = radiusAt(angle);
    return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
  };
  return tracedPieces(position, screen, stretches, isComplete);
}

export function sampleParametric(x: Expr, y: Expr, parameters: ParameterValues, range: Interval, view: Viewport): readonly CurvePiece[] {
  const screen = screenOf(view);
  if (screen === null || !isDrawableRange(range)) return [];
  const { cuts, smooth, isComplete } = spotsIn([x, y], parameters, range);
  const xAt = compile(x, 't', parameters);
  const yAt = compile(y, 't', parameters);
  const gradients = [gradientOf(x, 't', parameters), gradientOf(y, 't', parameters)];
  const stretches = stretchesBetween({ range, cuts, seeds: smooth, gradients, countFor: angleCount(range), narrowestStep: 0 });
  const position: Position = (t): Point => ({ x: xAt(t), y: yAt(t) });
  return tracedPieces(position, screen, stretches, isComplete);
}
