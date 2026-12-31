// What the property tests share: saying which input failed, keeping count, and judging rounding.
import assert from 'node:assert/strict';
import { expandReferences } from '../../src/core/references.ts';
import { toPlainText } from '../../src/core/format.ts';
import type { Expr, FunctionName, Interval, ParameterValues, VariableName } from '../../src/core/types.ts';
import type { Case } from './generator.ts';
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

const PLAIN_FUNCTIONS: Readonly<Record<FunctionName, (value: number) => number>> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  sec: (v) => 1 / Math.cos(v), cosec: (v) => 1 / Math.sin(v), cot: (v) => Math.cos(v) / Math.sin(v),
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  asec: (v) => Math.acos(1 / v), acosec: (v) => Math.asin(1 / v), acot: (v) => Math.PI / 2 - Math.atan(v),
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sech: (v) => 1 / Math.cosh(v), cosech: (v) => 1 / Math.sinh(v), coth: (v) => 1 / Math.tanh(v),
  asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
  asech: (v) => Math.acosh(1 / v), acosech: (v) => Math.asinh(1 / v), acoth: (v) => Math.atanh(1 / v),
  ln: Math.log, abs: Math.abs,
};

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
}

/**
 * The values the expression takes when every step is nudged by a little rounding, worked out by the test's own evaluator.
 * A wide spread means that the value at this point is not known to better than that, whoever works it out.
 */
export function spreadAt(expr: Expr, variable: VariableName, input: number, parameters: ParameterValues): Spread {
  const random = randomFor(`jitter ${input}`, 0);
  let lowest = Infinity;
  let highest = -Infinity;
  let sometimesMissing = false;
  let overflows = false;
  const nudged = (value: number): number => {
    if (value === Infinity || value === -Infinity) overflows = true;
    return value * (1 + (random.next() * 2 - 1) * JITTER);
  };
  const valueOf = (part: Expr): number => {
    switch (part.kind) {
      case 'number': return part.value;
      case 'constant': return nudged(part.name === 'pi' ? Math.PI : Math.E);
      case 'variable': return part.name === variable ? input : NaN;
      case 'parameter': return parameters[part.name] ?? 1;
      case 'negate': return -valueOf(part.operand);
      case 'call': return nudged(PLAIN_FUNCTIONS[part.name](valueOf(part.argument)));
      case 'log': {
        const base = valueOf(part.base);
        return base > 0 && base !== 1 ? nudged(Math.log(valueOf(part.argument)) / Math.log(base)) : NaN;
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
          case 'divide': return nudged(left / right);
          case 'power': {
            const written = writtenExponent(part.right);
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
  for (let run = 0; run < RUNS; run += 1) {
    const value = valueOf(expr);
    if (Number.isFinite(value)) {
      lowest = Math.min(lowest, value);
      highest = Math.max(highest, value);
    } else {
      sometimesMissing = true;
    }
  }
  return { lowest, highest, sometimesMissing, overflows };
}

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
