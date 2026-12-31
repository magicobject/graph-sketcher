// What the property tests share: saying which input failed, keeping count, and judging rounding.
import assert from 'node:assert/strict';
import { expandReferences } from '../../src/core/references.ts';
import { toPlainText } from '../../src/core/format.ts';
import type { AngleUnit, Expr, FunctionName, Interval, ParameterValues, VariableName } from '../../src/core/types.ts';
import { partsOf, type Case } from './generator.ts';
import { KNOWN_KIND, MOST_OF_THE_KNOWN_KIND, type KnownFault } from './known-faults.ts';
import { randomFor, SEED } from './random.ts';

/** The tree written out in full, domains and all, by the test itself. Known faults are matched on this. */
export function show(expr: Expr): string {
  switch (expr.kind) {
    case 'number': return expr.value < 0 ? `(${expr.value})` : String(expr.value);
    case 'constant':
    case 'variable':
    case 'parameter': return expr.name;
    case 'negate': return `neg(${show(expr.operand)})`;
    case 'binary': return `${expr.operator}(${show(expr.left)}, ${show(expr.right)})`;
    case 'call': return `${expr.name}(${show(expr.argument)})`;
    case 'log': return `log(${show(expr.base)}, ${show(expr.argument)})`;
    case 'root': return `root${expr.degree}(${show(expr.argument)})`;
    case 'restrict': {
      const { from, to, includesFrom, includesTo } = expr.domain;
      return `restrict(${show(expr.operand)}, ${show(expr.argument)} in ${includesFrom ? '[' : '('}${from}, ${to}${includesTo ? ']' : ')'})`;
    }
    case 'reference': return `${expr.name}${"'".repeat(expr.derivativeOrder)}(${show(expr.argument)})`;
    default: {
      const unreachable: never = expr;
      return unreachable;
    }
  }
}

/** Everything needed to repeat a failure. */
export function describeFailure(one: Case, what: string, point: number | null = null): string {
  const parameters = Object.entries(one.parameters).map(([name, value]) => `${name}=${value}`).join(' ');
  return [
    what,
    `  PROPERTY_SEED=${SEED} case ${one.index} (${one.flavour})${point === null ? '' : `, at ${one.variable} = ${point}`}`,
    `  text: ${toPlainText(one.expr)}`,
    `  tree: ${show(one.expr)}`,
    `  sliders: ${parameters}; f = ${show(one.definitions.f)}; g = ${show(one.definitions.g)}`,
  ].join('\n');
}


export interface Failure {
  readonly input: string;
  readonly message: string;
  /** Set when the failure is the known kind in known-faults.ts: that symptom, on that sort of curve. */
  readonly isKnownKind?: boolean;
}

/** Fails on any failure whose input is not exactly one of the known ones. */
export function assertOnlyKnownFaults(failures: readonly Failure[], known: readonly KnownFault[] = []): void {
  const notListed = failures.filter(({ input }) => !known.some((fault) => fault.input === input));
  const ofKnownKind = notListed.filter((failure) => failure.isKnownKind === true);
  assert.ok(ofKnownKind.length <= MOST_OF_THE_KNOWN_KIND, `${ofKnownKind.length} of "${KNOWN_KIND}" (seed ${SEED}):\n\n${ofKnownKind[0]?.message ?? ''}`);
  const unexplained = notListed.filter((failure) => failure.isKnownKind !== true);
  const shown = unexplained.slice(0, 8).map(({ message }) => message).join('\n\n');
  assert.equal(unexplained.length, 0, `${unexplained.length} failures (seed ${SEED}). The first:\n\n${shown}`);
}

/** The expression with f and g put in, or null when that is refused as too big. */
export function expanded(one: Case, expr: Expr = one.expr): Expr | null {
  const expansion = expandReferences(expr, one.definitions);
  if (expansion.ok) return expansion.expr;
  assert.equal(expansion.reason, 'too-big', describeFailure(one, `expandReferences said ${expansion.reason}`));
  return null;
}

export const isInside = (value: number, { from, to, includesFrom, includesTo }: Interval): boolean =>
  (includesFrom ? value >= from : value > from) && (includesTo ? value <= to : value < to);

// ---------- A second evaluator, to judge rounding ----------

// Where a step divides by exactly 0, or takes the logarithm of 0, there is no value: that is a gap in the curve, not a
// number too large to hold.
const over = (top: number, bottom: number): number => (bottom === 0 ? NaN : top / bottom);
const finiteOrNone = (value: number): number => (Number.isFinite(value) ? value : NaN);
// Spec 2.3: tan, sec, cot and cosec have no value where the cos or sin under them is this near 0.
const overTrig = (top: number, bottom: number, angle: number): number => (Math.abs(bottom) < Math.max(1e-12, 4 * Number.EPSILON * Math.abs(angle)) ? NaN : top / bottom);

const PLAIN_FUNCTIONS: Readonly<Record<FunctionName, (value: number) => number>> = {
  sin: Math.sin, cos: Math.cos, tan: (v) => overTrig(Math.sin(v), Math.cos(v), v),
  sec: (v) => overTrig(1, Math.cos(v), v), cosec: (v) => overTrig(1, Math.sin(v), v), cot: (v) => overTrig(Math.cos(v), Math.sin(v), v),
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  asec: (v) => Math.acos(over(1, v)), acosec: (v) => Math.asin(over(1, v)), // Between 0 and pi. Not pi/2 - atan(v), which is 0 for a v of 1e21.
  acot: (v) => (v === 0 ? Math.PI / 2 : Math.atan(1 / v) + (v > 0 ? 0 : Math.PI)),
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sech: (v) => 1 / Math.cosh(v), cosech: (v) => over(1, Math.sinh(v)), coth: (v) => over(1, Math.tanh(v)),
  asinh: Math.asinh, acosh: Math.acosh, atanh: (v) => (Math.abs(v) === 1 ? NaN : Math.atanh(v)),
  asech: (v) => Math.acosh(over(1, v)), acosech: (v) => Math.asinh(over(1, v)), acoth: (v) => finiteOrNone(Math.atanh(over(1, v))),
  ln: (v) => (v === 0 ? NaN : Math.log(v)), abs: Math.abs,
};

const TAKES_AN_ANGLE: ReadonlySet<FunctionName> = new Set<FunctionName>(['sin', 'cos', 'tan', 'sec', 'cosec', 'cot']);
const GIVES_AN_ANGLE: ReadonlySet<FunctionName> = new Set<FunctionName>(['asin', 'acos', 'atan', 'asec', 'acosec', 'acot']);

/** About 4 units in the last place: the size of the rounding one step of a sum can add. */
const JITTER = 2 ** -50;
const RUNS = 16;

export interface Spread {
  readonly lowest: number;
  readonly highest: number;
  /** Some run had no value. */
  readonly sometimesMissing: boolean;
  /** Some run had a number too large to hold on the way. */
  readonly overflows: boolean;
  /** The run with nothing nudged had a value. */
  readonly hasExactValue: boolean;
}

/**
 * The values the expression takes when every step is nudged by a little rounding, worked out by the test's own evaluator.
 * A wide spread means that the value at this point is not known to better than that, whoever works it out.
 */
export function spreadAt(expr: Expr, variable: VariableName, input: number, parameters: ParameterValues, angleUnit: AngleUnit = 'radians'): Spread {
  const random = randomFor(`jitter ${input}`, 0);
  let lowest = Infinity;
  let highest = -Infinity;
  let sometimesMissing = false;
  let overflows = false;
  let hasExactValue = false;
  let run = 0;
  const nudged = (value: number): number => {
    if (value === Infinity || value === -Infinity) overflows = true;
    // The first run is not nudged, so that what is exactly 0, as u - u is, is seen to be.
    return run === 0 ? value : value * (1 + (random.next() * 2 - 1) * JITTER);
  };
  const valueOf = (part: Expr): number => {
    switch (part.kind) {
      case 'number': return part.value;
      case 'constant': return nudged(part.name === 'pi' ? Math.PI : Math.E);
      case 'variable': return part.name === variable ? input : NaN;
      case 'parameter': return parameters[part.name] ?? 1;
      case 'negate': return -valueOf(part.operand);
      case 'call': {
        const isInDegrees = angleUnit === 'degrees';
        const argument = valueOf(part.argument);
        const inRadians = isInDegrees && TAKES_AN_ANGLE.has(part.name) ? nudged((argument * Math.PI) / 180) : argument;
        const result = nudged(PLAIN_FUNCTIONS[part.name](inRadians));
        return isInDegrees && GIVES_AN_ANGLE.has(part.name) ? nudged((result * 180) / Math.PI) : result;
      }
      case 'log': {
        const base = valueOf(part.base);
        if (!(base > 0) || base === 1) return NaN;
        const argument = valueOf(part.argument);
        if (argument === 0) return NaN;
        // To bases 10 and 2 with their own functions, so that log 0.1 is -1 and not the last figure short of it.
        return nudged(base === 10 ? Math.log10(argument) : base === 2 ? Math.log2(argument) : Math.log(argument) / Math.log(base));
      }
      case 'root': {
        const argument = valueOf(part.argument);
        return nudged(part.degree % 2 === 1 ? Math.sign(argument) * Math.abs(argument) ** (1 / part.degree) : argument ** (1 / part.degree));
      }
      case 'restrict': return isInside(valueOf(part.argument), part.domain) ? valueOf(part.operand) : NaN;
      case 'reference': return NaN;
      case 'binary': {
        const left = valueOf(part.left);
        const right = valueOf(part.right);
        switch (part.operator) {
          case 'add': return nudged(left + right);
          case 'subtract': return nudged(left - right);
          case 'multiply': return nudged(left * right);
          case 'divide': return nudged(over(left, right));
          case 'power': {
            const written = writtenExponent(part.right);
            if (left === 0 && right < 0) return NaN;
            // Spec 2.3: with a variable in the exponent, a negative base has no value.
            if (left < 0 && holdsVariable(part.right)) return NaN;
            if (left < 0 && written !== null && written.denominator % 2 === 1) {
              const size = Math.abs(left) ** (written.numerator / written.denominator);
              return nudged(written.numerator % 2 === 0 ? size : -size);
            }
            // NaN ** 0 is 1 in JavaScript, but no value here.
            return Number.isNaN(left) || Number.isNaN(right) ? NaN : nudged(left ** right);
          }
          default: {
            const unreachable: never = part.operator;
            return unreachable;
          }
        }
      }
      default: {
        const unreachable: never = part;
        return unreachable;
      }
    }
  };
  for (; run < RUNS; run += 1) {
    const value = valueOf(expr);
    if (run === 0) hasExactValue = Number.isFinite(value);
    if (Number.isFinite(value)) {
      lowest = Math.min(lowest, value);
      highest = Math.max(highest, value);
    } else {
      sometimesMissing = true;
    }
  }
  return { lowest, highest, sometimesMissing, overflows, hasExactValue };
}

// A domain's argument counts too, as it does for the app: x^0 restricted on x is a power with a variable in it.
const holdsVariable = (expr: Expr): boolean =>
  expr.kind === 'variable' || partsOf(expr).some(holdsVariable) || (expr.kind === 'restrict' && holdsVariable(expr.argument));

/** (1/3), -2/3: whole numbers written as a fraction, in lowest terms (spec 2.3). */
function writtenExponent(expr: Expr): { readonly numerator: number; readonly denominator: number } | null {
  if (expr.kind === 'negate') {
    const inner = writtenExponent(expr.operand);
    return inner === null ? null : { numerator: -inner.numerator, denominator: inner.denominator };
  }
  if (expr.kind !== 'binary' || expr.operator !== 'divide' || expr.left.kind !== 'number' || expr.right.kind !== 'number') return null;
  let [a, b] = [expr.left.value, expr.right.value];
  if (!Number.isInteger(a) || !Number.isInteger(b) || b === 0) return null;
  while (b !== 0) [a, b] = [b, a % b];
  return { numerator: expr.left.value / a, denominator: expr.right.value / a };
}

/** Whether two values are the same, to a relative tolerance (absolute near 0). NaN matches only NaN. */
export function isSameValue(first: number, second: number, tolerance: number): boolean {
  if (Number.isNaN(first) || Number.isNaN(second)) return Number.isNaN(first) && Number.isNaN(second);
  return Math.abs(first - second) <= tolerance * Math.max(1, Math.abs(first), Math.abs(second));
}

/** Whether rounding in this spread could put the value where it is: inside it, give or take its own width. */
export function couldBe(value: number, spread: Spread, tolerance: number): boolean {
  if (Number.isNaN(value)) return spread.sometimesMissing;
  const width = spread.highest - spread.lowest;
  const margin = width + tolerance * Math.max(1, Math.abs(value));
  return value >= spread.lowest - margin && value <= spread.highest + margin;
}
