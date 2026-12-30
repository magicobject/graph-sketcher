// Sums in exact fractions, so that no rounding reaches a formula: 2.7^2/4 is 1.8225 and not 1.8225000000000002.
import { exactUnlessLost, shortDecimalOf } from './exact-number.ts';

interface Fraction { readonly top: bigint; readonly bottom: bigint }
/** A fraction where the number is one, and otherwise (\u03c0, \u221a2) an ordinary computer number. */
export type Amount = Fraction | number;

const DECIMAL_SCALE = 1_000_000;

function common(first: bigint, second: bigint): bigint {
  return second === 0n ? (first < 0n ? -first : first) : common(second, first % second);
}

/** The bottom is not 0. Cancelled down, with a positive bottom. */
function fraction(top: bigint, bottom: bigint): Fraction {
  const divisor = common(top, bottom) * (bottom < 0n ? -1n : 1n);
  return { top: top / divisor, bottom: bottom / divisor };
}

/** A worked-out value as a fraction if it is a plain one or a short decimal, such as 0.30000000000000004 for 3/10. */
export function amountOf(value: number): Amount {
  const written = exactUnlessLost(value)?.text ?? '';
  const parts = /^(-?\d+)(?:\/(\d+))?$/.exec(written);
  if (parts !== null) return fraction(BigInt(parts[1] ?? '0'), BigInt(parts[2] ?? '1'));
  const decimal = shortDecimalOf(value);
  if (decimal === null || !Number.isFinite(decimal * DECIMAL_SCALE)) return value;
  return fraction(BigInt(Math.round(decimal * DECIMAL_SCALE)), BigInt(DECIMAL_SCALE));
}

export const valueOf = (amount: Amount): number => (typeof amount === 'number' ? amount : Number(amount.top) / Number(amount.bottom));
export const isZero = (amount: Amount): boolean => valueOf(amount) === 0;

function combined(first: Amount, second: Amount, exactly: (one: Fraction, other: Fraction) => Fraction, roughly: (one: number, other: number) => number): Amount {
  return typeof first === 'number' || typeof second === 'number' ? roughly(valueOf(first), valueOf(second)) : exactly(first, second);
}

export const sum = (first: Amount, second: Amount): Amount =>
  combined(first, second, (a, b) => fraction(a.top * b.bottom + b.top * a.bottom, a.bottom * b.bottom), (a, b) => a + b);
export const times = (first: Amount, second: Amount): Amount =>
  combined(first, second, (a, b) => fraction(a.top * b.top, a.bottom * b.bottom), (a, b) => a * b);
/** second must not be 0. */
export const over = (first: Amount, second: Amount): Amount =>
  combined(first, second, (a, b) => fraction(a.top * b.bottom, a.bottom * b.top), (a, b) => a / b);
export const minus = (amount: Amount): Amount => times(amount, amountOf(-1));
export const difference = (first: Amount, second: Amount): Amount => sum(first, minus(second));
