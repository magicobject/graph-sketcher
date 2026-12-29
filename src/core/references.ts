import type { CurveName, Expr, Interval } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

export type Expansion =
  | { readonly ok: true; readonly expr: Expr }
  | { readonly ok: false; readonly reason: 'not-defined' | 'circular' | 'too-big'; readonly name: CurveName };

/** Replaces f(...) and g(...) with the curve they name. Everything must have been through normaliseAngles first (spec 2.1). */
export function expandReferences(_expr: Expr, _definitions: Readonly<Partial<Record<CurveName, Expr>>>): Expansion {
  return notBuiltYet('WP3');
}

/** Wraps a curve in x with its typed domain. null leaves it as it is. */
export function restrictTo(_expr: Expr, _domain: Interval | null): Expr {
  return notBuiltYet('WP3');
}
