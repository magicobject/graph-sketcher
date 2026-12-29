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

const bracketed = (inside: Layout): string => `open bracket ${speak(inside)} close bracket`;
const argumentWords = (argument: Layout): string => (isLetterOrNumber(argument) || argument.kind === 'modulus' ? speak(argument) : bracketed(argument));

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
    case 'fraction': return `${speak(layout.top)} over ${speak(layout.bottom)}`;
    case 'power': {
      const exponent = speak(layout.exponent);
      const isNamedPower = layout.exponent.kind === 'number';
      return `${speak(layout.base)} ${isNamedPower ? spokenPower(exponent) : `to the power ${exponent}`}`;
    }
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
    case 'group': return bracketed(layout.inside);
    default: {
      const unhandled: never = layout;
      return unhandled;
    }
  }
}
