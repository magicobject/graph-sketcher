// Cases from docs/spec/1-input-language.md that the acceptance tests do not reach.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { constantValue, parseStatement } from '../../src/core/parse.ts';
import type { ParseErrorCode } from '../../src/core/types.ts';
import { statementOf } from '../support/helpers.ts';

const SAME_MEANING: readonly (readonly [string, string])[] = [
  ['sin^-2 x', '(sin x)^-2'], ['sin^(-1) x', 'arcsin x'], ['cot^-1 x', 'arccot x'], ['CSC X', 'cosec x'], ['arccsc x', 'cosec^-1 x'],
  ['sin 2|x|', 'sin(2|x|)'], ['sin x|x|', 'sin(x)*abs(x)'], ['|sin x|', 'abs(sin(x))'], ['||x| - 1|', 'abs(abs(x) - 1)'], ['|2(x|x| + 1)|', 'abs(2*(x*abs(x) + 1))'],
  ['sin \u221ax', 'sin(sqrt(x))'], ['\u221ax^2', 'sqrt(x^2)'], ['\u221a(x)^2', '(sqrt(x))^2'], ['log_2x', 'log_2(x)'], ['log_(x+1) 8', 'log_(x + 1)(8)'],
  ['x\u00b7x', 'x*x'], ['x \u2013 1', 'x - 1'], ['.5x', '0.5*x'], ['e^x\u00b2', 'e^(x^2)'], ['THETA', '\u0398'], ['y = |x', 'y = |x|'],
];
for (const [typed, meaning] of SAME_MEANING) {
  test(`"${typed}" means "${meaning}"`, () => assert.deepEqual(statementOf(typed), statementOf(meaning)));
}

const MISTAKES: readonly (readonly [string, ParseErrorCode, number, number])[] = [
  ['   ', 'empty', 0, 0], ['y =', 'missing-value', 3, 3], ['= 2', 'missing-value', 0, 0], ['sin', 'missing-value', 3, 3],
  ['ln sin x', 'missing-value', 3, 6], ['\u221a-x', 'missing-value', 1, 2], ['f + 1', 'missing-value', 2, 3],
  ['1.2.3', 'unknown-symbol', 3, 4], ['x, 2', 'unknown-symbol', 1, 2], ['x_1', 'unknown-symbol', 1, 2], ["x' + 1", 'unknown-symbol', 1, 2],
  ['(1, 2, 3)', 'unknown-symbol', 5, 6], ['y = \ud83d\ude00', 'unknown-symbol', 4, 6],
  ['y > x > 1', 'two-equals', 6, 7], ['y = r', 'mixed-variables', 4, 5], ['r = x', 'mixed-variables', 4, 5], ['\u03b8 = x', 'mixed-variables', 4, 5],
  ['(x, 2)', 'mixed-variables', 1, 2], ['(t, x)', 'mixed-variables', 4, 5], ['x = t', 'mixed-variables', 4, 5],
  ['y = x for', 'bad-domain', 6, 9], ['y = x for t > 0', 'bad-domain', 10, 15], ['y = x for 0 < x > 2', 'bad-domain', 10, 19],
  ['x^2 + y^2 = 1 for x > 0', 'bad-domain', 14, 23], ['y = x for x > a', 'bad-domain', 10, 15],
];
for (const [typed, code, start, end] of MISTAKES) {
  test(`"${typed}" is refused as ${code}`, () => {
    const result = parseStatement(typed);
    assert.ok(!result.ok, typed);
    assert.deepEqual([result.code, result.range], [code, { start, end }]);
    assert.match(result.message, /^[A-Z].*[.?]$/);
  });
}

test('the message names what was typed', () => {
  const word = parseStatement('y = Blob');
  assert.ok(!word.ok);
  assert.equal(word.message, 'I don\'t know the word "Blob".');
  const mixed = parseStatement('r = x');
  assert.ok(!mixed.ok);
  assert.equal(mixed.message, "I can't mix x with \u03b8. Use x and y, or t, or r and \u03b8.");
});

test('nesting deeper than 60 is too long, and 60 is not', () => {
  const nested = (depth: number): string => `${'('.repeat(depth)}x`;
  assert.ok(parseStatement(nested(59)).ok);
  const tooDeep = parseStatement(nested(60));
  assert.ok(!tooDeep.ok && tooDeep.code === 'too-long');
});

test('nothing typed makes the parser throw', () => {
  const pieces = ['x', 'y', 't', 'r', 'f', "'", '(', ')', '|', '^', '-', '+', '/', ',', '_', '=', '<', ' for ', 'sin', 'log', '\u221a', '2', '.', '\u00b2', '\u03b8', '?'];
  for (const first of pieces) for (const second of pieces) for (const third of pieces) {
    assert.doesNotThrow(() => parseStatement(first + second + third), first + second + third);
    assert.doesNotThrow(() => parseStatement(`y = ${first}${second} for ${third}`));
  }
  for (const piece of pieces) assert.doesNotThrow(() => parseStatement(piece.repeat(200).slice(0, 200)), piece);
});

test('a domain may be written either way round, for y or t', () => {
  const sideways = statementOf('x = y^2 for 3 >= y > -1');
  assert.ok(sideways.kind === 'sideways');
  assert.deepEqual(sideways.domain, { from: -1, to: 3, includesFrom: false, includesTo: true });
  const parametric = statementOf('(cos t, sin t) for 1 < t');
  assert.ok(parametric.kind === 'parametric');
  assert.deepEqual(parametric.domain, { from: 1, to: Infinity, includesFrom: false, includesTo: false });
});

const SUGGESTIONS: readonly (readonly [string, readonly string[]])[] = [
  ['y = e^2x + 1', ['y = e^(2x) + 1']], ['1/2x^2', ['1/(2x^2)']], ['\u221a2x', ['\u221a(2x)']], ['y = sin^2 x/2', ['y = sin^2(x/2)']],
  ['log_2 x/4', ['log_2(x/4)']], ['1/2x + e^2x', ['1/(2x) + e^2x', '1/2x + e^(2x)']], ['1/2x + 1/3x', ['1/(2x) + 1/3x']],
  ['ln|x|/2', []], ['sin(x)/2', []], ['x^2x', []], ['e\u00b2x', []], ['x^-1/2', []],
];
for (const [typed, replacements] of SUGGESTIONS) {
  test(`"${typed}" offers ${JSON.stringify(replacements)}`, () => {
    const result = parseStatement(typed);
    assert.ok(result.ok);
    assert.deepEqual(result.suggestions.map((suggestion) => suggestion.replacement), replacements);
  });
}

test('a suggestion says what was read', () => {
  const readingOf = (typed: string): string | undefined => {
    const result = parseStatement(typed);
    assert.ok(result.ok);
    return result.suggestions[0]?.reads;
  };
  assert.deepEqual(['1/2x', 'e^-2x', 'x^1/2', '(x+1)^1/2', 'sin x/2', 'sqrt 2x'].map(readingOf), ['(1/2)x', '(e^-2)x', '(x^1)/2', '((x+1)^1)/2', 'sin(x)/2', '(\u221a2)x']);
});

test('constant values may use functions, and a value that does not exist is null', () => {
  assert.equal(constantValue('sqrt 4'), 2);
  assert.equal(constantValue('\u221b-8'), null);
  assert.equal(constantValue('\u221b(-8)'), -2);
  assert.equal(constantValue('log 1000'), 3);
  for (const typed of ['sqrt(-1)', 'tan(pi/2)', '1/(1/0)', 'atan(1/0)', '9^9^9', 'f(1)', '3 for x > 1', '1'.repeat(201)]) assert.equal(constantValue(typed), null, typed);
});
