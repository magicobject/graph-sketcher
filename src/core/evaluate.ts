import type { AngleUnit, Expr, ParameterValues, RealFunction, VariableName } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

/** Rewrites trig of degrees as trig of radians, so every later module works in radians only (spec 2.2). */
export function normaliseAngles(_expr: Expr, _unit: AngleUnit): Expr {
  return notBuiltYet('WP2');
}

/** Builds a fast function of one variable. Built from closures: the site's security policy forbids turning text into code. */
export function compile(_expr: Expr, _variable: VariableName, _parameters: ParameterValues): RealFunction {
  return notBuiltYet('WP2');
}

/** The same for an expression in x and y (circles, conics, regions). */
export function compileInXAndY(_expr: Expr, _parameters: ParameterValues): (x: number, y: number) => number {
  return notBuiltYet('WP2');
}
