// Writing maths (spec 2.7). The layout in format-layout.ts decides the brackets; the parts beside this one write it out.
import { exactFormOf } from './format-exact.ts';
import { layOut, type Layout } from './format-layout.ts';
import { speak } from './format-speech.ts';
import { invertedName, MODULUS_STYLES, writeText } from './format-text.ts';
import { mayBarsOpenAfterValue } from './parse-constant.ts';
import { emptyNotes, readExpression } from './parse-expression.ts';
import { ParseFailure } from './parse-failure.ts';
import { tokenise } from './parse-tokens.ts';
import type { ExactValue, Expr } from './types.ts';

/** MathML as plain data. The interface builds elements from it, so typed text never becomes HTML. */
export interface MathNode { readonly tag: MathTag; readonly text?: string; readonly children?: readonly MathNode[] }
export type MathTag = 'mrow' | 'mi' | 'mn' | 'mo' | 'mfrac' | 'msup' | 'msub' | 'msqrt' | 'mroot';

/** The parser's reading of a written expression, as a string to compare, or null if it cannot be read. */
function readingOf(text: string): string | null {
  try {
    const tokens = tokenise(text);
    return JSON.stringify(readExpression({ tokens, endPosition: text.length, mayBarsOpenAfterValue: mayBarsOpenAfterValue(tokens), notes: emptyNotes() }));
  } catch (error) {
    if (error instanceof ParseFailure) return null;
    throw error;
  }
}

/** In the site's notation, and typed back in it gives the same function: "2x^2 - 3x + 1", "sin^-1(x)". */
export function toPlainText(expr: Expr): string {
  const layout = layOut(expr);
  const withBars = writeText(layout, 'bars');
  if (!withBars.includes('|')) return withBars;
  // Bars can be read more than one way. abs(...) cannot, so it is what the bars must agree with.
  const meant = readingOf(writeText(layout, 'abs'));
  const style = MODULUS_STYLES.find((candidate) => candidate === 'abs' || readingOf(writeText(layout, candidate)) === meant) ?? 'abs';
  return writeText(layout, style);
}

// ---------- MathML ----------

const INVISIBLE_TIMES = '\u2062';
const APPLY_FUNCTION = '\u2061';
const MINUS = '\u2212';

const leaf = (tag: 'mi' | 'mn' | 'mo', text: string): MathNode => ({ tag, text });
const row = (...children: readonly MathNode[]): MathNode => ({ tag: 'mrow', children });
const element = (tag: MathTag, ...children: readonly MathNode[]): MathNode => ({ tag, children });
const inBrackets = (inside: MathNode): MathNode => row(leaf('mo', '('), inside, leaf('mo', ')'));

const applied = (name: MathNode, argument: Layout): MathNode => row(name, leaf('mo', APPLY_FUNCTION), argument.kind === 'modulus' ? mathOf(argument) : inBrackets(mathOf(argument)));

function mathOf(layout: Layout): MathNode {
  switch (layout.kind) {
    case 'number': return leaf('mn', layout.digits);
    case 'letter': return leaf('mi', layout.symbol);
    case 'sum': return row(mathOf(layout.first), ...layout.rest.flatMap(({ isSubtracted, term }) => [leaf('mo', isSubtracted ? MINUS : '+'), mathOf(term)]));
    case 'negation': return row(leaf('mo', MINUS), mathOf(layout.operand));
    case 'product': return row(mathOf(layout.first), ...layout.rest.flatMap(({ hasTimesSign, factor }) => [leaf('mo', hasTimesSign ? '\u00d7' : INVISIBLE_TIMES), mathOf(factor)]));
    case 'fraction': return element('mfrac', mathOf(layout.top), mathOf(layout.bottom));
    case 'power': return element('msup', mathOf(layout.base), mathOf(layout.exponent));
    case 'function': {
      const inverted = invertedName(layout.name);
      let name = leaf('mi', inverted ?? layout.name);
      if (inverted !== null) name = element('msup', name, row(leaf('mo', MINUS), leaf('mn', '1')));
      if (layout.exponent !== null) name = element('msup', name, leaf('mn', layout.exponent));
      return applied(name, layout.argument);
    }
    case 'log': {
      const name = layout.base === null ? leaf('mi', 'log') : element('msub', leaf('mi', 'log'), mathOf(layout.base));
      return applied(name, layout.argument);
    }
    case 'curve': {
      const name = leaf('mi', layout.name);
      const primes = '\u2032'.repeat(layout.derivativeOrder);
      return applied(layout.derivativeOrder === 0 ? name : element('msup', name, leaf('mo', primes)), layout.argument);
    }
    case 'root': {
      const argument = mathOf(layout.argument);
      return layout.degree === 2 ? element('msqrt', argument) : element('mroot', argument, leaf('mn', '3'));
    }
    case 'modulus': return row(leaf('mo', '|'), mathOf(layout.inside), leaf('mo', '|'));
    case 'group': return layout.isForLineOnly ? mathOf(layout.inside) : inBrackets(mathOf(layout.inside));
    default: {
      const unhandled: never = layout;
      return unhandled;
    }
  }
}

export function toMathNode(expr: Expr): MathNode {
  return mathOf(layOut(expr));
}

/** For a screen reader: "x squared minus 3 x plus 1". */
export function toSpokenText(expr: Expr): string {
  return speak(layOut(expr));
}

/** Only values that really are of a listed form (spec 2.7). null means: show a rounded decimal with an "approximately" sign. */
export function recogniseExact(value: number): ExactValue | null {
  return exactFormOf(value);
}
