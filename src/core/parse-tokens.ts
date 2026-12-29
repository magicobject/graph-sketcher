// Splits typed text into tokens, each knowing where it was typed (spec 1.2 and 1.3).
import { unknownSymbol, unknownWord } from './parse-failure.ts';
import { PARAMETER_NAMES } from './types.ts';
import type { CurveName, FunctionName, ParameterName, Relation, TextRange, VariableName } from './types.ts';

export type FunctionWord =
  | { readonly type: 'call'; readonly name: FunctionName }
  | { readonly type: 'log' }
  | { readonly type: 'root'; readonly degree: 2 | 3 }
  | { readonly type: 'exp' };

export type PunctuationSymbol = '+' | '-' | '*' | '/' | '^' | '(' | ')' | '|' | ',' | '_' | "'";

type TokenMeaning =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'constant'; readonly name: 'pi' | 'e' }
  /** r is not a VariableName: it may only stand alone before "=", and never becomes part of a tree. */
  | { readonly kind: 'variable'; readonly name: VariableName | 'r' }
  | { readonly kind: 'parameter'; readonly name: ParameterName }
  | { readonly kind: 'function'; readonly word: FunctionWord }
  | { readonly kind: 'reference'; readonly name: CurveName }
  | { readonly kind: 'for' }
  /** isSuperscript marks the "^" that a superscript such as the 2 of x-squared stands for. */
  | { readonly kind: 'symbol'; readonly symbol: PunctuationSymbol; readonly isSuperscript?: true }
  | { readonly kind: 'relation'; readonly relation: Relation | 'equals' };

export type Token = TokenMeaning & TextRange;

export const INVERSE_OF: Readonly<Partial<Record<FunctionName, FunctionName>>> = {
  sin: 'asin', cos: 'acos', tan: 'atan', sec: 'asec', cosec: 'acosec', cot: 'acot',
  sinh: 'asinh', cosh: 'acosh', tanh: 'atanh', sech: 'asech', cosech: 'acosech', coth: 'acoth',
};
const TRIG_NAMES = ['sin', 'cos', 'tan', 'sec', 'cosec', 'cot'] as const;
const HYPERBOLIC_NAMES = ['sinh', 'cosh', 'tanh', 'sech', 'cosech', 'coth'] as const;
const OTHER_SPELLINGS: Readonly<Partial<Record<FunctionName, string>>> = { cosec: 'csc', cosech: 'csch' };

function knownWords(): ReadonlyMap<string, TokenMeaning> {
  const words = new Map<string, TokenMeaning>();
  const addFunction = (spelling: string, word: FunctionWord): void => { words.set(spelling, { kind: 'function', word }); };
  const addWithInverses = (name: FunctionName, inversePrefixes: readonly string[]): void => {
    const inverse = INVERSE_OF[name];
    for (const spelling of [name, OTHER_SPELLINGS[name]]) {
      if (spelling === undefined || inverse === undefined) continue;
      addFunction(spelling, { type: 'call', name });
      for (const prefix of inversePrefixes) addFunction(prefix + spelling, { type: 'call', name: inverse });
    }
  };
  for (const name of TRIG_NAMES) addWithInverses(name, ['a', 'arc']);
  for (const name of HYPERBOLIC_NAMES) addWithInverses(name, ['a', 'arc', 'ar']);
  addFunction('ln', { type: 'call', name: 'ln' });
  addFunction('abs', { type: 'call', name: 'abs' });
  addFunction('log', { type: 'log' });
  addFunction('sqrt', { type: 'root', degree: 2 });
  addFunction('cbrt', { type: 'root', degree: 3 });
  addFunction('exp', { type: 'exp' });
  words.set('pi', { kind: 'constant', name: 'pi' });
  words.set('e', { kind: 'constant', name: 'e' });
  words.set('theta', { kind: 'variable', name: 'theta' });
  for (const name of ['x', 'y', 't', 'r'] as const) words.set(name, { kind: 'variable', name });
  for (const name of PARAMETER_NAMES) words.set(name, { kind: 'parameter', name });
  for (const name of ['f', 'g'] as const) words.set(name, { kind: 'reference', name });
  words.set('for', { kind: 'for' });
  return words;
}

const WORDS = knownWords();
const LONGEST_WORD_LENGTH = Math.max(...[...WORDS.keys()].map((word) => word.length));

const symbolMeaning = (symbol: PunctuationSymbol): TokenMeaning => ({ kind: 'symbol', symbol });
const relationMeaning = (relation: Relation | 'equals'): TokenMeaning => ({ kind: 'relation', relation });
const prime = symbolMeaning("'");

/** Signs, with what each one stands for. Two-character signs come first. */
const SIGNS: readonly (readonly [string, readonly TokenMeaning[]])[] = [
  ['<=', [relationMeaning('lessOrEqual')]], ['>=', [relationMeaning('greaterOrEqual')]],
  ['=<', [relationMeaning('lessOrEqual')]], ['=>', [relationMeaning('greaterOrEqual')]],
  ['\u2264', [relationMeaning('lessOrEqual')]], ['\u2265', [relationMeaning('greaterOrEqual')]],
  ['<', [relationMeaning('less')]], ['>', [relationMeaning('greater')]], ['=', [relationMeaning('equals')]],
  ['+', [symbolMeaning('+')]], ['-', [symbolMeaning('-')]], ['\u2212', [symbolMeaning('-')]], ['\u2013', [symbolMeaning('-')]],
  ['*', [symbolMeaning('*')]], ['\u00d7', [symbolMeaning('*')]], ['\u00b7', [symbolMeaning('*')]],
  ['/', [symbolMeaning('/')]], ['\u00f7', [symbolMeaning('/')]], ['^', [symbolMeaning('^')]],
  ['(', [symbolMeaning('(')]], [')', [symbolMeaning(')')]], ['[', [symbolMeaning('(')]], [']', [symbolMeaning(')')]],
  ['|', [symbolMeaning('|')]], [',', [symbolMeaning(',')]], ['_', [symbolMeaning('_')]],
  ["'", [prime]], ['\u2019', [prime]], ['\u2032', [prime]], ['\u2033', [prime, prime]],
  ['\u03c0', [{ kind: 'constant', name: 'pi' }]], ['\u03b8', [{ kind: 'variable', name: 'theta' }]],
  ['\u221a', [{ kind: 'function', word: { type: 'root', degree: 2 } }]],
  ['\u221b', [{ kind: 'function', word: { type: 'root', degree: 3 } }]],
];

/** In order of their value, 0 to 9. */
const SUPERSCRIPT_DIGITS = '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079';

/** A superscript, with or without a superscript minus, as the power it stands for. */
function superscriptTokens(superscript: string, start: number): Token[] {
  const hasMinus = superscript.startsWith('\u207b');
  const digits = hasMinus ? superscript.slice(1) : superscript;
  const digitsStart = start + superscript.length - digits.length;
  const value = Number([...digits].map((digit) => SUPERSCRIPT_DIGITS.indexOf(digit)).join(''));
  const power: Token = { kind: 'symbol', symbol: '^', isSuperscript: true, start, end: start + 1 };
  const exponent: Token = { kind: 'number', value, start: digitsStart, end: start + superscript.length };
  return hasMinus ? [power, { kind: 'symbol', symbol: '-', start, end: digitsStart }, exponent] : [power, exponent];
}

/** Splits a run of letters into known names, longest first. The whole run is refused if any part is unknown. */
function tokeniseWord(lowered: string, typed: string, start: number): Token[] {
  const tokens: Token[] = [];
  let position = 0;
  while (position < lowered.length) {
    let length = Math.min(LONGEST_WORD_LENGTH, lowered.length - position);
    let meaning = WORDS.get(lowered.slice(position, position + length));
    while (meaning === undefined && length > 1) {
      length -= 1;
      meaning = WORDS.get(lowered.slice(position, position + length));
    }
    if (meaning === undefined) throw unknownWord(typed, { start, end: start + typed.length });
    tokens.push({ ...meaning, start: start + position, end: start + position + length });
    position += length;
  }
  return tokens;
}

export function tokenise(text: string): Token[] {
  // Only letters are lowered, one for one, so positions in the lowered text are positions in the typed text.
  const lowered = text.replace(/[A-Z\u0398\u03a0]/g, (letter) => letter.toLowerCase());
  const tokens: Token[] = [];
  let position = 0;
  const matchHere = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = position;
    return pattern.exec(lowered)?.[0];
  };
  while (position < lowered.length) {
    const start = position;
    const space = matchHere(/\s+/y);
    if (space !== undefined) {
      position += space.length;
      continue;
    }
    const letters = matchHere(/[a-z]+/y);
    if (letters !== undefined) {
      position += letters.length;
      tokens.push(...tokeniseWord(letters, text.slice(start, position), start));
      continue;
    }
    const digits = matchHere(/\d+(\.\d*)?|\.\d+/y);
    // A full stop straight after a number (1.2.3) is a mistake, not the start of a second number.
    if (digits !== undefined && !(digits.startsWith('.') && /[\d.]/.test(lowered[start - 1] ?? ''))) {
      position += digits.length;
      tokens.push({ kind: 'number', value: Number(digits), start, end: position });
      continue;
    }
    const superscript = matchHere(/\u207b?[\u2070\u00b9\u00b2\u00b3\u2074-\u2079]+/y);
    if (superscript !== undefined) {
      position += superscript.length;
      tokens.push(...superscriptTokens(superscript, start));
      continue;
    }
    // A straight double quote means two primes, but only straight after f or g.
    if (lowered[position] === '"' && tokens.at(-1)?.kind === 'reference') {
      position += 1;
      tokens.push({ kind: 'symbol', symbol: "'", start, end: position }, { kind: 'symbol', symbol: "'", start, end: position });
      continue;
    }
    const sign = SIGNS.find(([spelling]) => lowered.startsWith(spelling, position));
    if (sign === undefined) {
      const symbol = String.fromCodePoint(text.codePointAt(start) ?? 0);
      throw unknownSymbol(symbol, { start, end: start + symbol.length });
    }
    position += sign[0].length;
    tokens.push(...sign[1].map((meaning): Token => ({ ...meaning, start, end: position })));
  }
  return tokens;
}

export const isSymbol = (token: Token | undefined, symbol: PunctuationSymbol): boolean => token?.kind === 'symbol' && token.symbol === symbol;
export const isVariable = (token: Token | undefined, name: VariableName | 'r'): boolean => token?.kind === 'variable' && token.name === name;

/** The index of the bracket that pairs with the one at "index", looking the way "step" points. The last token if it was left open. */
export function partnerIndex(tokens: readonly Token[], index: number, step: 1 | -1): number {
  let depth = 0;
  for (let at = index; at >= 0 && at < tokens.length; at += step) {
    if (isSymbol(tokens[at], '(')) depth += step;
    if (isSymbol(tokens[at], ')')) depth -= step;
    if (depth === 0) return at;
  }
  return step === 1 ? tokens.length - 1 : 0;
}
