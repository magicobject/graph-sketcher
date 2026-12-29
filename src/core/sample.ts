import type { AngleUnit, CurvePiece, Expr, Interval, ParameterValues, Point, Relation, Viewport } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

/** y = expr as unbroken pieces. Never joins across an asymptote or a gap (spec 2.6). */
export function sampleCartesian(_expr: Expr, _parameters: ParameterValues, _view: Viewport): readonly CurvePiece[] {
  return notBuiltYet('WP6');
}

/** x = expr, where expr is in y: the same thing with the axes swapped. */
export function sampleSideways(_expr: Expr, _parameters: ParameterValues, _domain: Interval | null, _view: Viewport): readonly CurvePiece[] {
  return notBuiltYet('WP6');
}

/** How far the angle (or t) runs when no domain is typed. Takes the expressions as typed, before normaliseAngles. */
export function defaultRange(_kind: 'polar' | 'parametric', _asTyped: readonly Expr[], _unit: AngleUnit): Interval {
  return notBuiltYet('WP6');
}

export function samplePolar(_expr: Expr, _parameters: ParameterValues, _range: Interval, _view: Viewport): readonly CurvePiece[] {
  return notBuiltYet('WP6');
}

export function sampleParametric(_x: Expr, _y: Expr, _parameters: ParameterValues, _range: Interval, _view: Viewport): readonly CurvePiece[] {
  return notBuiltYet('WP6');
}

/** The curve left = right, by marching squares. */
export function sampleImplicit(_left: Expr, _right: Expr, _parameters: ParameterValues, _view: Viewport): readonly CurvePiece[] {
  return notBuiltYet('WP6');
}

export interface RegionDrawing { readonly inside: readonly (readonly Point[])[]; readonly boundary: readonly CurvePiece[] }

/** The side of a boundary that is true, as polygons to fill. */
export function sampleRegion(_left: Expr, _relation: Relation, _right: Expr, _parameters: ParameterValues, _view: Viewport): RegionDrawing {
  return notBuiltYet('WP6');
}
