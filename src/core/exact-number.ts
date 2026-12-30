// A worked-out number put back into an expression, in exact form where it has one (spec 2.9).
import { recogniseExact } from './format.ts';
import type { ExactValue, Expr } from './types.ts';

/** The exact form of a value, or null. A tiny number that is only close to 0 is not called 0. */
export function exactUnlessLost(value: number): ExactValue | null {
  const exact = recogniseExact(value);
  return exact === null || (exact.value === 0 && value !== 0) ? null : exact;
}

export function exactNumberExpr(value: number): Expr {
  const exact = exactUnlessLost(value);
  if (exact !== null) return exact.expr;
  const size: Expr = { kind: 'number', value: Math.abs(value) };
  return value < 0 ? { kind: 'negate', operand: size } : size;
}
