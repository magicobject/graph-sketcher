// A layout read aloud. Every bracket is spoken, so what is heard can only be taken one way.
import type { Layout, LayoutFunctionName, ProductFactor } from './format-layout.ts';
import { invertedName } from './format-text.ts';

const SPOKEN_NAMES: Readonly<Record<string, string>> = {
  sin: 'sine', cos: 'cosine', tan: 'tan', sec: 'sec', cosec: 'cosec', cot: 'cot',
  sinh: 'hyperbolic sine', cosh: 'hyperbolic cosine', tanh: 'hyperbolic tan',
  sech: 'hyperbolic sec', cosech: 'hyperbolic cosec', coth: 'hyperbolic cot', ln: 'natural log',
};

const isLetterOrNumber = (layout: Layout): boolean => layout.kind === 'number' || layout.kind === 'letter';

function spokenName(name: LayoutFunctionName): string {
  const inverted = invertedName(name);
  return inverted === null ? SPOKEN_NAMES[name] ?? name : `inverse ${SPOKEN_NAMES[inverted] ?? inverted}`;
}

function spokenPower(exponent: string): string {
  if (exponent === '2') return 'squared';
  return exponent === '3' ? 'cubed' : `to the power ${exponent}`;
}

const NUMBER_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
/** The name of one part, by the number on the bottom. */
const PART_NAMES = ['', '', 'half', 'third', 'quarter', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

/** "two thirds" for a top from 1 to 9 over a bottom from 2 to 10, otherwise null. */
function fractionWords(layout: Layout): string | null {
  if (layout.kind !== 'fraction' || layout.top.kind !== 'number' || layout.bottom.kind !== 'number') return null;
  const top = NUMBER_WORDS[Number(layout.top.digits)];
  const part = PART_NAMES[Number(layout.bottom.digits)];
  if (!top || !part) return null;
  if (top === 'one') return `${top} ${part}`;
  return `${top} ${part === 'half' ? 'halves' : `${part}s`}`;
}

const isNumberTimesLetter = (layout: Layout): boolean => layout.kind === 'product' && layout.first.kind === 'number'
  && layout.rest.length === 1 && layout.rest[0]?.hasTimesSign === false && layout.rest[0].factor.kind === 'letter';

const bracketed = (inside: Layout): string => `open bracket ${speak(inside)} close bracket`;

/** What follows "of". A modulus says where it ends, and "sine of 2 x" can only be taken one way. */
function argumentWords(argument: Layout): string {
  const needsNoBrackets = isLetterOrNumber(argument) || argument.kind === 'modulus' || isNumberTimesLetter(argument);
  return needsNoBrackets ? speak(argument) : bracketed(argument);
}

function exponentWords(exponent: Layout): string {
  if (exponent.kind === 'number') return spokenPower(exponent.digits);
  const isShortGroup = exponent.kind === 'group' && isNumberTimesLetter(exponent.inside);
  return `to the power ${speak(isShortGroup ? exponent.inside : exponent)}`;
}

/** Brackets only needed on a line are not said round a fraction said in words: "x to the power two thirds". */
function groupWords(inside: Layout, isForLineOnly: boolean): string {
  const unsigned = inside.kind === 'negation' ? inside.operand : inside;
  return isForLineOnly && fractionWords(unsigned) !== null ? speak(inside) : bracketed(inside);
}

/** "3 x" and "x squared y" need no "times". Anywhere else it is said, so that nothing runs into the word before. */
function isSaidSideBySide(previous: Layout, next: Layout): boolean {
  const isSquareOrCube = previous.kind === 'power' && previous.base.kind === 'letter'
    && previous.exponent.kind === 'number' && ['2', '3'].includes(previous.exponent.digits);
  const isLetterNext = next.kind === 'letter' || (next.kind === 'power' && next.base.kind === 'letter');
  return (isLetterOrNumber(previous) || isSquareOrCube) && isLetterNext;
}

function speakProduct(first: Layout, rest: readonly ProductFactor[]): string {
  let words = speak(first);
  let previous = first;
  for (const { factor, hasTimesSign } of rest) {
    words += !hasTimesSign && isSaidSideBySide(previous, factor) ? ` ${speak(factor)}` : ` times ${speak(factor)}`;
    previous = factor;
  }
  return words;
}

export function speak(layout: Layout): string {
  switch (layout.kind) {
    case 'number': return layout.digits;
    case 'letter': return layout.spoken;
    case 'sum': return speak(layout.first) + layout.rest.map(({ isSubtracted, term }) => ` ${isSubtracted ? 'minus' : 'plus'} ${speak(term)}`).join('');
    case 'negation': return `minus ${speak(layout.operand)}`;
    case 'product': return speakProduct(layout.first, layout.rest);
    case 'fraction': return fractionWords(layout) ?? `${speak(layout.top)} over ${speak(layout.bottom)}`;
    case 'power': return `${speak(layout.base)} ${exponentWords(layout.exponent)}`;
    case 'function': {
      const power = layout.exponent === null ? '' : ` ${spokenPower(layout.exponent)}`;
      return `${spokenName(layout.name)}${power} of ${argumentWords(layout.argument)}`;
    }
    case 'log': return `log base ${layout.base === null ? '10' : speak(layout.base)} of ${argumentWords(layout.argument)}`;
    case 'curve': {
      const dashes = ['', ' dash', ' double dash'][layout.derivativeOrder] ?? '';
      return `${layout.name}${dashes} of ${argumentWords(layout.argument)}`;
    }
    case 'root': return `${layout.degree === 2 ? 'square' : 'cube'} root of ${speak(layout.argument)}`;
    // Both ends are said, or "modulus of x squared" could be either |x|^2 or |x^2|.
    case 'modulus': return `modulus of ${speak(layout.inside)} end modulus`;
    case 'group': return groupWords(layout.inside, layout.isForLineOnly);
    default: {
      const unhandled: never = layout;
      return unhandled;
    }
  }
}
