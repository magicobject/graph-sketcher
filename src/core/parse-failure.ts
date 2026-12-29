// Every refusal the parser can give, with the words the student sees (spec 1.6).
import type { CurveName, ParseErrorCode, TextRange, VariableName } from './types.ts';

/** Thrown inside the parser only: parseStatement and constantValue turn it into their result. */
export class ParseFailure extends Error {
  readonly code: ParseErrorCode;
  readonly range: TextRange;
  constructor(code: ParseErrorCode, range: TextRange, message: string) {
    super(message);
    this.code = code;
    this.range = range;
  }
}

const failureWith = (code: ParseErrorCode, message: string) => (range: TextRange): ParseFailure => new ParseFailure(code, range, message);

export const emptyLine = failureWith('empty', 'Type an equation, such as y = x^2 - 4.');
export const missingValue = failureWith('missing-value', 'Something is missing here.');
export const extraBracket = failureWith('extra-bracket', 'This bracket has no partner.');
export const twoEquals = failureWith('two-equals', 'There are two equals signs. Use one.');
export const missingEquals = failureWith('missing-equals', 'This has x and y but no equals sign.');
export const tooLong = failureWith('too-long', 'This is too long for me.');
export const unknownWord = (word: string, range: TextRange): ParseFailure => new ParseFailure('unknown-word', range, `I don't know the word "${word}".`);
export const unknownSymbol = (symbol: string, range: TextRange): ParseFailure => new ParseFailure('unknown-symbol', range, `I don't know the symbol "${symbol}".`);

export const unreadableDomain = failureWith('bad-domain', 'This range is empty or I can\'t read it. Try 0 <= x < 3.');
export const domainNotAllowed = failureWith('bad-domain', 'I can only limit y = ..., x = ..., r = ... and (..., ...) curves.');
export const lettersInDomain = failureWith('bad-domain', 'Use numbers here, not letters.');

export const notACurveName = failureWith('unsupported-form', 'Only f and g can be functions here. Try f(x) = ...');
export const onlyOfX = (name: CurveName, range: TextRange): ParseFailure =>
  new ParseFailure('unsupported-form', range, `On the left, ${name} can only be ${name}(x). Try ${name}(x) = ...`);
export const onlyXInDefinition = (name: CurveName, range: TextRange): ParseFailure =>
  new ParseFailure('unsupported-form', range, `After ${name}(x) = use only x.`);
export const gradientNotation = failureWith('unsupported-form', 'I can\'t draw from dy/dx. Type y = ..., then use the Gradient tool.');
export const functionsSideBySide = (outer: CurveName, inner: CurveName, range: TextRange): ParseFailure =>
  new ParseFailure('unsupported-form', range, `Write ${outer}${inner}(x) as ${outer}(${inner}(x)).`);
export const functionSquared = (name: CurveName, range: TextRange): ParseFailure =>
  new ParseFailure('unsupported-form', range, `Write ${name}\u00b2(x) as ${name}(${name}(x)).`);
export const functionPower = (name: CurveName, range: TextRange): ParseFailure =>
  new ParseFailure('unsupported-form', range, `I can't read this power of ${name}. Write ${name}(${name}(x)) for ${name} twice.`);
export const inverseOfFunction = (name: CurveName, range: TextRange): ParseFailure =>
  new ParseFailure('unsupported-form', range, `To see the inverse of ${name}, use the Inverse tool.`);
export const polarForm = failureWith('unsupported-form', 'Write polar curves as r = ..., such as r = sqrt(cos 2\u03b8).');
export const curveInT = failureWith('unsupported-form', 'Write curves in t as a pair, such as (cos t, sin t).');
export const equationsInT = failureWith('unsupported-form', 'Write it as a pair: (cos t, sin t).');
export const lettersInPair = failureWith('unsupported-form', 'A pair needs numbers, or t. Try (2, 3) or (t, t^2).');
export const twoSigns = failureWith('unsupported-form', 'There are two signs here. To limit a curve, write y = x^2 for 1 < x < 3.');
export const settingSlider = (name: string, range: TextRange): ParseFailure =>
  new ParseFailure('unsupported-form', range, `Use the slider to set ${name}.`);
export const nothingToDraw = failureWith('unsupported-form', 'There is no x or y here to draw.');
export const spacedNumbers = failureWith('unsupported-form', 'Take out the space, or put \u00d7 between the numbers.');

export const writtenLetter = (name: VariableName | 'r'): string => (name === 'theta' ? '\u03b8' : name);

export const mixedVariables = (name: VariableName | 'r', partner: VariableName | 'r', range: TextRange): ParseFailure =>
  new ParseFailure(
    'mixed-variables', range,
    `I can't mix ${writtenLetter(name)} with ${writtenLetter(partner)}. Use x and y, or t, or r and \u03b8.`,
  );
