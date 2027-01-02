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

/** How far to each side of a place, for the size of x, the input is read to see how big it gets there. */
const BESIDE_PLACE = 1e-6;

const exactly = (end: DomainEnd): Expr =>
  (end === -1 ? { kind: 'negate', operand: { kind: 'number', value: 1 } } : { kind: 'number', value: end });

/** The height at a place, or null if there is none or rounding hides whether there is. */
function heightIn(read: Reader, place: Place): Height | null {
  const { value, error, gap } = read(place.x, place.xError);
  return gap === null ? { value, error } : null;
}

/**
 * How big the input is, or for all that can be told may be, a little to each side of the place, and at least 1. Almost on an
 * asymptote, as 1/(x^2 - 3) is beside \u221a3, the error in the input at the place can be bigger than that: it is then no reason to
 * call the input 0. Beside a repeated zero, as of (x - \u221a7)^3 multiplied out, the input is all rounding noise, so its error
 * counts towards its size.
 */
function reachNear(read: Reader, { x, xError }: Place): number {
  const step = BESIDE_PLACE * Math.max(1, Math.abs(x));
  const heights = [x - step, x + step].map((besideX) => heightIn(read, { x: besideX, xError }));
  return Math.max(1, ...heights.map((height) => (height === null ? 0 : Math.abs(height.value) + height.error)));
}

/** The expression with the input of every root, power and inverse function that is at the end of its domain put exactly there. */
function withExactDomainEnds(expr: Expr, variable: VariableName, place: Place): Expr {
  const exactInput = (input: Expr, ends: readonly DomainEnd[]): Expr => {
    const read = readerOf(input, variable, false);
    const height = heightIn(read, place);
    if (height === null) return input;
    const furthestFromEnd = Math.min(height.error, reachNear(read, place));
    const end = ends.find((candidate) => Math.abs(height.value - candidate) <= furthestFromEnd);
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
