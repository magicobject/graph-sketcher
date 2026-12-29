import type { AngleUnit, Expr, Interval, InverseFormula, ParameterValues } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

/** The widest stretches of the range on which the function is one-to-one, left to right. None for a flat line. */
export function oneToOnePieces(_expr: Expr, _parameters: ParameterValues, _range: Interval): readonly Interval[] {
  return notBuiltYet('WP8');
}

/** The y-values the function takes on a one-to-one stretch: the domain of the inverse. */
export function valuesOnStretch(_expr: Expr, _parameters: ParameterValues, _stretch: Interval): Interval {
  return notBuiltYet('WP8');
}

/**
 * The inverse on one stretch as a formula in x, or null when this app cannot find one.
 * Takes the expression before normaliseAngles, so that a machine in degrees says "sin", not "multiply by π/180".
 */
export function findInverseFormula(_asTyped: Expr, _unit: AngleUnit, _parameters: ParameterValues, _stretch: Interval): InverseFormula | null {
  return notBuiltYet('WP8');
}
