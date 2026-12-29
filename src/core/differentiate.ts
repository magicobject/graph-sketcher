import type { Expr, VariableName } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

/** The derivative, already simplified. Needs normaliseAngles and expandReferences to have been applied. */
export function differentiate(_expr: Expr, _variable: VariableName): Expr {
  return notBuiltYet('WP3');
}

/** Tidies an expression without changing its value anywhere it is defined (spec 2.4). */
export function simplify(_expr: Expr): Expr {
  return notBuiltYet('WP3');
}
