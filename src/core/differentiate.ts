import type { BinaryOperator, Expr, FunctionName, VariableName } from './types.ts';

/**
 * A derivative with more parts than this is not worked out: it would take too long to evaluate at thousands of points.
 * Only nesting on a scale no student types gets here. The answer then is the "given up" expression, which has no value.
 */
const DERIVATIVE_PART_LIMIT = 20_000;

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

/** A fraction of two whole numbers, cancelled down, with a positive denominator. */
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

/** Cancels down when both are whole. A decimal is left over its denominator, tidied of rounding in the last place. */
function fraction(numerator: number, denominator: number): Fraction {
  if (Number.isSafeInteger(numerator) && Number.isSafeInteger(denominator) && denominator !== 0) {
    const divisor = greatestCommonDivisor(numerator, denominator) * Math.sign(denominator);
    return { numerator: numerator / divisor, denominator: denominator / divisor };
  }
  const tidy = (value: number): number => Number(value.toPrecision(15));
  return denominator < 0 ? { numerator: -tidy(numerator), denominator: -tidy(denominator) } : { numerator: tidy(numerator), denominator: tidy(denominator) };
}

function wholeNumberLiteralOf(expr: Expr): number | null {
  if (expr.kind === 'number') return Number.isInteger(expr.value) ? expr.value : null;
  if (expr.kind !== 'negate') return null;
  const inner = wholeNumberLiteralOf(expr.operand);
  return inner === null ? null : -inner;
}

/** The exponents compile reads as fractions (1/3, -2/3, 4): the same test as in evaluate.ts. */
function writtenFractionOf(expr: Expr): Fraction | null {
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

/** True when the expression has a value for every value of its variables (spec 2.4), so 0 times it may be dropped. */
function hasValueEverywhere(expr: Expr): boolean {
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
      return (expr.name === 'sin' || expr.name === 'cos') && hasValueEverywhere(expr.argument);
    case 'binary': {
      if (expr.operator === 'divide') return false;
      if (expr.operator !== 'power') return hasValueEverywhere(expr.left) && hasValueEverywhere(expr.right);
      if (expr.left.kind === 'constant' && expr.left.name === 'e') return hasValueEverywhere(expr.right);
      const exponent = wholeNumberLiteralOf(expr.right);
      return exponent !== null && exponent >= 0 && hasValueEverywhere(expr.left);
    }
    case 'log':
    case 'root':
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
    case 'binary': {
      if (expr.operator === 'add' || expr.operator === 'multiply') return isNeverNegative(expr.left) && isNeverNegative(expr.right);
      if (expr.operator !== 'power') return false;
      return (expr.left.kind === 'constant' && expr.left.name === 'e') || isEvenWholeNumber(expr.right);
    }
    default:
      return false;
  }
}

function isEvenWholeNumber(expr: Expr): boolean {
  const whole = wholeNumberLiteralOf(expr);
  return whole !== null && whole % 2 === 0;
}

/** exponent - 1. A written fraction stays a written fraction, so that odd roots of negative numbers keep their values. */
function oneLessThan(exponent: Expr): Expr {
  const written = writtenFractionOf(exponent);
  if (written === null) return exponent.kind === 'number' ? numberOf(exponent.value - 1) : subtract(exponent, ONE);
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
      if (countParts(result) > DERIVATIVE_PART_LIMIT) throw new DerivativeTooLong();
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
      case 'multiply':
        if (!depends(left)) return multiply(left, derivativeOf(right));
        if (!depends(right)) return multiply(derivativeOf(left), right);
        return add(multiply(derivativeOf(left), right), multiply(left, derivativeOf(right)));
      case 'divide':
        if (!depends(right)) return divide(derivativeOf(left), right);
        if (!depends(left)) return divide(negate(multiply(left, derivativeOf(right))), squared(right));
        return divide(subtract(multiply(derivativeOf(left), right), multiply(left, derivativeOf(right))), squared(right));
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
    const derivative = simplify(rawDerivative(expr, variable));
    return countParts(derivative) > DERIVATIVE_PART_LIMIT ? GIVEN_UP : derivative;
  } catch (error) {
    if (error instanceof DerivativeTooLong) return GIVEN_UP;
    throw error;
  }
}

// ---------- Tidying ----------

/** A product or fraction taken apart: a number times some factors, over some factors. */
interface Term {
  readonly coefficient: Fraction;
  readonly over: readonly Expr[];
  readonly under: readonly Expr[];
}

/** One pass of tidying, from the inside out. */
function createTidier(): { readonly tidy: (expr: Expr) => Expr; readonly identityOf: (expr: Expr) => number } {
  const tidied = new Map<Expr, Expr>();
  const identities = new Map<Expr, number>();
  const identityByShape = new Map<string, number>();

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
        return buildTerm(termOf(expr));
      case 'binary':
        if (expr.operator === 'add' || expr.operator === 'subtract') return tidySum(expr);
        if (expr.operator === 'power') return tidyPower(expr.left, expr.right);
        return buildTerm(termOf(expr));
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
    if (containsVariable(exponent) !== containsVariable(result)) return exponent;
    const before = writtenFractionOf(exponent);
    const after = writtenFractionOf(result);
    if (after === null) return before === null ? result : exponent;
    if (before === null) return after.denominator === 1 ? result : exponent;
    return before.numerator === after.numerator && before.denominator === after.denominator ? result : exponent;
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
    return power(base, exponent);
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
        if (isUnder) denominator *= part.value;
        else numerator *= part.value;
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
    return { coefficient: fraction(numerator, denominator), over, under };
  };

  /** Writes a term with the minus sign at the front, then numbers, constants, sliders, letters and functions. */
  const buildTerm = ({ coefficient, over, under }: Term): Expr => {
    if (coefficient.numerator === 0 && under.length === 0 && over.every(hasValueEverywhere)) return ZERO;
    const size = Math.abs(coefficient.numerator);
    const inOrder = (factors: readonly Expr[]): readonly Expr[] => [...factors].sort((first, second) => placeInProduct(first) - placeInProduct(second));
    const top = [...(size !== 1 || over.length === 0 ? [numberOf(size)] : []), ...inOrder(over)];
    const bottom = [...(coefficient.denominator !== 1 ? [numberOf(coefficient.denominator)] : []), ...inOrder(under)];
    const unsigned = bottom.length === 0 ? productOf(top) : divide(productOf(top), productOf(bottom));
    return coefficient.numerator < 0 ? negate(unsigned) : unsigned;
  };

  /** Adds up like terms. */
  const tidySum = (expr: Expr): Expr => {
    const terms = new Map<string, Term>();

    const collectTerm = (term: Term): void => {
      const identities = (factors: readonly Expr[]): string => factors.map(identityOf).sort().join(',');
      const likeness = `${identities(term.over)}/${identities(term.under)}`;
      const earlier = terms.get(likeness);
      if (earlier === undefined) {
        terms.set(likeness, term);
        return;
      }
      const first = earlier.coefficient;
      const second = term.coefficient;
      const sum = fraction(first.numerator * second.denominator + second.numerator * first.denominator, first.denominator * second.denominator);
      terms.set(likeness, { ...earlier, coefficient: sum });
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
    let total: Expr | null = null;
    for (const term of terms.values()) {
      const { numerator, denominator } = term.coefficient;
      if (numerator === 0 && term.under.length === 0 && term.over.every(hasValueEverywhere)) continue;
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
