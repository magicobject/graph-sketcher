// The height of a curve at a place where it may break, such as \u221a5 for \u221a(5 - x^2) (spec 2.9). A computer cannot hold \u221a5, and
// at the nearest number it can hold the curve has no value, or one far too high. So the curve is read as at the true place.
import { withParts } from './references.ts';
import { readerOf, type Reader } from './trouble-spots-reading.ts';
import type { Height } from './trouble-spots-survey.ts';
import type { Expr, FunctionName, VariableName } from './types.ts';

/** A place on the x-axis, and how far out it may be. */
interface Place { readonly x: number; readonly xError: number }

/** An input at which a function's domain ends. */
type DomainEnd = -1 | 0 | 1;

/**
 * The functions whose value at the end of their domain rounding can hide. The rest, such as ln, and sech^-1 at 0, have none
 * there, and a reading of them says so by itself.
 */
const DOMAIN_ENDS: Readonly<Partial<Record<FunctionName, readonly DomainEnd[]>>> = {
  asin: [-1, 1], acos: [-1, 1], asec: [-1, 1], acosec: [-1, 1], acosh: [1], asech: [1],
};

const exactly = (end: DomainEnd): Expr =>
  (end === -1 ? { kind: 'negate', operand: { kind: 'number', value: 1 } } : { kind: 'number', value: end });

/** How far to each side of a place to look for the usual size of the heights there, for the size of x. */
const A_LITTLE_WAY = 1e-6;
/** The most that rounding may leave unknown, as a share of that size. */
const MOST_ERROR_SHARE = 0.1;

/**
 * The height at a place, or null if there is none or rounding hides it. A hair from the asymptote of 1/(x^2 - 5) the error is far
 * larger than the heights nearby, so the reading says nothing. In 10^20 (x^2 - 5) it is large too, but nothing beside them.
 */
function heightIn(read: Reader, place: Place): Height | null {
  const { value, error, gap } = read(place.x, place.xError);
  if (gap !== null) return null;
  const step = A_LITTLE_WAY * Math.max(1, Math.abs(place.x));
  const nearby = [read(place.x - step, 0), read(place.x + step, 0)].filter((reading) => reading.gap === null);
  const usualSize = Math.max(1, Math.abs(value), ...nearby.map((reading) => Math.abs(reading.value)));
  return error <= MOST_ERROR_SHARE * usualSize ? { value, error } : null;
}

/** The expression with the input of every root, power and inverse function that is at the end of its domain put exactly there. */
function withExactDomainEnds(expr: Expr, variable: VariableName, place: Place): Expr {
  const exactInput = (input: Expr, ends: readonly DomainEnd[]): Expr => {
    const height = heightIn(readerOf(input, variable, false), place);
    const end = ends.find((candidate) => height !== null && Math.abs(height.value - candidate) <= height.error);
    return end === undefined ? input : exactly(end);
  };
  // From the inside out: in \u221a(1 - \u221a(5 - x^2)) the inner root must be exactly 0 first.
  const part = withParts(expr, (inner) => withExactDomainEnds(inner, variable, place));
  if (part.kind === 'root') return { ...part, argument: exactInput(part.argument, [0]) };
  if (part.kind === 'binary' && part.operator === 'power') return { ...part, left: exactInput(part.left, [0]) };
  const ends = part.kind === 'call' ? DOMAIN_ENDS[part.name] : undefined;
  return part.kind === 'call' && ends !== undefined ? { ...part, argument: exactInput(part.argument, ends) } : part;
}

/** The height at the true place that x stands for, or null if the curve has no value there, as for ln 0 and 1/0. */
export function heightAtTruePlace(curve: Expr, variable: VariableName, place: Place): Height | null {
  return heightIn(readerOf(withExactDomainEnds(curve, variable, place), variable, false), place);
}
