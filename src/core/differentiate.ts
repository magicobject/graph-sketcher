import { compile } from './evaluate.ts';
import type { BinaryOperator, Expr, FunctionName, VariableName } from './types.ts';

/** A derivative with more parts than this is given up: the answer is an expression with no value (spec 2.4). */
const DERIVATIVE_PART_LIMIT = 2_000;

/** The same before tidying, which removes a lot. It only stops runaway work. */
const UNTIDIED_PART_LIMIT = 20_000;

/** How many times simplify goes over an expression while it is still changing (spec 2.4). */
const SIMPLIFY_PASS_LIMIT = 20;

/** A number that is not a number has no value anywhere. An honest gap, never a wrong gradient. */
const GIVEN_UP: Expr = { kind: 'number', value: NaN };

/** True if differentiate could not work the derivative out because it would be too long. */
export function isGivenUp(expr: Expr): boolean {
  return expr.kind === 'number' && Number.isNaN(expr.value);
}

// ---------- Looking at an expression ----------

/** The expressions directly inside this one. */
function partsOf(expr: Expr): readonly Expr[] {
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

/*
 * Expressions never change and share their inner parts, so each of these answers is remembered per expression.
 * Without that, walking a derivative of nested functions would take exponentially long.
 */
const partCounts = new WeakMap<Expr, number>();

/** How many parts the expression has when written out in full. */
export function countParts(expr: Expr): number {
  let count = partCounts.get(expr);
  if (count === undefined) {
    count = partsOf(expr).reduce((total, part) => total + countParts(part), 1);
    partCounts.set(expr, count);
  }
  return count;
}

const variableContents = new WeakMap<Expr, ReadonlySet<VariableName>>();

function variablesIn(expr: Expr): ReadonlySet<VariableName> {
  let names = variableContents.get(expr);
  if (names === undefined) {
    names = expr.kind === 'variable' ? new Set([expr.name]) : new Set(partsOf(expr).flatMap((part) => [...variablesIn(part)]));
    variableContents.set(expr, names);
  }
  return names;
}

/** True if any variable (x, y, t or theta) appears. A power with one in its exponent behaves differently (spec 2.3). */
export function containsVariable(expr: Expr): boolean {
  return variablesIn(expr).size > 0;
}

const parameterContents = new WeakMap<Expr, boolean>();

/** True if any slider letter appears. */
function containsParameter(expr: Expr): boolean {
  let found = parameterContents.get(expr);
  if (found === undefined) {
    found = expr.kind === 'parameter' || partsOf(expr).some(containsParameter);
    parameterContents.set(expr, found);
  }
  return found;
}

/** A top and a bottom number, with a positive bottom. Both whole means cancelled down. */
interface Fraction {
  readonly numerator: number;
  readonly denominator: number;
}

function greatestCommonDivisor(first: number, second: number): number {
  let larger = Math.abs(first);
  let smaller = Math.abs(second);
  while (smaller !== 0) [larger, smaller] = [smaller, larger % smaller];
  return larger;
}

/** Cancels down when both are whole. Numbers are never rounded here. */
function fraction(numerator: number, denominator: number): Fraction {
  if (Number.isSafeInteger(numerator) && Number.isSafeInteger(denominator) && denominator !== 0) {
    const divisor = greatestCommonDivisor(numerator, denominator) * Math.sign(denominator);
    return { numerator: numerator / divisor, denominator: denominator / divisor };
  }
  return denominator < 0 ? { numerator: -numerator, denominator: -denominator } : { numerator, denominator };
}

/** 15 significant figures: for the results of arithmetic only, so that 1.1 - 1 is 0.1. A typed number is never rounded. */
function roundedResult(value: number): number {
  return Number.isInteger(value) ? value : Number(value.toPrecision(15));
}

/** A product that is not rounded when one side is 1 or -1, because no arithmetic was done. */
function times(first: number, second: number): number {
  return Math.abs(first) === 1 || Math.abs(second) === 1 ? first * second : roundedResult(first * second);
}

/** A sum that is not rounded when one side is 0, because no arithmetic was done. */
function plus(first: number, second: number): number {
  return first === 0 || second === 0 ? first + second : roundedResult(first + second);
}

function wholeNumberLiteralOf(expr: Expr): number | null {
  if (expr.kind === 'number') return Number.isInteger(expr.value) ? expr.value : null;
  if (expr.kind !== 'negate') return null;
  const inner = wholeNumberLiteralOf(expr.operand);
  return inner === null ? null : -inner;
}

/** The exponents compile reads as fractions (1/3, -2/3, 4): the same test as in evaluate.ts. */
export function writtenFractionOf(expr: Expr): Fraction | null {
  if (expr.kind === 'negate') {
    const inner = writtenFractionOf(expr.operand);
    return inner === null ? null : { numerator: -inner.numerator, denominator: inner.denominator };
  }
  if (expr.kind === 'binary' && expr.operator === 'divide') {
    const numerator = wholeNumberLiteralOf(expr.left);
    const denominator = wholeNumberLiteralOf(expr.right);
    return numerator === null || denominator === null || denominator === 0 ? null : fraction(numerator, denominator);
  }
  const whole = wholeNumberLiteralOf(expr);
  return whole === null ? null : { numerator: whole, denominator: 1 };
}

/** Functions with a value for every number put into them (overflow far out apart). */
const VALUE_AT_EVERY_NUMBER: ReadonlySet<FunctionName> = new Set<FunctionName>(['sin', 'cos', 'sinh', 'cosh', 'tanh', 'sech', 'atan', 'acot', 'asinh', 'abs']);

const valuedEverywhere = new WeakMap<Expr, boolean>();

/** True when the expression has a value for every value of its variables (spec 2.4), so 0 times it may be dropped. */
function hasValueEverywhere(expr: Expr): boolean {
  let answer = valuedEverywhere.get(expr);
  if (answer === undefined) {
    answer = isBuiltToHaveValues(expr);
    valuedEverywhere.set(expr, answer);
  }
  return answer;
}

function isBuiltToHaveValues(expr: Expr): boolean {
  switch (expr.kind) {
    case 'number':
      return Number.isFinite(expr.value);
    case 'constant':
    case 'variable':
    case 'parameter':
      return true;
    case 'negate':
      return hasValueEverywhere(expr.operand);
    case 'call':
      return VALUE_AT_EVERY_NUMBER.has(expr.name) && hasValueEverywhere(expr.argument);
    case 'binary': {
      if (expr.operator === 'divide') return false;
      if (expr.operator !== 'power') return hasValueEverywhere(expr.left) && hasValueEverywhere(expr.right);
      if (expr.left.kind === 'constant' && expr.left.name === 'e') return hasValueEverywhere(expr.right);
      const exponent = wholeNumberLiteralOf(expr.right);
      return exponent !== null && exponent >= 0 && hasValueEverywhere(expr.left);
    }
    case 'root':
      return expr.degree % 2 === 1 && hasValueEverywhere(expr.argument);
    case 'log':
    case 'restrict':
    case 'reference':
      return false;
    default: {
      const unreachable: never = expr;
      return unreachable;
    }
  }
}

// ---------- Building expressions ----------

/** A number in a tree is never negative: -3 is the negation of 3. */
function numberOf(value: number): Expr {
  return value < 0 ? negate({ kind: 'number', value: -value }) : { kind: 'number', value: Math.abs(value) };
}

const ONE = numberOf(1);
const TWO = numberOf(2);
const ZERO = numberOf(0);

const negate = (operand: Expr): Expr => ({ kind: 'negate', operand });
const binary = (operator: BinaryOperator, left: Expr, right: Expr): Expr => ({ kind: 'binary', operator, left, right });
const add = (left: Expr, right: Expr): Expr => binary('add', left, right);
const subtract = (left: Expr, right: Expr): Expr => binary('subtract', left, right);
const multiply = (left: Expr, right: Expr): Expr => binary('multiply', left, right);
const divide = (left: Expr, right: Expr): Expr => binary('divide', left, right);
const power = (base: Expr, exponent: Expr): Expr => binary('power', base, exponent);
const squared = (base: Expr): Expr => power(base, TWO);
const call = (name: FunctionName, argument: Expr): Expr => ({ kind: 'call', name, argument });
const squareRoot = (argument: Expr): Expr => ({ kind: 'root', degree: 2, argument });
const naturalLog = (argument: Expr): Expr => call('ln', argument);

// ---------- Differentiating ----------

/** d/du of a named function, at u. */
function slopeOfFunction(name: FunctionName, u: Expr): Expr {
  const overRootOfOneMinusSquare = (): Expr => divide(ONE, squareRoot(subtract(ONE, squared(u))));
  const overModulusAndRootOfSquareMinusOne = (): Expr => divide(ONE, multiply(call('abs', u), squareRoot(subtract(squared(u), ONE))));
  switch (name) {
    case 'sin': return call('cos', u);
    case 'cos': return negate(call('sin', u));
    case 'tan': return squared(call('sec', u));
    case 'sec': return multiply(call('sec', u), call('tan', u));
    case 'cosec': return negate(multiply(call('cosec', u), call('cot', u)));
    case 'cot': return negate(squared(call('cosec', u)));
    case 'asin': return overRootOfOneMinusSquare();
    case 'acos': return negate(overRootOfOneMinusSquare());
    case 'atan': return divide(ONE, add(ONE, squared(u)));
    case 'acot': return negate(divide(ONE, add(ONE, squared(u))));
    case 'asec': return overModulusAndRootOfSquareMinusOne();
    case 'acosec': return negate(overModulusAndRootOfSquareMinusOne());
    case 'sinh': return call('cosh', u);
    case 'cosh': return call('sinh', u);
    case 'tanh': return squared(call('sech', u));
    case 'sech': return negate(multiply(call('sech', u), call('tanh', u)));
    case 'cosech': return negate(multiply(call('cosech', u), call('coth', u)));
    case 'coth': return negate(squared(call('cosech', u)));
    case 'asinh': return divide(ONE, squareRoot(add(squared(u), ONE)));
    case 'acosh': return divide(ONE, squareRoot(subtract(squared(u), ONE)));
    case 'atanh':
    case 'acoth': return divide(ONE, subtract(ONE, squared(u)));
    case 'asech': return negate(divide(ONE, multiply(u, squareRoot(subtract(ONE, squared(u))))));
    case 'acosech': return negate(divide(ONE, multiply(call('abs', u), squareRoot(add(ONE, squared(u))))));
    case 'ln': return divide(ONE, u);
    case 'abs': return divide(u, call('abs', u));
    default: {
      const unreachable: never = name;
      return unreachable;
    }
  }
}

/** A product as its number factors times the rest, or null if it has no number to take out or nothing else. */
function withoutNumberFactors(product: Expr): { readonly number: Expr; readonly rest: Expr } | null {
  const { isNegated, factors } = productFactorsOf(product);
  const numbers = factors.filter((factor) => factor.kind === 'number' && factor.value !== 0);
  const others = factors.filter((factor) => !numbers.includes(factor));
  if (numbers.length === 0 || others.length === 0) return null;
  const number = productOf(numbers);
  return { number: isNegated ? negate(number) : number, rest: productOf(others) };
}

/** True when the shape of the expression shows it is never negative, so its modulus is itself. */
function isNeverNegative(expr: Expr): boolean {
  switch (expr.kind) {
    case 'number':
      return expr.value >= 0;
    case 'constant':
      return true;
    case 'call':
      return expr.name === 'abs' || expr.name === 'cosh' || expr.name === 'sech';
    case 'root':
      return expr.degree % 2 === 0;
    case 'restrict':
      return isNeverNegative(expr.operand);
    case 'binary': {
      if (expr.operator === 'add' || expr.operator === 'multiply') return isNeverNegative(expr.left) && isNeverNegative(expr.right);
      // Where the bottom is 0 there is no value, so a bottom that is never negative is positive wherever it counts.
      if (expr.operator === 'divide') return isNeverNegative(expr.left) && (isPositiveNumber(expr.right) || isNeverNegative(expr.right));
      if (expr.operator !== 'power') return false;
      return (expr.left.kind === 'constant' && expr.left.name === 'e') || isEvenWholeNumber(expr.right);
    }
    default:
      return false;
  }
}

/** The value of an expression with no variable or slider in it. */
function valueOfConstant(expr: Expr): number {
  return compile(expr, 'x', {})(0);
}

/** True for an expression with no variable or slider in it whose value is above 0, such as 4 or pi - 1. */
function isPositiveNumber(expr: Expr): boolean {
  return !containsVariable(expr) && !containsParameter(expr) && valueOfConstant(expr) > 0;
}

/** A product taken apart into what is multiplied, and whether there is an odd number of minus signs. */
interface Product {
  readonly isNegated: boolean;
  readonly factors: readonly Expr[];
}

function productFactorsOf(expr: Expr): Product {
  if (expr.kind === 'negate') {
    const inner = productFactorsOf(expr.operand);
    return { isNegated: !inner.isNegated, factors: inner.factors };
  }
  if (expr.kind !== 'binary' || expr.operator !== 'multiply') return { isNegated: false, factors: [expr] };
  const left = productFactorsOf(expr.left);
  const right = productFactorsOf(expr.right);
  return { isNegated: left.isNegated !== right.isNegated, factors: [...left.factors, ...right.factors] };
}

function isWrittenTheSame(first: Expr, second: Expr): boolean {
  if (first === second) return true;
  const firstParts = partsOf(first);
  const secondParts = partsOf(second);
  return ownShapeOf(first) === ownShapeOf(second) && firstParts.every((part, index) => {
    const other = secondParts[index];
    return other !== undefined && isWrittenTheSame(part, other);
  });
}

/** The factors left after taking each of the others away once, or null if one of them is not there. */
function without(factors: readonly Expr[], others: readonly Expr[]): readonly Expr[] | null {
  const left = [...factors];
  for (const other of others) {
    const index = left.findIndex((factor) => isWrittenTheSame(factor, other));
    if (index < 0) return null;
    left.splice(index, 1);
  }
  return left;
}

/**
 * For k x u x |u|, where k has no variable: k, u and |u|. Null for any other product.
 * Its gradient is 2k|u|u', which exists where u = 0, unlike what the product rule gives (spec 2.4).
 */
function asTimesOwnModulus(product: Expr, depends: (part: Expr) => boolean): { readonly scale: Product; readonly modulus: Expr; readonly inside: Expr } | null {
  const { isNegated, factors } = productFactorsOf(product);
  const moduli = factors.filter((factor) => factor.kind === 'call' && factor.name === 'abs' && depends(factor));
  const [modulus, secondModulus] = moduli;
  if (modulus?.kind !== 'call' || secondModulus !== undefined) return null;
  const inside = productFactorsOf(modulus.argument);
  const rest = factors.filter((factor) => factor !== modulus);
  const scale = without(rest, inside.factors);
  if (scale === null || scale.some(depends)) return null;
  return { scale: { isNegated: isNegated !== inside.isNegated, factors: scale }, modulus, inside: modulus.argument };
}

function isEvenWholeNumber(expr: Expr): boolean {
  const whole = wholeNumberLiteralOf(expr);
  return whole !== null && whole % 2 === 0;
}

/** exponent - 1. A written fraction stays a written fraction, so that odd roots of negative numbers keep their values. */
function oneLessThan(exponent: Expr): Expr {
  const written = writtenFractionOf(exponent);
  if (written === null) return exponent.kind === 'number' ? numberOf(roundedResult(exponent.value - 1)) : subtract(exponent, ONE);
  const numerator = numberOf(written.numerator - written.denominator);
  return written.denominator === 1 ? numerator : divide(numerator, numberOf(written.denominator));
}

class DerivativeTooLong extends Error {}

/** The derivative before tidying. Terms that are zero because a part has no variable in it are never written. */
function rawDerivative(expr: Expr, variable: VariableName): Expr {
  const done = new Map<Expr, Expr>();
  const depends = (part: Expr): boolean => variablesIn(part).has(variable);

  const derivativeOf = (part: Expr): Expr => {
    let result = done.get(part);
    if (result === undefined) {
      result = depends(part) ? applyRule(part) : ZERO;
      if (countParts(result) > UNTIDIED_PART_LIMIT) throw new DerivativeTooLong();
      done.set(part, result);
    }
    return result;
  };

  /** outerSlope x u', the chain rule. */
  const chain = (outerSlope: Expr, inner: Expr): Expr => multiply(outerSlope, derivativeOf(inner));

  const powerRule = (base: Expr, exponent: Expr): Expr => {
    if (!containsVariable(exponent)) {
      // u^0 is 1 and u^1 is u, so neither needs a power of u that might have no value at u = 0.
      const whole = wholeNumberLiteralOf(exponent);
      if (whole === 0) return ZERO;
      if (whole === 1) return derivativeOf(base);
      // |u|^2 is u^2, which has a gradient where u = 0.
      const smoothBase = base.kind === 'call' && base.name === 'abs' && isEvenWholeNumber(exponent) ? base.argument : base;
      return chain(multiply(exponent, power(smoothBase, oneLessThan(exponent))), smoothBase);
    }
    if (!containsVariable(base)) return chain(multiply(power(base, exponent), naturalLog(base)), exponent);
    const logTerm = multiply(derivativeOf(exponent), naturalLog(base));
    const baseTerm = divide(multiply(exponent, derivativeOf(base)), base);
    return multiply(power(base, exponent), depends(exponent) ? add(logTerm, baseTerm) : baseTerm);
  };

  const binaryRule = (operator: BinaryOperator, left: Expr, right: Expr): Expr => {
    switch (operator) {
      case 'add':
      case 'subtract':
        return binary(operator, derivativeOf(left), derivativeOf(right));
      case 'multiply': {
        const own = asTimesOwnModulus(multiply(left, right), depends);
        if (own !== null) {
          const slope = chain(multiply(TWO, own.modulus), own.inside);
          const scaled = own.scale.factors.reduceRight((product, factor) => multiply(factor, product), slope);
          return own.scale.isNegated ? negate(scaled) : scaled;
        }
        if (!depends(left)) return multiply(left, derivativeOf(right));
        if (!depends(right)) return multiply(derivativeOf(left), right);
        return add(multiply(derivativeOf(left), right), multiply(left, derivativeOf(right)));
      }
      case 'divide': {
        // u/(kv) is (1/k)(u/v): the quotient rule would otherwise square the number too.
        const underneath = withoutNumberFactors(right);
        if (underneath !== null && depends(underneath.rest)) return divide(derivativeOf(divide(left, underneath.rest)), underneath.number);
        if (!depends(right)) return divide(derivativeOf(left), right);
        if (!depends(left)) return divide(negate(multiply(left, derivativeOf(right))), squared(right));
        return divide(subtract(multiply(derivativeOf(left), right), multiply(left, derivativeOf(right))), squared(right));
      }
      case 'power':
        return powerRule(left, right);
      default: {
        const unreachable: never = operator;
        return unreachable;
      }
    }
  };

  const applyRule = (part: Expr): Expr => {
    switch (part.kind) {
      case 'number':
      case 'constant':
      case 'parameter':
        return ZERO;
      case 'variable':
        return part.name === variable ? ONE : ZERO;
      case 'negate':
        return negate(derivativeOf(part.operand));
      case 'binary':
        return binaryRule(part.operator, part.left, part.right);
      case 'call':
        if (part.name === 'abs' && isNeverNegative(part.argument)) return derivativeOf(part.argument);
        return chain(slopeOfFunction(part.name, part.argument), part.argument);
      case 'log': {
        const { base, argument } = part;
        if (!depends(base)) return divide(derivativeOf(argument), multiply(argument, naturalLog(base)));
        // log_b u = ln u / ln b
        return derivativeOf(divide(naturalLog(argument), naturalLog(base)));
      }
      case 'root': {
        const rootPower = part.degree === 2 ? part : power(part, numberOf(part.degree - 1));
        return divide(derivativeOf(part.argument), multiply(numberOf(part.degree), rootPower));
      }
      case 'restrict':
        return { kind: 'restrict', operand: derivativeOf(part.operand), argument: part.argument, domain: part.domain };
      case 'reference':
        throw new Error('expandReferences must be applied before differentiate');
      default: {
        const unreachable: never = part;
        return unreachable;
      }
    }
  };

  return derivativeOf(expr);
}

/** The derivative, already simplified. Needs normaliseAngles and expandReferences to have been applied. */
export function differentiate(expr: Expr, variable: VariableName): Expr {
  if (isGivenUp(expr)) return GIVEN_UP;
  try {
    // Tidied first, so that |0x| is seen to be 0: its gradient is 0, not the gradient of a modulus at its corner.
    const derivative = simplify(rawDerivative(simplify(expr), variable));
    return countParts(derivative) > DERIVATIVE_PART_LIMIT ? GIVEN_UP : derivative;
  } catch (error) {
    if (error instanceof DerivativeTooLong) return GIVEN_UP;
    throw error;
  }
}

// ---------- Tidying ----------

/** A factor raised to a whole power, 1 or more. */
interface Factor {
  readonly base: Expr;
  readonly power: number;
}

/** A product or fraction taken apart: a number times some factors, over some factors. */
interface Term {
  readonly coefficient: Fraction;
  readonly over: readonly Factor[];
  readonly under: readonly Factor[];
}

/** x^3 as x with power 3, and (x^2)^2 as x with power 4. */
function factorOf(expr: Expr): Factor {
  if (expr.kind === 'binary' && expr.operator === 'power') {
    const exponent = wholeNumberLiteralOf(expr.right);
    if (exponent !== null && exponent >= 1) {
      const inner = factorOf(expr.left);
      return { base: inner.base, power: inner.power * exponent };
    }
  }
  return { base: expr, power: 1 };
}

function expressionOf({ base, power: exponent }: Factor): Expr {
  return exponent === 1 ? base : power(base, numberOf(exponent));
}

/** Functions with no value when what is inside them is 0. */
const NO_VALUE_AT_ZERO: ReadonlySet<FunctionName> = new Set<FunctionName>(['ln', 'cot', 'cosec', 'coth', 'cosech', 'asec', 'acosec', 'acoth', 'asech', 'acosech']);

/** One pass of tidying, from the inside out. */
function createTidier(): { readonly tidy: (expr: Expr) => Expr; readonly identityOf: (expr: Expr) => number } {
  const tidied = new Map<Expr, Expr>();
  const identities = new Map<Expr, number>();
  const identityByShape = new Map<string, number>();

  const answers = new Map<string, boolean>();

  const remembered = (question: string, expr: Expr, inner: Expr, work: () => boolean): boolean => {
    const key = `${question} ${identityOf(expr)} ${identityOf(inner)}`;
    let answer = answers.get(key);
    if (answer === undefined) {
      answer = work();
      answers.set(key, answer);
    }
    return answer;
  };

  /** True only when, wherever u is 0, expr is certainly 0 or has no value. */
  const isZeroWhereZero = (expr: Expr, u: Expr): boolean => remembered('zero', expr, u, () => {
    if (identityOf(expr) === identityOf(u)) return true;
    switch (expr.kind) {
      case 'negate':
        return isZeroWhereZero(expr.operand, u);
      case 'root':
        return isZeroWhereZero(expr.argument, u);
      case 'call':
        return expr.name === 'abs' && isZeroWhereZero(expr.argument, u);
      case 'binary':
        if (expr.operator === 'multiply') return isZeroWhereZero(expr.left, u) || isZeroWhereZero(expr.right, u);
        if (expr.operator === 'divide') return isZeroWhereZero(expr.left, u);
        return expr.operator === 'power' && (writtenFractionOf(expr.right)?.numerator ?? 0) > 0 && isZeroWhereZero(expr.left, u);
      default:
        return false;
    }
  });

  /** True only when, wherever u is 0, expr certainly has no value. */
  const hasNoValueWhereZero = (expr: Expr, u: Expr): boolean => remembered('none', expr, u, () => {
    // Every operation passes "no value" on, so one part with none is enough.
    if (partsOf(expr).some((part) => hasNoValueWhereZero(part, u))) return true;
    switch (expr.kind) {
      case 'call':
        return NO_VALUE_AT_ZERO.has(expr.name) && isZeroWhereZero(expr.argument, u);
      case 'log':
        return isZeroWhereZero(expr.argument, u) || isZeroWhereZero(expr.base, u);
      case 'binary':
        if (expr.operator === 'divide') return isZeroWhereZero(expr.right, u);
        return expr.operator === 'power' && (writtenFractionOf(expr.right)?.numerator ?? 0) < 0 && isZeroWhereZero(expr.left, u);
      default:
        return false;
    }
  });

  const termHasNoValueWhereZero = ({ over, under }: Term, u: Expr): boolean =>
    over.some((factor) => hasNoValueWhereZero(expressionOf(factor), u)) ||
    under.some((factor) => isZeroWhereZero(expressionOf(factor), u) || hasNoValueWhereZero(expressionOf(factor), u));

  /**
   * Cancels factors that are both on top and underneath. A factor may only leave the bottom altogether if something
   * else still has no value wherever it is 0: elsewhereHasNoValue says whether something outside this term does.
   */
  const cancel = (term: Term, elsewhereHasNoValue: (u: Expr) => boolean): Term => {
    let current = term;
    for (const { base } of term.under) {
      const identity = identityOf(base);
      const isBase = (factor: Factor): boolean => identityOf(factor.base) === identity;
      const top = current.over.find(isBase);
      const bottom = current.under.find(isBase);
      if (top === undefined || bottom === undefined) continue;
      const shared = Math.min(top.power, bottom.power);
      const lower = (factors: readonly Factor[]): readonly Factor[] =>
        factors.flatMap((factor) => (!isBase(factor) ? [factor] : factor.power === shared ? [] : [{ base: factor.base, power: factor.power - shared }]));
      const cancelled: Term = { coefficient: current.coefficient, over: lower(current.over), under: lower(current.under) };
      const isStillUnder = bottom.power > shared;
      // With no copy left anywhere, the places where the factor itself has no value would be lost too.
      const keepsOwnGaps = top.power > shared || hasValueEverywhere(base);
      if (isStillUnder || (keepsOwnGaps && (termHasNoValueWhereZero(cancelled, base) || elsewhereHasNoValue(base)))) current = cancelled;
    }
    return current;
  };

  const nothingElsewhere = (): boolean => false;

  /** True for 0 times something that has a value everywhere. */
  const isPlainZero = ({ coefficient, over, under }: Term): boolean =>
    coefficient.numerator === 0 && under.length === 0 && over.every((factor) => hasValueEverywhere(expressionOf(factor)));

  /** Two expressions have the same identity exactly when they are written the same. */
  const identityOf = (expr: Expr): number => {
    let identity = identities.get(expr);
    if (identity === undefined) {
      const shape = `${ownShapeOf(expr)}(${partsOf(expr).map(identityOf).join(',')})`;
      identity = identityByShape.get(shape) ?? identityByShape.size;
      identityByShape.set(shape, identity);
      identities.set(expr, identity);
    }
    return identity;
  };

  const tidy = (expr: Expr): Expr => {
    let result = tidied.get(expr);
    if (result === undefined) {
      result = tidyOnce(expr);
      tidied.set(expr, result);
      tidied.set(result, result);
    }
    return result;
  };

  const tidyOnce = (expr: Expr): Expr => {
    switch (expr.kind) {
      case 'number':
        return expr.value < 0 ? numberOf(expr.value) : expr;
      case 'constant':
      case 'variable':
      case 'parameter':
        return expr;
      case 'negate':
        return buildTerm(cancel(termOf(expr), nothingElsewhere));
      case 'binary':
        if (expr.operator === 'add' || expr.operator === 'subtract') return tidySum(expr);
        if (expr.operator === 'power') return tidyPower(expr.left, expr.right);
        return buildTerm(cancel(termOf(expr), nothingElsewhere));
      case 'call': {
        const argument = tidy(expr.argument);
        if (expr.name === 'ln' && argument.kind === 'constant' && argument.name === 'e') return ONE;
        return call(expr.name, argument);
      }
      case 'log':
        return { kind: 'log', base: tidy(expr.base), argument: tidy(expr.argument) };
      case 'root':
        return { kind: 'root', degree: expr.degree, argument: tidy(expr.argument) };
      case 'restrict':
        // The argument is left as it is, so that the ends of the domain do not move by a rounding error.
        return { kind: 'restrict', operand: tidy(expr.operand), argument: expr.argument, domain: expr.domain };
      case 'reference':
        return { kind: 'reference', name: expr.name, derivativeOrder: expr.derivativeOrder, argument: tidy(expr.argument) };
      default: {
        const unreachable: never = expr;
        return unreachable;
      }
    }
  };

  /** Tidying must not change which negative numbers have a power: see the power rule in spec 2.3. */
  const tidyExponent = (exponent: Expr): Expr => {
    const result = tidy(exponent);
    if (containsVariable(exponent)) return containsVariable(result) ? result : exponent;
    const before = writtenFractionOf(exponent);
    const after = writtenFractionOf(result);
    if (after === null) {
      if (before !== null) return exponent;
      // With no slider to wait for, 0.8/0.2 - 1 is 3 and must not become 0.6/0.2, which is not quite 3.
      return containsParameter(exponent) || Object.is(valueOfConstant(exponent), valueOfConstant(result)) ? result : exponent;
    }
    if (before !== null) return before.numerator === after.numerator && before.denominator === after.denominator ? result : exponent;
    // Rounding must not turn 0.1 x 3 x 10, which is not quite 3, into a whole power.
    const isSameWholeNumber = after.denominator === 1 && !containsParameter(exponent) && valueOfConstant(exponent) === after.numerator;
    return isSameWholeNumber ? result : exponent;
  };

  const tidyPower = (baseExpr: Expr, exponentExpr: Expr): Expr => {
    const base = tidy(baseExpr);
    const exponent = tidyExponent(exponentExpr);
    if (exponent.kind === 'number') {
      if (exponent.value === 1) return base;
      if (exponent.value === 0 && hasValueEverywhere(base)) return ONE;
      if (base.kind === 'number' && Number.isInteger(base.value) && Number.isInteger(exponent.value)) {
        const value = base.value ** exponent.value;
        if (Number.isSafeInteger(value)) return numberOf(value);
      }
    }
    const whole = wholeNumberLiteralOf(exponent);
    if (whole !== null && whole >= 1) {
      const inner = factorOf(base);
      return expressionOf({ base: inner.base, power: inner.power * whole });
    }
    return power(base, exponent);
  };

  /** Adds up the powers of factors that are written the same. */
  const gather = (factors: readonly Expr[]): readonly Factor[] => {
    const gathered = new Map<number, Factor>();
    for (const expr of factors) {
      const { base, power: exponent } = factorOf(expr);
      const identity = identityOf(base);
      gathered.set(identity, { base, power: exponent + (gathered.get(identity)?.power ?? 0) });
    }
    return [...gathered.values()];
  };

  /** Takes a product, fraction or negation apart. */
  const termOf = (expr: Expr): Term => {
    let numerator = 1;
    let denominator = 1;
    const over: Expr[] = [];
    const under: Expr[] = [];

    const collect = (part: Expr, isUnder: boolean): void => {
      if (part.kind === 'negate') {
        numerator = -numerator;
        collect(part.operand, isUnder);
        return;
      }
      if (part.kind === 'number' && Number.isFinite(part.value) && !(isUnder && part.value === 0)) {
        if (isUnder) denominator = times(denominator, part.value);
        else numerator = times(numerator, part.value);
        return;
      }
      if (part.kind === 'binary' && part.operator === 'multiply') {
        collect(part.left, isUnder);
        collect(part.right, isUnder);
        return;
      }
      // a/(b/c) has no value where c = 0, so a fraction underneath is only opened when c is a number.
      if (part.kind === 'binary' && part.operator === 'divide' && (!isUnder || (part.right.kind === 'number' && part.right.value !== 0))) {
        collect(part.left, isUnder);
        collect(part.right, !isUnder);
        return;
      }
      const result = tidy(part);
      if (result !== part) collect(result, isUnder);
      else (isUnder ? under : over).push(result);
    };

    collect(expr, false);
    return { coefficient: fraction(numerator, denominator), over: gather(over), under: gather(under) };
  };

  /** Writes a term with the minus sign at the front, then numbers, constants, sliders, letters and functions. */
  const buildTerm = (term: Term): Expr => {
    if (isPlainZero(term)) return ZERO;
    const { coefficient, over, under } = term;
    const size = Math.abs(coefficient.numerator);
    const inOrder = (factors: readonly Factor[]): readonly Expr[] => factors.map(expressionOf).sort((first, second) => placeInProduct(first) - placeInProduct(second));
    const top = [...(size !== 1 || over.length === 0 ? [numberOf(size)] : []), ...inOrder(over)];
    const bottom = [...(coefficient.denominator !== 1 ? [numberOf(coefficient.denominator)] : []), ...inOrder(under)];
    const unsigned = bottom.length === 0 ? productOf(top) : divide(productOf(top), productOf(bottom));
    return coefficient.numerator < 0 ? negate(unsigned) : unsigned;
  };

  /** Adds up like terms. */
  const tidySum = (expr: Expr): Expr => {
    const likeTerms = new Map<string, Term>();

    const collectTerm = (term: Term): void => {
      const written = (factors: readonly Factor[]): string => factors.map((factor) => `${identityOf(factor.base)}^${factor.power}`).sort().join(',');
      const likeness = `${written(term.over)}/${written(term.under)}`;
      const earlier = likeTerms.get(likeness);
      if (earlier === undefined) {
        likeTerms.set(likeness, term);
        return;
      }
      const first = earlier.coefficient;
      const second = term.coefficient;
      const sum = fraction(
        plus(times(first.numerator, second.denominator), times(second.numerator, first.denominator)),
        times(first.denominator, second.denominator),
      );
      likeTerms.set(likeness, { ...earlier, coefficient: sum });
    };

    const collect = (part: Expr, sign: 1 | -1): void => {
      if (part.kind === 'binary' && (part.operator === 'add' || part.operator === 'subtract')) {
        collect(part.left, sign);
        collect(part.right, part.operator === 'add' ? sign : sign === 1 ? -1 : 1);
        return;
      }
      if (part.kind === 'negate') {
        collect(part.operand, sign === 1 ? -1 : 1);
        return;
      }
      const result = tidy(part);
      if (result !== part) {
        collect(result, sign);
        return;
      }
      const term = termOf(result);
      collectTerm({ ...term, coefficient: fraction(sign * term.coefficient.numerator, term.coefficient.denominator) });
    };

    collect(expr, 1);

    // One term at a time, each judged against what the others are by then, so two cannot lean on each other.
    const terms: (Term | null)[] = [...likeTerms.values()];
    const elsewhereThan = (index: number) => (u: Expr): boolean =>
      terms.some((other, otherIndex) => other !== null && otherIndex !== index && termHasNoValueWhereZero(other, u));
    terms.forEach((term, index) => {
      if (term !== null) terms[index] = cancel(term, elsewhereThan(index));
    });
    terms.forEach((term, index) => {
      if (term === null || term.coefficient.numerator !== 0) return;
      const isDroppable =
        term.over.every((factor) => hasValueEverywhere(expressionOf(factor))) &&
        term.under.every((factor) => hasValueEverywhere(factor.base) && elsewhereThan(index)(factor.base));
      if (isDroppable) terms[index] = null;
    });

    let total: Expr | null = null;
    for (const term of terms) {
      if (term === null) continue;
      const { numerator, denominator } = term.coefficient;
      if (total === null) total = buildTerm(term);
      else if (numerator < 0) total = subtract(total, buildTerm({ ...term, coefficient: { numerator: -numerator, denominator } }));
      else total = add(total, buildTerm(term));
    }
    return total ?? ZERO;
  };

  return { tidy, identityOf };
}

/** Everything about an expression except what is inside it. */
function ownShapeOf(expr: Expr): string {
  switch (expr.kind) {
    case 'number': return `number ${expr.value}`;
    case 'constant':
    case 'variable':
    case 'parameter':
    case 'call': return `${expr.kind} ${expr.name}`;
    case 'binary': return expr.operator;
    case 'root': return `root ${expr.degree}`;
    case 'restrict': return `restrict ${expr.domain.from} ${expr.domain.to} ${expr.domain.includesFrom} ${expr.domain.includesTo}`;
    case 'reference': return `reference ${expr.name} ${expr.derivativeOrder}`;
    case 'negate':
    case 'log': return expr.kind;
    default: {
      const unreachable: never = expr;
      return unreachable;
    }
  }
}

/** Where a factor is written in a product: pi and e, then sliders, then letters and their powers, then the rest. */
function placeInProduct(factor: Expr): number {
  const base = factor.kind === 'binary' && factor.operator === 'power' ? factor.left : factor;
  if (factor.kind === 'constant') return 0;
  if (base.kind === 'parameter') return 1;
  return base.kind === 'variable' ? 2 : 3;
}

function productOf(factors: readonly Expr[]): Expr {
  return factors.reduce((product, factor) => multiply(product, factor));
}

/** Tidies an expression without changing its value anywhere it is defined (spec 2.4). */
export function simplify(expr: Expr): Expr {
  let current = expr;
  for (let pass = 0; pass < SIMPLIFY_PASS_LIMIT; pass += 1) {
    const { tidy, identityOf } = createTidier();
    const next = tidy(current);
    const isSettled = identityOf(next) === identityOf(current);
    current = next;
    if (isSettled) break;
  }
  return current;
}
