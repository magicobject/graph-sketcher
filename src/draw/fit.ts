// The window that shows the curves (spec 3, E9, and spec 2.10), when the student has not chosen one.
import { findFeatures } from '../core/analyse.ts';
import { fitWindow, withEqualScales } from '../core/view.ts';
import { sampleParametric, samplePolar } from '../core/sample.ts';
import type { AngleUnit, AppState, Expr, Feature, Interval, ParameterValues, Point, Viewport } from '../core/types.ts';
import { hasWaves, type Drawable, type PreparedLine } from './prepare.ts';

/** With no features the window is -10 to 10; with them it is at least this wide. */
const LEAST_SPAN = 10;
const SPAN_WITH_NO_FEATURES = 20;
/** Waves and closed curves are shown close up: a wave of height 1 in a window 10 high is nearly flat. */
const LEAST_SPAN_FOR_WAVES = 3;
const LEAST_SPAN_FOR_SHAPES = 2.5;
const SEARCH_RANGE: Interval = { from: -10, to: 10, includesFrom: true, includesTo: true };
/** A window big enough to hold any ordinary closed curve, for finding how far it reaches. */
const SHAPE_SEARCH: Viewport = { left: -200, right: 200, bottom: -200, top: 200, widthPx: 800, heightPx: 800 };

export interface Size { readonly widthPx: number; readonly heightPx: number }

function trigRange(unit: AngleUnit): Interval {
  const [from, to] = unit === 'degrees' ? [0, 360] : [-2 * Math.PI, 2 * Math.PI];
  return { from, to, includesFrom: true, includesTo: true };
}

function featurePoint(feature: Feature): Point | null {
  switch (feature.kind) {
    case 'root': return { x: feature.x, y: 0 };
    case 'y-intercept': return { x: 0, y: feature.y };
    case 'turning-point':
    case 'inflection':
    case 'corner':
    case 'hole': return { x: feature.x, y: feature.y };
    case 'vertical-asymptote': return { x: feature.x, y: 0 };
    case 'end-asymptote': return feature.gradient === 0 ? { x: 0, y: feature.intercept } : null;
    default: {
      const unreachable: never = feature;
      return unreachable;
    }
  }
}

interface Wanted {
  readonly points: readonly Point[];
  readonly kind: 'curve' | 'wave' | 'shape';
  readonly hasAsymptote: boolean;
}

function pointsOfCartesian(expr: Expr, parameters: ParameterValues, unit: AngleUnit): Wanted {
  const isWave = hasWaves(expr);
  const range = isWave ? trigRange(unit) : SEARCH_RANGE;
  const { features } = findFeatures(expr, parameters, range);
  const points = features.map(featurePoint).filter((point) => point !== null);
  const ends = isWave ? [{ x: range.from, y: 0 }, { x: range.to, y: 0 }] : [];
  return { points: [...points, ...ends], kind: isWave ? 'wave' : 'curve', hasAsymptote: features.some((feature) => feature.kind === 'vertical-asymptote') };
}

function wantedFor(drawable: Drawable, parameters: ParameterValues, unit: AngleUnit): Wanted {
  const shape = (points: readonly Point[]): Wanted => ({ points, kind: 'shape', hasAsymptote: false });
  switch (drawable.kind) {
    case 'cartesian': return pointsOfCartesian(drawable.expr, parameters, unit);
    case 'polar': return shape(samplePolar(drawable.expr, parameters, drawable.range, SHAPE_SEARCH).flatMap((piece) => piece.points));
    case 'parametric': return shape(sampleParametric(drawable.x, drawable.y, parameters, drawable.range, SHAPE_SEARCH).flatMap((piece) => piece.points));
    case 'point': return Number.isFinite(drawable.x) && Number.isFinite(drawable.y) ? shape([{ x: drawable.x, y: drawable.y }]) : shape([]);
    case 'sideways':
    case 'polar-line':
    case 'implicit':
    case 'region': return { points: [], kind: 'curve', hasAsymptote: false };
    default: {
      const unreachable: never = drawable;
      return unreachable;
    }
  }
}

/** Polar curves and circles always get equal scales (E9). */
export function needsEqualScales(lines: readonly PreparedLine[]): boolean {
  return lines.some((line) => line.status === 'ready' && ['polar', 'polar-line', 'parametric', 'implicit'].includes(line.drawable.kind));
}

/** Only the outermost points of a long curve matter to the window. */
function cornersOf(points: readonly Point[]): readonly Point[] {
  if (points.length <= 4) return points;
  let left = Infinity;
  let right = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;
  for (const { x, y } of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    bottom = Math.min(bottom, y);
    top = Math.max(top, y);
  }
  return [{ x: left, y: bottom }, { x: right, y: top }];
}

export function fittedView(lines: readonly PreparedLine[], parameters: ParameterValues, unit: AngleUnit, size: Size): Viewport {
  const wanted = lines.flatMap((line) => (line.status === 'ready' ? [wantedFor(line.drawable, parameters, unit)] : []));
  const points = wanted.flatMap((curve) => cornersOf(curve.points));
  const withPoints = wanted.filter((curve) => curve.points.length > 0);
  const isAll = (kind: Wanted['kind']): boolean => withPoints.length > 0 && withPoints.every((curve) => curve.kind === kind);
  const span = points.length === 0 ? SPAN_WITH_NO_FEATURES : isAll('shape') ? LEAST_SPAN_FOR_SHAPES : LEAST_SPAN;
  const isLowWave = isAll('wave') && withPoints.every((curve) => !curve.hasAsymptote) && wanted.length === withPoints.length;
  const across = fitWindow(points, span, size.widthPx, size.heightPx, false);
  const up = fitWindow(points, isLowWave ? LEAST_SPAN_FOR_WAVES : span, size.widthPx, size.heightPx, false);
  const fitted: Viewport = { ...across, bottom: up.bottom, top: up.top };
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
