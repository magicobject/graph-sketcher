import type { Expr, FeatureReport, Interval, ParameterValues, Point } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

/** Everything worth labelling on y = expr, sorted by kind (in the order of the Feature type) and then by x. */
export function findFeatures(_expr: Expr, _parameters: ParameterValues, _range: Interval): FeatureReport {
  return notBuiltYet('WP5');
}

export function findIntersections(_first: Expr, _second: Expr, _parameters: ParameterValues, _range: Interval): readonly Point[] {
  return notBuiltYet('WP5');
}
