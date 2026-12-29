import type { Expr, Interval, ParameterValues } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

/** 'edge': the curve has a value on one side only. 'smooth': nothing is wrong here after all. */
export type TroubleKind = 'asymptote' | 'hole' | 'jump' | 'corner' | 'edge' | 'smooth';
export interface TroubleSpot { readonly x: number; readonly kind: TroubleKind }

/** Found from the expression, never from the picture (spec 2.5). Left to right, with no limit on how many. */
export function findTroubleSpots(_expr: Expr, _parameters: ParameterValues, _range: Interval): readonly TroubleSpot[] {
  return notBuiltYet('WP5');
}

/** The parts of the range where the curve has a value, left to right. A single missing point does not split a stretch. */
export function stretchesWithValues(_expr: Expr, _parameters: ParameterValues, _range: Interval): readonly Interval[] {
  return notBuiltYet('WP5');
}
