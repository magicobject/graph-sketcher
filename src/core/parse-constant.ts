// The value of an expression with no letters in it but pi and e. The parser does not use evaluate.ts, which is built later (spec 1.1).
import { emptyNotes, containsUnknown, MOST_BARS_TO_CHOOSE_BETWEEN, readExpression } from './parse-expression.ts';
import { ParseFailure } from './parse-failure.ts';
import { isSymbol, type Token } from './parse-tokens.ts';
import type { BinaryOperator, Expr, FunctionName } from './types.ts';

const nearZeroAsNaN = (value: number): number => (Math.abs(value) < 1e-12 ? NaN : value);

const FUNCTION_VALUES: Readonly<Record<FunctionName, (input: number) => number>> = {
  sin: Math.sin, cos: Math.cos, tan: (u) => Math.sin(u) / nearZeroAsNaN(Math.cos(u)),
  sec: (u) => 1 / nearZeroAsNaN(Math.cos(u)), cosec: (u) => 1 / nearZeroAsNaN(Math.sin(u)), cot: (u) => Math.cos(u) / nearZeroAsNaN(Math.sin(u)),
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  asec: (u) => Math.acos(1 / u), acosec: (u) => Math.asin(1 / u), acot: (u) => Math.PI / 2 - Math.atan(u),
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sech: (u) => 1 / Math.cosh(u), cosech: (u) => 1 / Math.sinh(u), coth: (u) => 1 / Math.tanh(u),
  asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
  asech: (u) => Math.acosh(1 / u), acosech: (u) => Math.asinh(1 / u), acoth: (u) => Math.atanh(1 / u),
  ln: Math.log, abs: Math.abs,
};

function applyOperator(operator: BinaryOperator, left: number, right: number): number {
  switch (operator) {
    case 'add': return left + right;
    case 'subtract': return left - right;
    case 'multiply': return left * right;
    case 'divide': return left / right;
    case 'power': return left ** right;
    default: {
      const unhandled: never = operator;
      return unhandled;
    }
  }
}

/** log 1000 is exactly 3, which ln 1000 / ln 10 is not. A base of 0 or less, or of 1, gives no finite value. */
function logToBase(base: number, argument: number): number {
  if (base === 10) return Math.log10(argument);
  return base > 0 ? Math.log(argument) / Math.log(base) : NaN;
}

/** NaN for anything with no value, checked at every step, so that 1/(1/0) is not 0. */
function valueOf(expr: Expr): number {
  const value = uncheckedValueOf(expr);
  return Number.isFinite(value) ? value : NaN;
}

function uncheckedValueOf(expr: Expr): number {
  switch (expr.kind) {
    case 'number': return expr.value;
    case 'constant': return expr.name === 'pi' ? Math.PI : Math.E;
    case 'negate': return -valueOf(expr.operand);
    case 'binary': {
      const left = valueOf(expr.left);
      const right = valueOf(expr.right);
      // NaN ** 0 is 1 in JavaScript, but a part with no value leaves the whole with none.
      return Number.isNaN(left) || Number.isNaN(right) ? NaN : applyOperator(expr.operator, left, right);
    }
    case 'call': return FUNCTION_VALUES[expr.name](valueOf(expr.argument));
    case 'log': return logToBase(valueOf(expr.base), valueOf(expr.argument));
    case 'root': {
      const argument = valueOf(expr.argument);
      if (expr.degree === 2) return Math.sqrt(argument);
      return expr.degree === 3 ? Math.cbrt(argument) : NaN;
    }
    case 'variable':
    case 'parameter':
    case 'restrict':
    case 'reference': return NaN;
    default: {
      const unhandled: never = expr;
      return unhandled;
    }
  }
}

export const mayBarsOpenAfterValue = (tokens: readonly Token[]): boolean =>
  tokens.filter((token) => isSymbol(token, '|')).length <= MOST_BARS_TO_CHOOSE_BETWEEN;

/** The value of these tokens, or null when they are not a constant with a finite value. */
export function constantOfTokens(tokens: readonly Token[]): number | null {
  try {
    const expr = readExpression({
      tokens, endPosition: tokens.at(-1)?.end ?? 0, mayBarsOpenAfterValue: mayBarsOpenAfterValue(tokens), notes: emptyNotes(),
    });
    const value = containsUnknown(expr) ? NaN : valueOf(expr);
    return Number.isNaN(value) ? null : value;
  } catch (error) {
    if (error instanceof ParseFailure) return null;
    throw error;
  }
}
