// A curve and its derivatives as levels to search, each with a rounding error worked out from its expression.
import { containsVariable, countParts, differentiate, isGivenUp } from './differentiate.ts';
import { compile } from './evaluate.ts';
import { movementAround, type Level } from './find-zeros-scan.ts';
import { innerParts, readerOf, type Reader } from './trouble-spots-reading.ts';
import { zerosOfLineFactors } from './trouble-spots-suspects.ts';
import type { Expr, VariableName } from './types.ts';

export interface CurveLevel extends Level {
  readonly expr: Expr;
  readonly read: Reader;
}

export interface Levels {
  /** The curve, its derivative, and so on, for as far as they are useful. */
  readonly levels: readonly CurveLevel[];
  /** True if a derivative that was asked for would be too long to work out. Nothing may be concluded about it. */
  readonly isGivenUp: boolean;
}

/** A polynomial is differentiated further than was asked, which places a zero repeated many times exactly. */
const MOST_EXTRA_DERIVATIVES = 6;
const LONGEST_POLYNOMIAL = 200;

function isPolynomial(expr: Expr): boolean {
  switch (expr.kind) {
    case 'number':
    case 'constant':
    case 'variable':
      return true;
    case 'negate':
      return isPolynomial(expr.operand);
    case 'binary':
      if (expr.operator === 'divide') return isPolynomial(expr.left) && !containsVariable(expr.right);
      if (expr.operator === 'power') return isPolynomial(expr.left) && expr.right.kind === 'number' && Number.isInteger(expr.right.value);
      return isPolynomial(expr.left) && isPolynomial(expr.right);
    default:
      return false;
  }
}

/** A function or a power takes about as long as this many additions. */
const COST_OF_FUNCTION = 10;
const costs = new WeakMap<Expr, number>();

/** How long a value takes to work out, in additions. */
function costOf(expr: Expr): number {
  let cost = costs.get(expr);
  if (cost === undefined) {
    const isFunction = expr.kind === 'call' || expr.kind === 'root' || expr.kind === 'log' || (expr.kind === 'binary' && expr.operator === 'power');
    cost = innerParts(expr).reduce((total, part) => total + costOf(part), isFunction ? COST_OF_FUNCTION : 1);
    costs.set(expr, cost);
  }
  return cost;
}

function levelOf(expr: Expr, variable: VariableName, isTidied: boolean, zerosOfCurve: readonly number[]): CurveLevel {
  const read = readerOf(expr, variable, isTidied);
  const valueAt = compile(expr, variable, {});
  return {
    expr,
    read,
    cost: costOf(expr),
    valueAt,
    errorAt: (x, xError) => read(x, 0).error + movementAround(valueAt, x, xError),
    // A repeated zero of the curve is a zero of its derivative as well.
    knownZeros: [...new Set([...zerosOfCurve, ...zerosOfLineFactors(expr)])],
  };
}

/** wanted: how many derivatives are needed. The expression must have no sliders or references left in it. */
export function levelsOf(expr: Expr, variable: VariableName, wanted: number, partLimit = Infinity): Levels {
  const zerosOfCurve = zerosOfLineFactors(expr);
  const levels = [levelOf(expr, variable, false, zerosOfCurve)];
  let current = expr;
  const most = isPolynomial(expr) && countParts(expr) <= LONGEST_POLYNOMIAL ? wanted + MOST_EXTRA_DERIVATIVES : wanted;
  for (let order = 1; order <= most; order += 1) {
    current = differentiate(current, variable);
    if (isGivenUp(current) || countParts(current) > partLimit) return { levels, isGivenUp: order <= wanted };
    levels.push(levelOf(current, variable, true, zerosOfCurve));
    // A constant has no zeros to look for, and neither do its derivatives.
    if (!containsVariable(current)) break;
  }
  return { levels, isGivenUp: false };
}
