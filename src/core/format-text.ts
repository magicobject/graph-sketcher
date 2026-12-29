// A layout written along a line, so that the parser reads it back as the same function (spec 1).
import type { Layout, LayoutFunctionName, ProductFactor } from './format-layout.ts';
import { tokenise } from './parse-tokens.ts';

const INVERSE_NAMES: Readonly<Partial<Record<LayoutFunctionName, string>>> = {
  asin: 'sin', acos: 'cos', atan: 'tan', asec: 'sec', acosec: 'cosec', acot: 'cot',
  asinh: 'sinh', acosh: 'cosh', atanh: 'tanh', asech: 'sech', acosech: 'cosech', acoth: 'coth',
};

/** The name of the function an inverse undoes: "sin" for asin, null for a function that is not an inverse. */
export const invertedName = (name: LayoutFunctionName): string | null => INVERSE_NAMES[name] ?? null;

/**
 * How moduli are written, best first. Bars are how a modulus is written. Where they could be read two ways, a times sign goes
 * before each opening bar that multiplies, and abs(...), which cannot be misread, is kept for what is left.
 */
export const MODULUS_STYLES = ['bars', 'bars-after-times', 'abs'] as const;
export type ModulusStyle = (typeof MODULUS_STYLES)[number];

/** Where each token of a run of letters ends, or null if it is not all known words. */
function wordEnds(letters: string): string | null {
  try {
    return tokenise(letters).map((token) => token.end).join();
  } catch {
    return null;
  }
}

/** True when two pieces written side by side would be read as different words: "a" then "sin" is arcsine. */
function lettersRunTogether(left: string, right: string): boolean {
  const before = /[a-z]+$/.exec(left)?.[0];
  const after = /^[a-z]+/.exec(right)?.[0];
  if (before === undefined || after === undefined) return false;
  const apart = [...tokenise(before).map((token) => token.end), ...tokenise(after).map((token) => token.end + before.length)].join();
  return wordEnds(before + after) !== apart;
}

const isFunction = (layout: Layout): boolean => layout.kind === 'function' || layout.kind === 'log' || layout.kind === 'curve';

/** A space for the reader: before and after a function, and after a power that has no brackets. */
function needsSpace(previous: Layout, next: Layout, written: string, piece: string): boolean {
  if (lettersRunTogether(written, piece) || piece.startsWith('abs(')) return true;
  if (previous.kind === 'power' && previous.exponent.kind !== 'group') return !piece.startsWith('(');
  // sin(x)x would look like the sine of x^2.
  if (isFunction(previous) && !piece.startsWith('(')) return true;
  return isFunction(next) && previous.kind !== 'number';
}

function writeProduct(first: Layout, rest: readonly ProductFactor[], style: ModulusStyle): string {
  let written = writeText(first, style);
  let previous = first;
  for (const { factor, hasTimesSign } of rest) {
    const piece = writeText(factor, style);
    if (hasTimesSign || (style === 'bars-after-times' && piece.startsWith('|'))) written += ` \u00d7 ${piece}`;
    else written += needsSpace(previous, factor, written, piece) ? ` ${piece}` : piece;
    previous = factor;
  }
  return written;
}

export function writeText(layout: Layout, style: ModulusStyle): string {
  const write = (part: Layout): string => writeText(part, style);
  /** ln|x| needs no brackets, but abs(x) after a function name does. */
  const argumentOf = (argument: Layout): string => (argument.kind === 'modulus' && style !== 'abs' ? write(argument) : `(${write(argument)})`);
  switch (layout.kind) {
    case 'number': return layout.digits;
    case 'letter': return layout.symbol;
    case 'sum': return write(layout.first) + layout.rest.map(({ isSubtracted, term }) => `${isSubtracted ? ' - ' : ' + '}${write(term)}`).join('');
    case 'negation': return `-${write(layout.operand)}`;
    case 'product': return writeProduct(layout.first, layout.rest, style);
    case 'fraction': return `${write(layout.top)}/${write(layout.bottom)}`;
    case 'power': return `${write(layout.base)}^${write(layout.exponent)}`;
    case 'function': {
      const inverted = invertedName(layout.name);
      const name = inverted === null ? layout.name : `${inverted}^-1`;
      const exponent = layout.exponent === null ? '' : `^${layout.exponent}`;
      return `${name}${exponent}${argumentOf(layout.argument)}`;
    }
    case 'log': return `log${layout.base === null ? '' : `_${write(layout.base)}`}${argumentOf(layout.argument)}`;
    case 'curve': return `${layout.name}${"'".repeat(layout.derivativeOrder)}(${write(layout.argument)})`;
    case 'root': return `${layout.degree === 2 ? '\u221a' : '\u221b'}${write(layout.argument)}`;
    case 'modulus': return style === 'abs' ? `abs(${write(layout.inside)})` : `|${write(layout.inside)}|`;
    case 'group': return `(${write(layout.inside)})`;
    default: {
      const unhandled: never = layout;
      return unhandled;
    }
  }
}
