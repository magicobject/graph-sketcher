// "Did you mean": the patterns of spec 1.5, found in a line that has already been read.
import { describe } from './parse-describe.ts';
import type { ReadingNotes, Span } from './parse-expression.ts';
import { isSymbol, partnerIndex, type Token } from './parse-tokens.ts';
import type { Suggestion } from './types.ts';

/** A change to the typed line, about the tokens from "fromIndex" to "toIndex". */
interface Offer {
  readonly fromIndex: number;
  readonly toIndex: number;
  readonly replacement: string;
}

type ArgumentNote = ReadingNotes['functionArguments'][number];

const isLetter = (token: Token | undefined): boolean => token?.kind === 'variable' || token?.kind === 'parameter' || token?.kind === 'constant';
const isUnknownLetter = (token: Token | undefined): boolean => token?.kind === 'variable' || token?.kind === 'parameter';
const isValueToken = (token: Token | undefined): boolean => token?.kind === 'number' || isLetter(token);
/** e^2x and e^kx: a number or slider, for a power. */
const isPowerValue = (token: Token | undefined): boolean => token?.kind === 'number' || token?.kind === 'parameter';

/** The 2 of x2: a whole number from 2 to 99. */
const LOST_POWER = /^([2-9]|[1-9]\d)$/;
const INVERSE_SPELLINGS_THAT_HIDE_A_SLIDER = new Set(['asin', 'acos', 'atan', 'asinh', 'acosh', 'atanh']);

/** At most one offer for each pattern, left to right. */
export function findSuggestions(text: string, tokens: readonly Token[], notes: ReadingNotes): Suggestion[] {
  const indexOf = new Map(tokens.map((token, index) => [token, index]));
  const at = (token: Token): number => indexOf.get(token) ?? 0;
  const source = (from: number, to: number): string => text.slice(tokens[from]?.start, tokens[to]?.end);

  /** Puts a bracket round the tokens from "fromIndex" to "toIndex", dropping any space before it. */
  const bracketing = (patternStart: number, fromIndex: number, toIndex: number): Offer => {
    const openAfter = tokens[fromIndex - 1]?.end ?? 0;
    const from = tokens[fromIndex]?.start ?? 0;
    const to = tokens[toIndex]?.end ?? text.length;
    return { fromIndex: patternStart, toIndex, replacement: `${text.slice(0, openAfter)}(${text.slice(from, to)})${text.slice(to)}` };
  };

  /** The index of the last token of the value at "index" once its powers are counted: the 2 of x^2. */
  const lastWithPowers = (index: number): number => {
    let last = index;
    for (;;) {
      const power = tokens[last + 1];
      const end = power === undefined ? undefined : notes.powerEnds.get(power);
      if (end === undefined) return last;
      last = at(end);
    }
  };
  /** The last token of the numbers, constants and letters that follow side by side from "index", with their powers. */
  const lastSideBySide = (index: number): number => {
    let last = lastWithPowers(index);
    while (isValueToken(tokens[last + 1])) last = lastWithPowers(last + 1);
    return last;
  };

  const isInsideArgument = (index: number): boolean =>
    notes.functionArguments.some(({ first, last }) => index >= at(first) && index <= at(last));

  // 1/2x
  const numberOverNumberThenLetter = (index: number): Offer | null => {
    const [top, slash, bottom, letter] = tokens.slice(index, index + 4);
    if (top?.kind !== 'number' || !isSymbol(slash, '/') || bottom?.kind !== 'number' || !isLetter(letter)) return null;
    const isExponent = isSymbol(tokens[index - 1], '^') || (isSymbol(tokens[index - 1], '-') && isSymbol(tokens[index - 2], '^'));
    if (isExponent || isInsideArgument(index)) return null;
    return bracketing(index, index + 2, lastSideBySide(index + 2));
  };

  // e^2x
  const powerThenLetter = (index: number): Offer | null => {
    const base = tokens[index];
    const caret = tokens[index + 1];
    const exponentAt = isSymbol(tokens[index + 2], '-') ? index + 3 : index + 2;
    if (base?.kind !== 'number' && base?.kind !== 'constant' && base?.kind !== 'parameter') return null;
    // A superscript is already clearly the whole power.
    if (caret?.kind !== 'symbol' || caret.symbol !== '^' || caret.isSuperscript === true) return null;
    if (!isPowerValue(tokens[exponentAt]) || !isLetter(tokens[exponentAt + 1])) return null;
    return bracketing(index, index + 2, lastSideBySide(exponentAt));
  };

  // x^1/2 and x^-1/2
  const powerOfOneThenDivide = (index: number): Offer | null => {
    const caret = tokens[index];
    const oneAt = isSymbol(tokens[index + 1], '-') ? index + 2 : index + 1;
    const [one, slash, bottom] = tokens.slice(oneAt, oneAt + 3);
    if (index === 0 || caret?.kind !== 'symbol' || caret.symbol !== '^' || caret.isSuperscript === true) return null;
    if (one?.kind !== 'number' || one.value !== 1 || !isSymbol(slash, '/') || bottom?.kind !== 'number') return null;
    const baseStart = isSymbol(tokens[index - 1], ')') ? partnerIndex(tokens, index - 1, -1) : index - 1;
    // Only the fraction goes in the bracket: x^1/2x is x^(1/2) times x.
    return bracketing(baseStart, index + 1, lastWithPowers(oneAt + 2));
  };

  /** The function name in front of an argument. */
  const nameBefore = (argumentAt: number): number => tokens.slice(0, argumentAt).findLastIndex((token) => token.kind === 'function');

  /** The last token of the bracket, modulus or function that starts at "index", with its powers, or null if none does. */
  const lastOfGroup = (index: number): number | null => {
    const first = tokens[index];
    if (isSymbol(first, '(')) return lastWithPowers(partnerIndex(tokens, index, 1));
    const group = [...notes.applications, ...notes.moduli].find((candidate) => candidate.first === first);
    return group === undefined ? null : lastWithPowers(at(group.last));
  };

  /**
   * The end of a value with a letter that follows the "/" at "slashAt", or null: a letter, power, root, bracket, modulus or
   * function, or a number times one of these, with whatever follows it side by side.
   */
  const divisorWithLetter = (slashAt: number): number | null => {
    const start = slashAt + 1;
    let next = start;
    while (isValueToken(tokens[next]) && !tokens.slice(next, lastWithPowers(next) + 1).some(isUnknownLetter)) next = lastWithPowers(next) + 1;
    const groupEnd = lastOfGroup(next);
    let end: number;
    if (groupEnd !== null) end = isValueToken(tokens[groupEnd + 1]) ? lastSideBySide(groupEnd + 1) : groupEnd;
    else if (isValueToken(tokens[start])) end = lastSideBySide(start);
    else return null;
    return tokens.slice(start, end + 1).some(isUnknownLetter) ? end : null;
  };

  // ln 1/x and sin 1/2x
  const numberArgumentThenDivideByLetter = ({ first, last, hasLetter }: ArgumentNote): Offer | null => {
    const from = at(first);
    const slashAt = at(last) + 1;
    if (hasLetter || !isSymbol(tokens[slashAt], '/')) return null;
    const end = divisorWithLetter(slashAt);
    return end === null ? null : bracketing(nameBefore(from), from, end);
  };

  // sin x/2
  const functionThenDivide = (argument: ArgumentNote): Offer | null => {
    const from = at(argument.first);
    const slashAt = at(argument.last) + 1;
    if (!isSymbol(tokens[slashAt], '/') || tokens[slashAt + 1]?.kind !== 'number') return null;
    if (numberArgumentThenDivideByLetter(argument) !== null) return null;
    return bracketing(nameBefore(from), from, lastSideBySide(slashAt + 1));
  };

  // ln 2sin x
  const numberArgumentThenFunction = ({ first, last, hasLetter }: ArgumentNote): Offer | null => {
    const next = tokens[at(last) + 1];
    const application = notes.applications.find((candidate: Span) => candidate.first === next);
    if (hasLetter || application === undefined) return null;
    return bracketing(nameBefore(at(first)), at(first), at(application.last));
  };

  // asin(bx + c)
  const inverseThatMayBeASlider = (index: number): Offer | null => {
    const name = tokens[index];
    if (name?.kind !== 'function' || !INVERSE_SPELLINGS_THAT_HIDE_A_SLIDER.has(source(index, index).toLowerCase())) return null;
    if (!isSymbol(tokens[index + 1], '(')) return null;
    const closer = partnerIndex(tokens, index + 1, 1);
    if (!tokens.slice(index + 1, closer).some((token) => token.kind === 'parameter')) return null;
    // After these, "a sin" would not stay together.
    const before = tokens[index - 1];
    if (before?.kind === 'function' || isSymbol(before, '^') || isSymbol(before, '/') || isSymbol(before, '_')) return null;
    const afterA = name.start + 1;
    return { fromIndex: index, toIndex: closer, replacement: `${text.slice(0, afterA)} ${text.slice(afterA)}` };
  };

  // sqrt 2x
  const rootOfNumberThenLetter = (index: number): Offer | null => {
    const root = tokens[index];
    const radicandAt = isSymbol(tokens[index + 1], '-') ? index + 2 : index + 1;
    const [radicand, letter] = tokens.slice(radicandAt, radicandAt + 2);
    const isSquareRoot = root?.kind === 'function' && root.word.type === 'root' && root.word.degree === 2;
    if (!isSquareRoot || radicand?.kind !== 'number' || !isLetter(letter)) return null;
    return bracketing(index, index + 1, lastSideBySide(radicandAt));
  };

  /** Whether the token is in an exponent, as the x of e^x2 is. */
  const isInPower = (index: number): boolean =>
    [...notes.powerEnds].some(([caret, last]) => index > at(caret) && index <= at(last));

  // x2 and (x + 1)2
  const powerThatLostItsSign = (index: number): Offer | null => {
    const [base, power, after] = tokens.slice(index, index + 3);
    const isClosingBracket = isSymbol(base, ')') && source(index, index) === ')';
    if (base === undefined || (base.kind !== 'variable' && !isClosingBracket)) return null;
    if (power?.kind !== 'number' || power.start !== base.end || !LOST_POWER.test(source(index + 1, index + 1))) return null;
    const from = isClosingBracket ? partnerIndex(tokens, index, -1) : index;
    // (3/4)2x is three quarters of 2x: a bracket of numbers has no power to lose.
    if (isClosingBracket && !tokens.slice(from, index).some(isUnknownLetter)) return null;
    // After "_" it is the base of a log, and a number with its own power is left as it is.
    if (isSymbol(tokens[from - 1], '_') || isSymbol(after, '^') || isInPower(index)) return null;
    return { fromIndex: from, toIndex: index + 1, replacement: `${text.slice(0, power.start)}^${text.slice(power.start)}` };
  };

  const firstOf = <Place>(places: readonly Place[], match: (place: Place) => Offer | null): Offer | null => {
    for (const place of places) {
      const offer = match(place);
      if (offer !== null) return offer;
    }
    return null;
  };
  const indexes = [...tokens.keys()];
  const bracketless = notes.functionArguments
    .filter((argument) => argument.isBracketless)
    .sort((earlier, later) => earlier.first.start - later.first.start);

  /** What the smallest product round the whole pattern means. */
  const readingOf = ({ fromIndex, toIndex }: Offer): string | null => {
    const around = notes.products
      .filter(({ first, last }) => at(first) <= fromIndex && at(last) >= toIndex)
      .sort((one, other) => (at(one.last) - at(one.first)) - (at(other.last) - at(other.first)));
    return around[0] === undefined ? null : describe(around[0].expr);
  };

  return [
    firstOf(indexes, numberOverNumberThenLetter),
    firstOf(indexes, powerThenLetter),
    firstOf(indexes, powerOfOneThenDivide),
    firstOf(bracketless, functionThenDivide),
    firstOf(bracketless, numberArgumentThenDivideByLetter),
    firstOf(bracketless, numberArgumentThenFunction),
    firstOf(indexes, inverseThatMayBeASlider),
    firstOf(indexes, rootOfNumberThenLetter),
    firstOf(indexes, powerThatLostItsSign),
  ]
    .filter((offer) => offer !== null)
    .sort((earlier, later) => earlier.fromIndex - later.fromIndex)
    .flatMap((offer) => {
      const reads = readingOf(offer);
      return reads === null ? [] : [{ reads, replacement: offer.replacement }];
    });
}
