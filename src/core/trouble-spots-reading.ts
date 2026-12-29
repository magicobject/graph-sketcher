// A value together with how far rounding may have moved it, so that a wrong feature is never read from rounding errors.
import { containsVariable } from './differentiate.ts';
import { compileInXAndY } from './evaluate.ts';
import type { Expr, FunctionName, Interval, VariableName } from './types.ts';

/**
 * Why there is no value. 'none': the curve is not defined there. 'overflow': too large for a computer number.
 * 'uncertain': rounding decides whether there is a value, as for 1/(cos x) at pi/2.
 */
export type Gap = 'none' | 'overflow' | 'uncertain';

export interface Reading {
  /** NaN when there is a gap. */
  readonly value: number;
  /** The value may be wrong by this much. */
  readonly error: number;
  readonly gap: Gap | null;
}

/** Reads an expression at an input that may itself be out by inputError. */
export type Reader = (input: number, inputError: number) => Reading;

/** A typed number is out by half a unit in its last place. Tidying a derivative rounds numbers to 15 figures (spec 2.4). */
const TIDIED_NUMBER_ERROR = 5e-15;
const LARGEST_EXPONENT = 709;

const NO_VALUE: Reading = { value: NaN, error: Infinity, gap: 'none' };
const TOO_LARGE: Reading = { value: NaN, error: Infinity, gap: 'overflow' };
const UNCERTAIN: Reading = { value: NaN, error: Infinity, gap: 'uncertain' };

const FIRST: Expr = { kind: 'variable', name: 'x' };
const SECOND: Expr = { kind: 'variable', name: 'y' };

/** Functions that have a value at the very end of their domain, so an input just outside it by rounding counts as the end. */
const VALUE_AT_END_OF_DOMAIN: ReadonlySet<FunctionName> = new Set<FunctionName>(['asin', 'acos', 'acosh', 'asec', 'acosec', 'asech']);

/** One of two gaps: no value at all is certain, whatever the other part does. */
function gapOf(first: Reading, second: Reading): Reading | null {
  if (first.gap === null && second.gap === null) return null;
  if (first.gap === 'none' || second.gap === 'none') return NO_VALUE;
  return first.gap === 'uncertain' || second.gap === 'uncertain' ? UNCERTAIN : TOO_LARGE;
}

/** A finite answer. One that should not be 0 but has become too small for a computer number is out by the smallest one. */
function readingOf(value: number, error: number, isTrueZero: boolean): Reading {
  const rounding = value === 0 && !isTrueZero ? Number.MIN_VALUE : Math.abs(value) * Number.EPSILON;
  return { value, error: error + rounding, gap: null };
}

/** The inputs to try so as to see how much an error matters: never closer than the next computer number. */
function widened({ value, error }: Reading): number {
  return error === 0 ? 0 : Math.max(error, Math.abs(value) * Number.EPSILON);
}

/** One step of the calculation with one uncertain input. isClosed: it has a value at the very end of its domain. */
function throughStep(step: (input: number) => number, input: Reading, isClosed: boolean, isTrueZero: boolean): Reading {
  if (input.gap !== null) return input;
  const result = step(input.value);
  const spread = widened(input);
  if (spread === 0) return Number.isNaN(result) ? NO_VALUE : readingOf(result, 0, isTrueZero);
  const below = step(input.value - spread);
  const above = step(input.value + spread);
  if (Number.isNaN(result)) {
    const nearest = Number.isNaN(below) ? above : below;
    if (Number.isNaN(nearest)) return NO_VALUE;
    return isClosed ? readingOf(nearest, Math.abs(nearest), true) : UNCERTAIN;
  }
  const isAtEnd = Number.isNaN(below) || Number.isNaN(above);
  if (isAtEnd && !isClosed) return UNCERTAIN;
  const changes = [below, above].filter((value) => !Number.isNaN(value)).map((value) => Math.abs(value - result));
  return readingOf(result, Math.max(0, ...changes), isTrueZero);
}

function isPastLargest(name: FunctionName, value: number): boolean {
  return (name === 'sinh' || name === 'cosh') && Math.abs(value) > LARGEST_EXPONENT;
}

/** The steps that give exactly 0 only for a reason other than being too small. */
const canBeTooSmall = (name: FunctionName): boolean => name === 'sech' || name === 'cosech';

function sumReader(operator: 'add' | 'subtract', left: Reader, right: Reader): Reader {
  const sign = operator === 'add' ? 1 : -1;
  return (input, inputError) => {
    const first = left(input, inputError);
    const second = right(input, inputError);
    const gap = gapOf(first, second);
    if (gap !== null) return gap;
    const value = first.value + sign * second.value;
    return Number.isFinite(value) ? readingOf(value, first.error + second.error, true) : TOO_LARGE;
  };
}

function productReader(left: Reader, right: Reader): Reader {
  return (input, inputError) => {
    const first = left(input, inputError);
    const second = right(input, inputError);
    const gap = gapOf(first, second);
    if (gap !== null) return gap;
    const value = first.value * second.value;
    if (!Number.isFinite(value)) return TOO_LARGE;
    const error = first.error * Math.abs(second.value) + second.error * Math.abs(first.value) + first.error * second.error;
    return readingOf(value, error, first.value === 0 || second.value === 0);
  };
}

function quotientReader(top: Reader, bottom: Reader): Reader {
  return (input, inputError) => {
    const over = top(input, inputError);
    const under = bottom(input, inputError);
    const gap = gapOf(over, under);
    if (gap !== null) return gap;
    if (under.value === 0 && under.error === 0) return NO_VALUE;
    if (Math.abs(under.value) <= under.error) return UNCERTAIN;
    const value = over.value / under.value;
    if (!Number.isFinite(value)) return TOO_LARGE;
    const error = (over.error + Math.abs(value) * under.error) / (Math.abs(under.value) - under.error);
    return readingOf(value, error, over.value === 0);
  };
}

/** A power whose exponent has no variable in it, by the rules of evaluate.ts. */
function fixedPowerReader(baseReader: Reader, exponentExpr: Expr): Reader {
  const raise = compileInXAndY({ kind: 'binary', operator: 'power', left: FIRST, right: exponentExpr }, {});
  const exponent = compileInXAndY(exponentExpr, {})(0, 0);
  const exponentError = Number.isInteger(exponent) ? 0 : Math.abs(exponent) * Number.EPSILON;
  return (input, inputError) => {
    const base = baseReader(input, inputError);
    if (base.gap !== null) return base;
    const size = Math.abs(base.value);
    if (exponent < 0 && size <= base.error) return size === 0 && base.error === 0 ? NO_VALUE : UNCERTAIN;
    const hasRealValue = base.value > 0 || !Number.isNaN(raise(-1, 0));
    if (size > 0 && hasRealValue && exponent * Math.log(size) > LARGEST_EXPONENT) return TOO_LARGE;
    const reading = throughStep((value) => raise(value, 0), base, exponent > 0, base.value === 0);
    if (reading.gap !== null || size === 0) return reading;
    return { ...reading, error: reading.error + Math.abs(reading.value * Math.log(size)) * exponentError };
  };
}

function variablePowerReader(baseReader: Reader, exponentReader: Reader): Reader {
  const raise = compileInXAndY({ kind: 'binary', operator: 'power', left: FIRST, right: SECOND }, {});
  return (input, inputError) => {
    const base = baseReader(input, inputError);
    const exponent = exponentReader(input, inputError);
    const gap = gapOf(base, exponent);
    if (gap !== null) return gap;
    if (base.value > 0 && exponent.value * Math.log(base.value) > LARGEST_EXPONENT) return TOO_LARGE;
    const isTrueZero = base.value === 0;
    const fromBase = throughStep((value) => raise(value, exponent.value), base, false, isTrueZero);
    if (fromBase.gap !== null) return fromBase;
    const fromExponent = throughStep((value) => raise(base.value, value), exponent, false, isTrueZero);
    return fromExponent.gap !== null ? fromExponent : { ...fromBase, error: fromBase.error + fromExponent.error };
  };
}

/** The end of a domain is as typed, so an input that is only out by rounding counts as exactly there. */
function restrictReader(operand: Reader, argument: Reader, domain: Interval): Reader {
  const isInside = ({ value, error }: Reading): boolean => {
    if (Math.abs(value - domain.from) <= error) return domain.includesFrom;
    if (Math.abs(value - domain.to) <= error) return domain.includesTo;
    return value > domain.from && value < domain.to;
  };
  return (input, inputError) => {
    const position = argument(input, inputError);
    if (position.gap !== null) return position;
    return isInside(position) ? operand(input, inputError) : NO_VALUE;
  };
}

/** Keeps the last answer, for when the same thing is asked again straight away. */
function rememberingLast(reader: Reader): Reader {
  let last: Reading = NO_VALUE;
  let lastInput = NaN;
  let lastInputError = NaN;
  return (input, inputError) => {
    if (input !== lastInput || inputError !== lastInputError) {
      last = reader(input, inputError);
      lastInput = input;
      lastInputError = inputError;
    }
    return last;
  };
}

/**
 * Builds the reader of an expression with no sliders or references left in it. Each step is worked out by evaluate.ts,
 * so the two always agree. isTidied: the numbers in it may have been rounded, as in a derivative.
 */
export function readerOf(expr: Expr, variable: VariableName, isTidied: boolean): Reader {
  // A derivative repeats the same inner expressions many times. Each is built once, and worked out once for each input.
  const built = new Map<string, Reader>();
  const readers = new Map<Expr, Reader>();
  const numbers = new Map<Reader, number>();
  const build = (part: Expr): Reader => {
    const known = readers.get(part);
    if (known !== undefined) return known;
    // Written with a number in place of each inner expression, so that the text stays short.
    const inner = innerParts(part);
    inner.forEach(build);
    const written = JSON.stringify(part, (_field, value: unknown) => {
      const matching = inner.find((expr) => expr === value);
      return matching === undefined ? value : numbers.get(build(matching));
    });
    const reader = built.get(written) ?? rememberingLast(buildOnce(part));
    if (!numbers.has(reader)) numbers.set(reader, numbers.size);
    built.set(written, reader);
    readers.set(part, reader);
    return reader;
  };
  const buildOnce = (part: Expr): Reader => {
    switch (part.kind) {
      case 'number': {
        if (!Number.isFinite(part.value)) return () => NO_VALUE;
        const relativeError = Number.isInteger(part.value) ? 0 : isTidied ? TIDIED_NUMBER_ERROR : Number.EPSILON;
        const reading: Reading = { value: part.value, error: Math.abs(part.value) * relativeError, gap: null };
        return () => reading;
      }
      case 'constant': {
        const value = part.name === 'pi' ? Math.PI : Math.E;
        const reading: Reading = { value, error: value * Number.EPSILON, gap: null };
        return () => reading;
      }
      case 'variable': {
        if (part.name !== variable) return () => NO_VALUE;
        return (input, inputError) => (Number.isFinite(input) ? { value: input, error: inputError, gap: null } : NO_VALUE);
      }
      case 'parameter':
      case 'reference':
        // Both are taken out before a curve is looked at (spec 2.1, 2.4).
        return () => NO_VALUE;
      case 'negate': {
        const operand = build(part.operand);
        return (input, inputError) => {
          const reading = operand(input, inputError);
          return { ...reading, value: -reading.value };
        };
      }
      case 'binary': {
        const left = build(part.left);
        const right = build(part.right);
        switch (part.operator) {
          case 'add':
          case 'subtract': return sumReader(part.operator, left, right);
          case 'multiply': return productReader(left, right);
          case 'divide': return quotientReader(left, right);
          case 'power': return containsVariable(part.right) ? variablePowerReader(left, right) : fixedPowerReader(left, part.right);
          default: {
            const unreachable: never = part.operator;
            return unreachable;
          }
        }
      }
      case 'call': {
        const { name } = part;
        const argument = build(part.argument);
        const apply = compileInXAndY({ kind: 'call', name, argument: FIRST }, {});
        const step = (value: number): number => apply(value, 0);
        const isClosed = VALUE_AT_END_OF_DOMAIN.has(name);
        const isTrueZero = !canBeTooSmall(name);
        return (input, inputError) => {
          const inside = argument(input, inputError);
          return inside.gap === null && isPastLargest(name, inside.value) ? TOO_LARGE : throughStep(step, inside, isClosed, isTrueZero);
        };
      }
      case 'log': {
        if (!containsVariable(part.base)) {
          const apply = compileInXAndY({ kind: 'log', base: part.base, argument: FIRST }, {});
          const argument = build(part.argument);
          return (input, inputError) => throughStep((value) => apply(value, 0), argument(input, inputError), false, true);
        }
        const top = build({ kind: 'call', name: 'ln', argument: part.argument });
        const bottom = build({ kind: 'call', name: 'ln', argument: part.base });
        return quotientReader(top, bottom);
      }
      case 'root': {
        const argument = build(part.argument);
        const take = compileInXAndY({ kind: 'root', degree: part.degree, argument: FIRST }, {});
        return (input, inputError) => throughStep((value) => take(value, 0), argument(input, inputError), true, true);
      }
      case 'restrict':
        return restrictReader(build(part.operand), build(part.argument), part.domain);
      default: {
        const unreachable: never = part;
        return unreachable;
      }
    }
  };
  return build(expr);
}

/** The expressions directly inside this one. */
export function innerParts(expr: Expr): readonly Expr[] {
  switch (expr.kind) {
    case 'number':
    case 'constant':
    case 'variable':
    case 'parameter':
      return [];
    case 'negate':
      return [expr.operand];
    case 'binary':
      return [expr.left, expr.right];
    case 'call':
    case 'root':
    case 'reference':
      return [expr.argument];
    case 'log':
      return [expr.base, expr.argument];
    case 'restrict':
      return [expr.operand, expr.argument];
    default: {
      const unreachable: never = expr;
      return unreachable;
    }
  }
}
