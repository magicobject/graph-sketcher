// Writes a tree with enough brackets to show how it was read, for the "reads" of a suggestion (spec 1.5).
// It is not the app's way of setting out maths: that is format.ts, which is built later.
import { writtenLetter } from './parse-failure.ts';
import { INVERSE_OF, tokenise } from './parse-tokens.ts';
import type { Expr, FunctionName } from './types.ts';

const writtenFunction = (name: FunctionName): string => {
  const inverted = Object.entries(INVERSE_OF).find(([, inverse]) => inverse === name)?.[0];
  return inverted === undefined ? name : `${inverted}^-1`;
};

const isAtom = (expr: Expr): boolean => expr.kind === 'number' || expr.kind === 'constant' || expr.kind === 'variable' || expr.kind === 'parameter';

const inBrackets = (expr: Expr): string => `(${describe(expr)})`;

const isBinary = (expr: Expr, ...operators: readonly string[]): boolean => expr.kind === 'binary' && operators.includes(expr.operator);

function describeFactor(expr: Expr, isLeft: boolean): string {
  const needsBrackets = isBinary(expr, 'add', 'subtract', 'divide', 'power') || expr.kind === 'negate' || expr.kind === 'root'
    || (!isLeft && isBinary(expr, 'multiply'));
  return needsBrackets ? inBrackets(expr) : describe(expr);
}

/** What goes between two factors written side by side. */
function separatorBetween(first: string, second: string): string {
  // Two numbers cannot be written side by side.
  if (/^[\d.]/.test(second)) return ' \u00d7 ';
  // Letters must not run together into another word: a sin x is not asin x.
  return tokenise(first + second).length === tokenise(first).length + tokenise(second).length ? '' : ' ';
}

function describeBinary(expr: Extract<Expr, { readonly kind: 'binary' }>): string {
  const { operator, left, right } = expr;
  switch (operator) {
    case 'add': return `${describe(left)} + ${isBinary(right, 'add', 'subtract') ? inBrackets(right) : describe(right)}`;
    case 'subtract': return `${describe(left)} - ${isBinary(right, 'add', 'subtract') ? inBrackets(right) : describe(right)}`;
    case 'multiply': {
      const first = describeFactor(left, true);
      const second = describeFactor(right, false);
      return `${first}${separatorBetween(first, second)}${second}`;
    }
    case 'divide': {
      const top = isBinary(left, 'add', 'subtract', 'multiply', 'divide', 'power') || left.kind === 'negate' ? inBrackets(left) : describe(left);
      const bottom = isBinary(right, 'add', 'subtract', 'multiply', 'divide') || right.kind === 'negate' ? inBrackets(right) : describe(right);
      return `${top}/${bottom}`;
    }
    case 'power': {
      const base = isAtom(left) ? describe(left) : inBrackets(left);
      const isShort = isAtom(right) || right.kind === 'call' || (right.kind === 'negate' && isAtom(right.operand));
      return `${base}^${isShort ? describe(right) : inBrackets(right)}`;
    }
    default: {
      const unhandled: never = operator;
      return unhandled;
    }
  }
}

export function describe(expr: Expr): string {
  switch (expr.kind) {
    case 'number': return String(expr.value);
    case 'constant': return expr.name === 'pi' ? '\u03c0' : 'e';
    case 'variable': return writtenLetter(expr.name);
    case 'parameter': return expr.name;
    case 'negate': return `-${isAtom(expr.operand) || expr.operand.kind === 'call' ? describe(expr.operand) : inBrackets(expr.operand)}`;
    case 'binary': return describeBinary(expr);
    case 'call': return expr.name === 'abs' ? `|${describe(expr.argument)}|` : `${writtenFunction(expr.name)}${inBrackets(expr.argument)}`;
    case 'log': {
      const isBaseTen = expr.base.kind === 'number' && expr.base.value === 10;
      const base = isAtom(expr.base) ? describe(expr.base) : inBrackets(expr.base);
      return `log${isBaseTen ? '' : `_${base}`}${inBrackets(expr.argument)}`;
    }
    case 'root': return `${expr.degree === 3 ? '\u221b' : '\u221a'}${isAtom(expr.argument) ? describe(expr.argument) : inBrackets(expr.argument)}`;
    case 'reference': return `${expr.name}${"'".repeat(expr.derivativeOrder)}${inBrackets(expr.argument)}`;
    case 'restrict': return describe(expr.operand);
    default: {
      const unhandled: never = expr;
      return unhandled;
    }
  }
}
