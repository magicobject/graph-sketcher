// The inner expressions that can cause a gap, a jump or a corner where they are zero (spec 2.5).
import { containsVariable } from './differentiate.ts';
import { compile } from './evaluate.ts';
import { innerParts } from './trouble-spots-reading.ts';
import type { BinaryOperator, Expr, FunctionName } from './types.ts';

const ONE: Expr = { kind: 'number', value: 1 };
const binary = (operator: BinaryOperator, left: Expr, right: Expr): Expr => ({ kind: 'binary', operator, left, right });
const call = (name: FunctionName, argument: Expr): Expr => ({ kind: 'call', name, argument });
const oneLess = (expr: Expr): Expr => binary('subtract', expr, ONE);
const oneMore = (expr: Expr): Expr => binary('add', expr, ONE);

/** Where a function of u may have a gap or a corner: these are zero there. */
function suspectsOfCall(name: FunctionName, u: Expr): readonly Expr[] {
  switch (name) {
    case 'tan': case 'sec': return [call('cos', u)];
    case 'cot': case 'cosec': return [call('sin', u)];
    case 'coth': case 'cosech': case 'acosech': case 'ln': case 'abs': return [u];
    case 'asin': case 'acos': case 'atanh': case 'acoth': return [oneLess(u), oneMore(u)];
    case 'asec': case 'acosec': return [u, oneLess(u), oneMore(u)];
    case 'acosh': return [oneLess(u)];
    case 'asech': return [u, oneLess(u)];
    case 'sin': case 'cos': case 'atan': case 'acot': case 'sinh': case 'cosh': case 'tanh': case 'sech': case 'asinh': return [];
    default: {
      const unreachable: never = name;
      return unreachable;
    }
  }
}

function suspectsOfPower(base: Expr, exponent: Expr): readonly Expr[] {
  if (containsVariable(exponent)) return [base];
  const value = compile(exponent, 'x', {})(0);
  return Number.isInteger(value) && value >= 0 ? [] : [base];
}

/** What this expression itself could suffer from, leaving out what is inside it. */
function ownSuspects(expr: Expr): readonly Expr[] {
  switch (expr.kind) {
    case 'number':
    case 'constant':
    case 'variable':
    case 'parameter':
    case 'negate':
    case 'reference':
      return [];
    case 'binary':
      if (expr.operator === 'divide') return [expr.right];
      return expr.operator === 'power' ? suspectsOfPower(expr.left, expr.right) : [];
    case 'call':
      return suspectsOfCall(expr.name, expr.argument);
    case 'log':
      return [expr.argument, expr.base, oneLess(expr.base)];
    case 'root':
      return [expr.argument];
    case 'restrict':
      return [expr.domain.from, expr.domain.to]
        .filter((end) => Number.isFinite(end))
        .map((end) => binary('subtract', expr.argument, end < 0 ? { kind: 'negate', operand: { kind: 'number', value: -end } } : { kind: 'number', value: end }));
    default: {
      const unreachable: never = expr;
      return unreachable;
    }
  }
}

/**
 * Simpler expressions that between them are zero wherever this one is: (x - 1)^2 (x + 2) is zero only where
 * x - 1 or x + 2 is. Finding those is quicker, and exact where a repeated zero of the whole would not be.
 */
export function zeroFactorsOf(expr: Expr): readonly Expr[] {
  if (!containsVariable(expr)) return [];
  switch (expr.kind) {
    case 'negate':
    case 'restrict':
      return zeroFactorsOf(expr.operand);
    case 'root':
      return zeroFactorsOf(expr.argument);
    case 'binary':
      switch (expr.operator) {
        case 'multiply': return [...zeroFactorsOf(expr.left), ...zeroFactorsOf(expr.right)];
        case 'divide':
        case 'power': return zeroFactorsOf(expr.left);
        case 'add':
        case 'subtract': return [expr];
        default: {
          const unreachable: never = expr.operator;
          return unreachable;
        }
      }
    case 'call':
      switch (expr.name) {
        case 'abs': case 'sinh': case 'tanh': case 'asinh': case 'atanh': case 'asin': case 'atan': return zeroFactorsOf(expr.argument);
        case 'ln': return [oneLess(expr.argument)];
        case 'tan': return [call('sin', expr.argument)];
        case 'cot': return [call('cos', expr.argument)];
        case 'cosh': case 'sech': case 'sec': case 'cosec': case 'cosech': case 'coth': return [];
        default: return [expr];
      }
    default:
      return [expr];
  }
}

/** Every suspect, the innermost first, each once, taken apart into factors. */
export function suspectsIn(expr: Expr): readonly Expr[] {
  const visited = new Set<Expr>();
  const suspects = new Map<string, Expr>();
  const visit = (part: Expr): void => {
    if (visited.has(part) || !containsVariable(part)) return;
    visited.add(part);
    innerParts(part).forEach(visit);
    for (const suspect of ownSuspects(part).flatMap(zeroFactorsOf)) suspects.set(JSON.stringify(suspect), suspect);
  };
  visit(expr);
  return [...suspects.values()];
}

/** a and b in ax + b, or null if the expression is not written as a line. */
function lineOf(expr: Expr): { readonly slope: number; readonly height: number } | null {
  if (!containsVariable(expr)) return { slope: 0, height: compile(expr, 'x', {})(0) };
  if (expr.kind === 'variable') return { slope: 1, height: 0 };
  if (expr.kind === 'negate') {
    const inner = lineOf(expr.operand);
    return inner && { slope: -inner.slope, height: -inner.height };
  }
  if (expr.kind !== 'binary' || expr.operator === 'power') return null;
  const left = lineOf(expr.left);
  const right = lineOf(expr.right);
  if (left === null || right === null) return null;
  switch (expr.operator) {
    case 'add': return { slope: left.slope + right.slope, height: left.height + right.height };
    case 'subtract': return { slope: left.slope - right.slope, height: left.height - right.height };
    case 'multiply': {
      if (left.slope !== 0 && right.slope !== 0) return null;
      return { slope: left.slope * right.height + right.slope * left.height, height: left.height * right.height };
    }
    case 'divide': return right.slope === 0 ? { slope: left.slope / right.height, height: left.height / right.height } : null;
    default: {
      const unreachable: never = expr.operator;
      return unreachable;
    }
  }
}

/** Where a straight line such as 2x - 3 is zero, or null if the expression is not written as a line that crosses the axis. */
export function zeroOfLine(expr: Expr): number | null {
  const line = lineOf(expr);
  const zero = line === null || line.slope === 0 ? NaN : -line.height / line.slope;
  if (!Number.isFinite(zero)) return null;
  return zero === 0 ? 0 : zero;
}

/** The zeros of the factors that are straight lines. No searching, so they are exact however often they are repeated. */
export function zerosOfLineFactors(expr: Expr): readonly number[] {
  return zeroFactorsOf(expr).flatMap((factor) => zeroOfLine(factor) ?? []);
}
