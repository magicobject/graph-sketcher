// How an expression is set out: which parts are bracketed, where a times sign is needed, and where a minus sign goes.
// Plain text, speech and MathML are all drawn from this one layout, so they can never disagree (spec 2.7 and 1).
import type { CurveName, Expr, FunctionName } from './types.ts';

export type LayoutFunctionName = Exclude<FunctionName, 'abs'>;

export type Layout =
  | { readonly kind: 'number'; readonly digits: string }
  /** A variable, slider or constant. */
  | { readonly kind: 'letter'; readonly symbol: string; readonly spoken: string }
  | { readonly kind: 'sum'; readonly first: Layout; readonly rest: readonly SumTerm[] }
  | { readonly kind: 'negation'; readonly operand: Layout }
  | { readonly kind: 'product'; readonly first: Layout; readonly rest: readonly ProductFactor[] }
  | { readonly kind: 'fraction'; readonly top: Layout; readonly bottom: Layout }
  | { readonly kind: 'power'; readonly base: Layout; readonly exponent: Layout }
  /** exponent is for sin^2(x). argument has no brackets of its own: each writer adds what it needs. */
  | { readonly kind: 'function'; readonly name: LayoutFunctionName; readonly exponent: string | null; readonly argument: Layout }
  /** base is null for base 10. */
  | { readonly kind: 'log'; readonly base: Layout | null; readonly argument: Layout }
  | { readonly kind: 'curve'; readonly name: CurveName; readonly derivativeOrder: 0 | 1 | 2; readonly argument: Layout }
  | { readonly kind: 'root'; readonly degree: 2 | 3; readonly argument: Layout }
  | { readonly kind: 'modulus'; readonly inside: Layout }
  /** Brackets. isForLineOnly: only needed when written along a line, not where a fraction bar or a raised power shows the grouping. */
  | { readonly kind: 'group'; readonly inside: Layout; readonly isForLineOnly: boolean };

export interface SumTerm { readonly isSubtracted: boolean; readonly term: Layout }
export interface ProductFactor { readonly hasTimesSign: boolean; readonly factor: Layout }

/** The functions whose whole-number powers are written after the name: sin^2(x). */
const POWER_AFTER_NAME: ReadonlySet<FunctionName> = new Set<FunctionName>(['sin', 'cos', 'tan', 'sec', 'cosec', 'cot', 'sinh', 'cosh', 'tanh', 'sech', 'cosech', 'coth']);

const numberExpr = (value: number): Expr => ({ kind: 'number', value });

/** A number in full, never as 1e-7: that would be read as 1 times e, take away 7. */
function digitsOf(value: number): string {
  const shortest = String(value);
  const parts = /^(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(shortest);
  if (parts === null) return shortest;
  const [, lead = '', fraction = '', exponentText = '0'] = parts;
  const digits = lead + fraction;
  const pointAt = 1 + Number(exponentText);
  if (pointAt <= 0) return `0.${'0'.repeat(-pointAt)}${digits}`;
  return pointAt >= digits.length ? digits + '0'.repeat(pointAt - digits.length) : `${digits.slice(0, pointAt)}.${digits.slice(pointAt)}`;
}

/**
 * The same function in the shapes that can be written. Domains are not shown (spec 2.1), a negative number is a minus sign
 * on a positive one, a number with no finite value is 0/0, and a 4th or higher root is a power, which can be typed.
 */
function writable(expr: Expr): Expr {
  switch (expr.kind) {
    case 'number':
      if (!Number.isFinite(expr.value)) return { kind: 'binary', operator: 'divide', left: numberExpr(0), right: numberExpr(0) };
      return expr.value < 0 ? { kind: 'negate', operand: numberExpr(-expr.value) } : numberExpr(Math.abs(expr.value));
    case 'constant':
    case 'variable':
    case 'parameter': return expr;
    case 'negate': return { kind: 'negate', operand: writable(expr.operand) };
    case 'binary': return { kind: 'binary', operator: expr.operator, left: writable(expr.left), right: writable(expr.right) };
    case 'call':
    case 'reference': return { ...expr, argument: writable(expr.argument) };
    case 'log': return { kind: 'log', base: writable(expr.base), argument: writable(expr.argument) };
    case 'root': {
      const argument = writable(expr.argument);
      if (expr.degree === 2 || expr.degree === 3) return { kind: 'root', degree: expr.degree, argument };
      const exponent: Expr = { kind: 'binary', operator: 'divide', left: numberExpr(1), right: numberExpr(expr.degree) };
      return { kind: 'binary', operator: 'power', left: argument, right: exponent };
    }
    case 'restrict': return writable(expr.operand);
    default: {
      const unhandled: never = expr;
      return unhandled;
    }
  }
}

const isLetterOrNumber = (layout: Layout): boolean => layout.kind === 'number' || layout.kind === 'letter';
/** A modulus has its own two ends, so it needs no brackets as an exponent or under a root. */
const isEnclosed = (layout: Layout): boolean => isLetterOrNumber(layout) || layout.kind === 'modulus';
const group = (inside: Layout): Layout => ({ kind: 'group', inside, isForLineOnly: false });
const lineGroup = (inside: Layout): Layout => ({ kind: 'group', inside, isForLineOnly: true });

/** The same layout without the minus sign it starts with, or null when it does not start with one. */
const withoutLeadingMinus = (layout: Layout): Layout | null => (layout.kind === 'negation' ? layout.operand : null);

// ---------- Sums ----------

function sumTerms(expr: Expr, isInsideModulus: boolean): { readonly first: Layout; readonly rest: readonly SumTerm[] } {
  if (expr.kind !== 'binary' || (expr.operator !== 'add' && expr.operator !== 'subtract')) return { first: layoutOf(expr, isInsideModulus), rest: [] };
  const left = sumTerms(expr.left, isInsideModulus);
  if (expr.operator === 'subtract') {
    const term = layoutOf(expr.right, isInsideModulus);
    const needsBrackets = term.kind === 'sum' || withoutLeadingMinus(term) !== null;
    return { first: left.first, rest: [...left.rest, { isSubtracted: true, term: needsBrackets ? group(term) : term }] };
  }
  // a + (b - c) is written a + b - c, and a + (-b) is written a - b.
  const right = sumTerms(expr.right, isInsideModulus);
  const positive = withoutLeadingMinus(right.first);
  const joining: SumTerm = positive === null ? { isSubtracted: false, term: right.first } : { isSubtracted: true, term: positive };
  return { first: left.first, rest: [...left.rest, joining, ...right.rest] };
}

// ---------- Products ----------

function factorsOf(expr: Expr): readonly Expr[] {
  return expr.kind === 'binary' && expr.operator === 'multiply' ? [...factorsOf(expr.left), ...factorsOf(expr.right)] : [expr];
}

function startsWithDigit(layout: Layout): boolean {
  return layout.kind === 'number' || (layout.kind === 'power' && startsWithDigit(layout.base));
}

function startsWithBar(layout: Layout): boolean {
  return layout.kind === 'modulus' || (layout.kind === 'power' && startsWithBar(layout.base));
}

function startsWithLetter(layout: Layout): boolean {
  return layout.kind === 'letter' || (layout.kind === 'power' && startsWithLetter(layout.base));
}

/** e^2 and a^-1 and 2^3: a number or constant to a power, which run into a following letter looks like one power. */
function isNumericPower(layout: Layout): boolean {
  if (layout.kind !== 'power' || !isLetterOrNumber(layout.base)) return false;
  const isVariableBase = layout.base.kind === 'letter' && ['x', 'y', 't', '\u03b8'].includes(layout.base.symbol);
  const exponent = withoutLeadingMinus(layout.exponent) ?? layout.exponent;
  return !isVariableBase && isLetterOrNumber(exponent);
}

/** The letter a factor is, or is a power of, when no bracket is seen round it. */
function letterUnderneath(layout: Layout): string | null {
  if (layout.kind === 'letter') return layout.symbol;
  if (layout.kind === 'power') return letterUnderneath(layout.base);
  return layout.kind === 'group' && layout.isForLineOnly ? letterUnderneath(layout.inside) : null;
}

function needsTimesSign(previous: Layout, next: Layout, isInsideModulus: boolean): boolean {
  if (startsWithDigit(next)) return true;
  // x x and x^2 x^3 are written with a times sign.
  const letter = letterUnderneath(next);
  if (letter !== null && letter === letterUnderneath(previous)) return true;
  // Inside a modulus a bar straight after a value may be read as closing it (spec 1.4).
  if (isInsideModulus && startsWithBar(next)) return true;
  if (next.kind !== 'group') return false;
  // 2 x (-3), and 2 x (1/2), which side by side would look like two and a half.
  return withoutLeadingMinus(next.inside) !== null || (previous.kind === 'number' && next.inside.kind === 'fraction');
}

/** One value being multiplied, bracketed if it needs to be. next is the factor after it. */
function asFactor(layout: Layout, next: Layout | undefined): Layout {
  if (layout.kind === 'sum' || layout.kind === 'negation') return group(layout);
  if (layout.kind === 'fraction') return lineGroup(layout);
  if (next === undefined) return layout;
  // sqrt 2 x would be heard and seen as the root of 2x.
  if (layout.kind === 'root' && isLetterOrNumber(layout.argument)) return lineGroup(layout);
  return isNumericPower(layout) && startsWithLetter(next) ? lineGroup(layout) : layout;
}

function joinFactors(layouts: readonly Layout[], isInsideModulus: boolean): Layout {
  const bracketed = layouts.map((layout, index) => asFactor(layout, layouts[index + 1]));
  const [first, ...others] = bracketed;
  if (first === undefined) return { kind: 'number', digits: '1' };
  if (others.length === 0) return first;
  const rest = others.map((factor, index): ProductFactor => ({ factor, hasTimesSign: needsTimesSign(bracketed[index] ?? first, factor, isInsideModulus) }));
  return { kind: 'product', first, rest };
}

function productLayout(factors: readonly Expr[], isInsideModulus: boolean): Layout {
  const [head, ...tail] = factors;
  // A minus sign on the first factor goes in front of the whole product.
  if (head?.kind === 'negate' && head.operand.kind !== 'negate') {
    return negationOf(productLayout([...factorsOf(head.operand), ...tail], isInsideModulus));
  }
  const layouts = factors.map((factor) => layoutOf(factor, isInsideModulus));
  const [lead, ...others] = layouts;
  // So does the minus sign that stands in front of a first fraction.
  if (lead?.kind === 'negation' && lead.operand.kind === 'fraction') return negationOf(joinFactors([lead.operand, ...others], isInsideModulus));
  return joinFactors(layouts, isInsideModulus);
}

// ---------- Negations, fractions and powers ----------

function negationOf(operand: Layout): Layout {
  const needsBrackets = operand.kind === 'sum' || withoutLeadingMinus(operand) !== null;
  return { kind: 'negation', operand: needsBrackets ? group(operand) : operand };
}

function fractionLayout(top: Layout, bottom: Layout): Layout {
  // A minus sign on the top goes in front of the fraction. The fraction bar then does the work of any brackets round the rest.
  if (top.kind === 'negation') return negationOf(fractionLayout(top.operand.kind === 'group' ? top.operand.inside : top.operand, bottom));
  const topNeedsBrackets = top.kind === 'sum' || top.kind === 'fraction';
  const bottomNeedsBrackets = bottom.kind === 'sum' || bottom.kind === 'product' || bottom.kind === 'fraction' || bottom.kind === 'negation';
  return { kind: 'fraction', top: topNeedsBrackets ? lineGroup(top) : top, bottom: bottomNeedsBrackets ? lineGroup(bottom) : bottom };
}

function powerLayout(baseExpr: Expr, exponentExpr: Expr, isInsideModulus: boolean): Layout {
  const exponent = layoutOf(exponentExpr, isInsideModulus);
  // Only 2 and above: sin^-1 means the inverse sine.
  if (baseExpr.kind === 'call' && POWER_AFTER_NAME.has(baseExpr.name) && baseExpr.name !== 'abs'
    && exponentExpr.kind === 'number' && Number.isInteger(exponentExpr.value) && exponentExpr.value >= 2) {
    return { kind: 'function', name: baseExpr.name, exponent: digitsOf(exponentExpr.value), argument: layoutOf(baseExpr.argument, isInsideModulus) };
  }
  const base = layoutOf(baseExpr, isInsideModulus);
  const unsigned = exponent.kind === 'negation' ? exponent.operand : exponent;
  return { kind: 'power', base: isEnclosed(base) ? base : group(base), exponent: isEnclosed(unsigned) ? exponent : lineGroup(exponent) };
}

function layoutOf(expr: Expr, isInsideModulus: boolean): Layout {
  switch (expr.kind) {
    case 'number': return { kind: 'number', digits: digitsOf(expr.value) };
    case 'constant': return expr.name === 'pi' ? { kind: 'letter', symbol: '\u03c0', spoken: 'pi' } : { kind: 'letter', symbol: 'e', spoken: 'e' };
    case 'variable': return expr.name === 'theta' ? { kind: 'letter', symbol: '\u03b8', spoken: 'theta' } : { kind: 'letter', symbol: expr.name, spoken: expr.name };
    case 'parameter': return { kind: 'letter', symbol: expr.name, spoken: expr.name };
    case 'negate': return negationOf(layoutOf(expr.operand, isInsideModulus));
    case 'binary':
      switch (expr.operator) {
        case 'add':
        case 'subtract': return { kind: 'sum', ...sumTerms(expr, isInsideModulus) };
        case 'multiply': return productLayout(factorsOf(expr), isInsideModulus);
        case 'divide': return fractionLayout(layoutOf(expr.left, isInsideModulus), layoutOf(expr.right, isInsideModulus));
        case 'power': return powerLayout(expr.left, expr.right, isInsideModulus);
        default: {
          const unhandled: never = expr.operator;
          return unhandled;
        }
      }
    case 'call':
      if (expr.name === 'abs') return { kind: 'modulus', inside: layoutOf(expr.argument, true) };
      return { kind: 'function', name: expr.name, exponent: null, argument: layoutOf(expr.argument, isInsideModulus) };
    case 'log': {
      const argument = layoutOf(expr.argument, isInsideModulus);
      if (expr.base.kind === 'number' && expr.base.value === 10) return { kind: 'log', base: null, argument };
      const base = layoutOf(expr.base, isInsideModulus);
      return { kind: 'log', base: isLetterOrNumber(base) ? base : lineGroup(base), argument };
    }
    case 'root': {
      const argument = layoutOf(expr.argument, isInsideModulus);
      return { kind: 'root', degree: expr.degree === 3 ? 3 : 2, argument: isEnclosed(argument) ? argument : lineGroup(argument) };
    }
    case 'reference': return { kind: 'curve', name: expr.name, derivativeOrder: expr.derivativeOrder, argument: layoutOf(expr.argument, isInsideModulus) };
    case 'restrict': return layoutOf(expr.operand, isInsideModulus);
    default: {
      const unhandled: never = expr;
      return unhandled;
    }
  }
}

export const layOut = (expr: Expr): Layout => layoutOf(writable(expr), false);
