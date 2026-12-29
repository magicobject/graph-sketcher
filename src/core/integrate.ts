import type { AreaResult, Expr, ParameterValues, Point, StripEstimate } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

/** The area between y = expr and the x-axis. from may be greater than to. */
export function areaUnderCurve(_expr: Expr, _parameters: ParameterValues, _from: number, _to: number): AreaResult {
  return notBuiltYet('WP7');
}

/** The area between two curves. 'above' means the first curve is above the second. */
export function areaBetweenCurves(_first: Expr, _second: Expr, _parameters: ParameterValues, _from: number, _to: number): AreaResult {
  return notBuiltYet('WP7');
}

/** The integral from `from` to x, at evenly spaced x up to `to`: worked out in one pass, so it can follow a drag. null when areaUnderCurve would refuse. */
export function runningTotal(_expr: Expr, _parameters: ParameterValues, _from: number, _to: number, _pointCount: number): readonly Point[] | null {
  return notBuiltYet('WP7');
}

/** Half the integral of r squared. null when r is undefined somewhere in the range. */
export function polarArea(_expr: Expr, _parameters: ParameterValues, _from: number, _to: number): number | null {
  return notBuiltYet('WP7');
}

/** null when areaUnderCurve would refuse, or strips is not a whole number from 1 to 100. */
export function trapeziumRule(_expr: Expr, _parameters: ParameterValues, _from: number, _to: number, _strips: number): StripEstimate | null {
  return notBuiltYet('WP7');
}
