// A worked-out number put back into an expression or into words (spec 2.9): exact, or a short decimal, never rounded unasked.
import { recogniseExact } from './format.ts';
import type { ExactValue, Expr } from './types.ts';

/** The most places a number may have and still be written as the decimal it is. */
const DECIMAL_PLACES = 6;
/** A fraction with a bigger bottom than this reads worse than its decimal: 0.37, not 37/100. */
const LARGEST_USUAL_BOTTOM = 12;
const CLOSE = 1e-12;

export interface WrittenNumber {
  readonly text: string;
  readonly expr: Expr;
  /** True when it is written as a decimal. */
  readonly isDecimal: boolean;
}

/** The exact form of a value, or null. A tiny number that is only close to 0 is not called 0. */
export function exactUnlessLost(value: number): ExactValue | null {
  const exact = recogniseExact(value);
  return exact === null || (exact.value === 0 && value !== 0) ? null : exact;
}

/** The decimal of at most 6 places that the value is, but for rounding, or null. */
export function shortDecimalOf(value: number): number | null {
  const rounded = Number(value.toFixed(DECIMAL_PLACES));
  const isClose = Math.abs(rounded - value) <= CLOSE * Math.max(1, Math.abs(value));
  return isClose && (rounded !== 0 || value === 0) ? rounded : null;
}

function literal(value: number): Expr {
  const size: Expr = { kind: 'number', value: Math.abs(value) };
  return value < 0 ? { kind: 'negate', operand: size } : size;
}

/** null when the value is neither exact nor a short decimal. */
export function writtenNumber(value: number): WrittenNumber | null {
  const exact = exactUnlessLost(value);
  const decimal = shortDecimalOf(value);
  const bottom = Number(/^-?\d+\/(\d+)$/.exec(exact?.text ?? '')?.[1] ?? 0);
  if (exact !== null && (decimal === null || bottom <= LARGEST_USUAL_BOTTOM)) return { text: exact.text, expr: exact.expr, isDecimal: false };
  return decimal === null ? null : { text: String(decimal), expr: literal(decimal), isDecimal: true };
}

/** For a new equation: a number that is neither exact nor short is kept as it is. */
export function exactNumberExpr(value: number): Expr {
  return writtenNumber(value)?.expr ?? literal(value);
}
