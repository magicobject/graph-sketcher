// Cases from docs/spec/1-input-language.md that the acceptance tests do not reach.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { constantValue, parseStatement } from '../../src/core/parse.ts';
import type { ParseErrorCode } from '../../src/core/types.ts';
import { statementOf } from '../support/helpers.ts';

const SAME_MEANING: readonly (readonly [string, string])[] = [
  ['sin^-2 x', '(sin x)^-2'], ['sin^(-1) x', 'arcsin x'], ['cot^-1 x', 'arccot x'], ['CSC X', 'cosec x'], ['arccsc x', 'cosec^-1 x'],
  ['sin 2|x|', 'sin(2|x|)'], ['sin x|x|', 'sin(x)*abs(x)'], ['|sin x|', 'abs(sin(x))'], ['||x| - 1|', 'abs(abs(x) - 1)'], ['|2(x|x| + 1)|', 'abs(2*(x*abs(x) + 1))'],
  ['sin \u221ax', 'sin(sqrt(x))'], ['\u221ax^2', 'sqrt(x^2)'], ['\u221a(x)^2', '(sqrt(x))^2'], ['log_2x', 'log_2(x)'], ['log_(x+1) 8', 'log_(x + 1)(8)'],
  ['x\u00b7x', 'x*x'], ['x \u2013 1', 'x - 1'], ['.5x', '0.5*x'], ['e^x\u00b2', 'e^(x^2)'], ['THETA', '\u0398'], ['y = |x', 'y = |x|'],
  ['ln sin x cos x', 'ln(sin x) cos x'], ['ln 2f(x)', 'ln(2) f(x)'], ['exp sin x', 'e^(sin x)'], ['\u221asin x + 1', 'sqrt(sin x) + 1'], ['sin +x', 'sin x'],
  ['|\u03c0|x', 'abs(\u03c0)*x'], ['|a|x| - b|', 'abs(a*abs(x) - b)'], ['x\u2070 + x\u00b9\u2070', 'x^0 + x^10'], ['cosh\u207b\u00b9 x', 'arcosh x'], ['x =< 2', 'x <= 2'],
  // A modulus straight after a value does not start with a sign, but one that is not after a value may.
  ['x|-x|', 'x*abs(-x)'], ['|-x|x', 'abs(-x)*x'], ['log_2|-x|', 'log_2(abs(-x))'], ['|2|+x| - 1|', 'abs(2*abs(x) - 1)'],
  ['\u221a-(x + 1)', 'sqrt(-(x + 1))'], ['\u221b-x', 'cbrt(-x)'], ['\u221a+x', 'sqrt(x)'], ['\u221a-sin x', 'sqrt(-sin x)'], ['\u221a-|x|', 'sqrt(-abs(x))'],
  ['y = g"(x)', "y = g''(x)"],
  // Nine bars are too many to choose between: a bar straight after a value closes.
  ['|2|x| - 3| + |x| + |x| + |x|x', 'abs(2)*x*abs(-3) + abs(x) + abs(x) + abs(x)*x'],
];
for (const [typed, meaning] of SAME_MEANING) {
  test(`"${typed}" means "${meaning}"`, () => assert.deepEqual(statementOf(typed), statementOf(meaning)));
}

const MISTAKES: readonly (readonly [string, ParseErrorCode, number, number])[] = [
  ['   ', 'empty', 0, 0], ['y =', 'missing-value', 3, 3], ['= 2', 'missing-value', 0, 0], ['sin', 'missing-value', 3, 3],
  ['ln 2 +', 'missing-value', 6, 6], ['\u221a--x', 'missing-value', 1, 2], ['\u221a-', 'missing-value', 1, 2], ['f + 1', 'missing-value', 2, 3],
  ['1.2.3', 'unknown-symbol', 3, 4], ['x, 2', 'unknown-symbol', 1, 2], ['x_1', 'unknown-symbol', 1, 2], ["x' + 1", 'unknown-symbol', 1, 2],
  ['(1, 2, 3)', 'unknown-symbol', 5, 6], ['y = \ud83d\ude00', 'unknown-symbol', 4, 6],
  ['y > x > 1', 'unsupported-form', 6, 7], ['y = r', 'unsupported-form', 4, 5], ['r = x', 'mixed-variables', 4, 5], ['\u03b8 = x', 'mixed-variables', 4, 5],
  ['(x, 2)', 'unsupported-form', 1, 2], ['(t, x)', 'mixed-variables', 4, 5], ['x = t', 'mixed-variables', 4, 5],
  ['y = x for', 'bad-domain', 6, 9], ['y = x for t > 0', 'bad-domain', 10, 15], ['y = x for 0 < x > 2', 'bad-domain', 10, 19],
  ['x^2 + y^2 = 1 for x > 0', 'bad-domain', 14, 23], ['y = x for x > a', 'bad-domain', 10, 15],
  ['r < 2', 'unsupported-form', 0, 1], ['\u03b8 = r', 'unsupported-form', 4, 5], ['(r, 2)', 'unsupported-form', 1, 2], ['a(x) = 2', 'unsupported-form', 0, 4],
  ['g(x + 1) = x', 'unsupported-form', 0, 8], ['y = gf(x) + 1', 'unsupported-form', 4, 9], ['y = f\u00b2(x)', 'unsupported-form', 4, 9], ['f\u207b\u00b9(x)', 'unsupported-form', 0, 6],
  ['dy/dx', 'unsupported-form', 0, 5], ['d^2y/dx^2 = 2', 'unsupported-form', 0, 9], ['y = 2 + d^2y/dx^2', 'unsupported-form', 8, 17], ['d/dx x^2', 'unsupported-form', 0, 4],
  ['y = x for x > dy/dx', 'unsupported-form', 14, 19], ['y = f^0(x)', 'unsupported-form', 4, 10], ['x"', 'unknown-symbol', 1, 2], ['d\u00b2y/dx\u00b2 = x', 'unsupported-form', 0, 7],
  ['f(x) = y', 'unsupported-form', 7, 8], ['f(x) = 2x + t', 'unsupported-form', 12, 13], ['g(x) = sin \u03b8', 'unsupported-form', 11, 12], ['sin t', 'unsupported-form', 0, 5], ['x = 2t', 'mixed-variables', 5, 6], ['2 = 3', 'unsupported-form', 0, 5], ['1 > 2', 'unsupported-form', 0, 5],
  ['y = 2 3', 'unsupported-form', 4, 7], ['sin 2 3', 'unsupported-form', 4, 7], ['y = 2x < 3', 'unsupported-form', 7, 8], ['x = 2, y = 3', 'two-equals', 9, 10], ['y = sin t, x = cos t', 'unsupported-form', 0, 20],
  ['y = t', 'mixed-variables', 4, 5], ['(t, \u03b8)', 'mixed-variables', 4, 5], ['y = x +  |', 'missing-value', 10, 10],
];
for (const [typed, code, start, end] of MISTAKES) {
  test(`"${typed}" is refused as ${code}`, () => {
    const result = parseStatement(typed);
    assert.ok(!result.ok, typed);
    assert.deepEqual([result.code, result.range], [code, { start, end }]);
    assert.match(result.message, /^[A-Z].*[.?]$/);
  });
}

test('the message names what was typed, and only letters that are in the line', () => {
  const MESSAGES: readonly (readonly [string, string])[] = [
    ['y = Blob', 'I don\'t know the word "Blob".'],
    ['r = x', "I can't mix x with r. Use x and y, or t, or r and \u03b8."],
    ['y = t', "I can't mix t with y. Use x and y, or t, or r and \u03b8."],
    ['x = cos t', "I can't mix t with x. Use x and y, or t, or r and \u03b8."],
    ['\u03b8 = x', "I can't mix x with \u03b8. Use x and y, or t, or r and \u03b8."],
    ['y = fg(x)', 'Write fg(x) as f(g(x)).'],
    ['y = g^2(x)', 'Write g\u00b2(x) as g(g(x)).'],
    ['y = f^-1(x)', 'To see the inverse of f, use the Inverse tool.'],
    ['y = g^-2(x)', "I can't read this power of g. Write g(g(x)) for g twice."],
    ['g(2) = 1', 'On the left, g can only be g(x). Try g(x) = ...'],
    ['a = 3', 'Use the slider to set a.'],
    ['d^2y/dx^2 = x', "I can't draw from dy/dx. Type y = ..., then use the Gradient tool."],
    ['f(x) = y', 'After f(x) = use only x.'],
    ['G(x) = t', 'After g(x) = use only x.'],
    ['2 = 3', 'There is no x or y here to draw.'],
    ['1 000', 'Take out the space, or put \u00d7 between the numbers.'],
    ['(\u03b8, 2)', 'A pair needs numbers, or t. Try (2, 3) or (t, t^2).'],
  ];
  for (const [typed, message] of MESSAGES) {
    const result = parseStatement(typed);
    assert.ok(!result.ok, typed);
    assert.equal(result.message, message, typed);
  }
});

test('60 levels of nesting are allowed, and 61 are too long', () => {
  for (const nested of [(depth: number) => `${'('.repeat(depth)}x`, (depth: number) => `${'-'.repeat(depth)}x`]) {
    assert.ok(parseStatement(nested(60)).ok);
    const tooDeep = parseStatement(nested(61));
    assert.ok(!tooDeep.ok && tooDeep.code === 'too-long');
  }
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
  ['1/2x 3', ['1/(2x 3)']], ['1/2x^sin x', ['1/(2x^sin x)']], ['sin(1/2x)', []], ['|1/2x|', ['|1/(2x)|']], ['a^2x', ['a^(2x)']], ['2^kx^2', ['2^(kx^2)']],
  ['ln 1/(x + 1)', ['ln(1/(x + 1))']], ['sin 1/2', ['sin(1/2)']], ['sin 60 cos x', ['sin(60 cos x)']], ['ln sin x/2', ['ln sin(x/2)']],
  ['asinh(ax)', ['a sinh(ax)']], ['arcsin(ax)', []], ['asin(2x)', []], ['1/asin(bx)', []], ['sec 1/x', ['sec(1/x)']], ['\u221a-x/2', ['\u221a(-x/2)']], ['\u221a-2x', ['\u221a(-2x)']],
  ['ln 1/2\u221ax', ['ln(1/2\u221ax)']], ['ln 1/\u221ax^2a', ['ln(1/\u221ax^2a)']], ['ln 1/2(x + 1)', ['ln(1/2(x + 1))']], ['ln 1/2^x', ['ln(1/2^x)']],
  ['ln 1/sin(x)^2', ['ln(1/sin(x)^2)']], ['ln 1/|x|^2', ['ln(1/|x|^2)']], ['ln 1/x sin x', ['ln(1/x) sin x']], ['ln 1/\u221a2', []], ['ln 1/-x', []], ['x^1/2\u03c0x', ['x^(1/2)\u03c0x']], ['x^1/2x', ['x^(1/2)x']], ['x^-1/2x', ['x^(-1/2)x']], ['x^1/2^2', ['x^(1/2^2)']],
  // With the bracket added these would be longer than 200 characters, or nested too deeply, so nothing is offered.
  [`1/2x${' + x'.repeat(49)}`, []], [`${'('.repeat(60)}1/2x`, []],
  ['ln|x|/2', []], ['sin(x)/2', []], ['x^2x', []], ['e\u00b2x', []], ['x^-1/2', ['x^(-1/2)']],
  // A letter or a closing bracket, then a whole number: a power that lost its "^".
  ['x2 + 3', ['x^2 + 3']], ['3x2', ['3x^2']], ['(x + 1)2', ['(x + 1)^2']], ['x^2 + y2 = 9', ['x^2 + y^2 = 9']], ['r = \u03b82', ['r = \u03b8^2']], ['(t2, t)', ['(t^2, t)']],
  ['sin x2', ['sin x^2']], ['x10', ['x^10']], ['x99', ['x^99']], ['y = x2y', ['y = x^2y']], ['1/x2', ['1/x^2']], ['f(x)2', ['f(x)^2']], ['x2 + x3', ['x^2 + x3']], ['1/2x2', ['1/(2x2)', '1/2x^2']],
  ['x2.5', []], ['x2.', []], ['x 2', []], ['x*2', []], ['x^22', []], ['e^x2', []], ['x^(x2)', []], ['x^-x2', []], ['x^(2x)2', []], ['x2^3', []], ['x2\u00b2', []], ['x\u00b22', []],
  ['2x', []], ['x1', []], ['x0', []], ['x02', []], ['x100', []], ['|x|2', []], ['a2', []], ['\u03c02', []], ['[x + 1]2', []], ['log_x2', []], ['log_(x)2x', []],
  // A bracket of numbers has no power to lose.
  ['(3/4)2x', []], ['10(2)5', []], ['(2\u03c0)2', []], ['f(2)3 + x', []], ['(a + 1)2', ['(a + 1)^2']], ['((x) + 1)2', ['((x) + 1)^2']],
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
  assert.deepEqual(['1/2x', 'e^-2x', 'x^1/2', '(x+1)^1/2', 'sin x/2', 'sqrt 2x'].map(readingOf), ['(1/2)x', '(e^-2)x', '(x^1)/2', '((x + 1)^1)/2', 'sin(x)/2', '(\u221a2)x']);
  assert.deepEqual(['x2 + 3', '3x2', '(x + 1)2', 'sin x2'].map(readingOf), ['x \u00d7 2', '3x \u00d7 2', '(x + 1) \u00d7 2', 'sin(x \u00d7 2)']);
});

test('constant values may use functions, and a value that does not exist is null', () => {
  assert.equal(constantValue('sqrt 4'), 2);
  assert.equal(constantValue('\u221b-8'), -2);
  assert.equal(constantValue('\u221b(-8)'), -2);
  assert.equal(constantValue('log 1000'), 3);
  for (const typed of ['sqrt(-1)', 'tan(pi/2)', '1/(1/0)', 'atan(1/0)', '9^9^9', 'f(1)', '3 for x > 1', '1'.repeat(201)]) assert.equal(constantValue(typed), null, typed);
});

/** True if "part" is "whole" or one of the trees inside it. */
function containsTree(whole: unknown, part: unknown): boolean {
  if (typeof whole !== 'object' || whole === null) return false;
  return isDeepStrictEqual(whole, part) || Object.values(whole).some((inner) => containsTree(inner, part));
}

const BEFORE = ['', 'a ', 'y = ', '-', '3/', '2*3/', 'x + ', 'x^', 'e^', '1 - 2x ', '|', 'sin ', 'ln ', '\u221a', '(', 'y > '];
const AFTER = ['', ' + 1', 'x', '^2', '/3', ')', '|', ' for x > 0'];
const PATTERNS = [
  '1/2x', '1/2x^2', '1/2\u03c0x', 'e^2x', 'e^-2x', 'e^kx', '2^3x', 'a^2x', 'x^1/2', 'x^-1/2', '(x+1)^1/2', 'sin x/2', 'sin x/2\u03c0', 'sin^2 x/3', 'log_2 x/4', 'ln 1/x',
  'sin 1/2x', 'ln 1/\u221ax', 'ln 1/|x|', 'ln 1/sin x', 'sin 1/2f(x)', '\u221a-2x', 'ln 2sin x', 'sin 60 cos x', 'asin(bx + c)', 'atanh(kx)', 'sqrt 2x', '\u221a2\u03c0x', 'x2', '3x2', '(x + 1)2', 'x10', 'x2k',
];

test('every suggestion, wherever its pattern is typed, reads truly and offers a line that can be read', () => {
  let offers = 0;
  for (const before of BEFORE) for (const pattern of PATTERNS) for (const after of AFTER) {
    const typed = `${before}${pattern}${after}`;
    const result = parseStatement(typed);
    if (!result.ok) continue;
    for (const { reads, replacement } of result.suggestions) {
      offers += 1;
      const about = `"${typed}" reads "${reads}" and offers "${replacement}"`;
      // What it says was read is part of the tree of what was typed, and what a tap puts in the box can be read.
      const reading = parseStatement(reads);
      assert.ok(reading.ok && reading.statement.kind !== 'point', about);
      const body = reading.statement.kind === 'cartesian' || reading.statement.kind === 'polar' ? reading.statement.body : null;
      assert.ok(body !== null && containsTree(result.statement, body), about);
      assert.ok(parseStatement(replacement).ok, about);
    }
  }
  assert.ok(offers > 1000, `only ${offers} offers`);
});

/** The new bracket is a part of its own in the tree, not split between its neighbours. */
test('the bracket of a replacement holds together wherever it is typed', () => {
  const BRACKETED: readonly (readonly [string, string, string])[] = [
    ['1/2x', '1/(2x)', '2x'], ['e^2x', 'e^(2x)', '2x'], ['x^-1/2', 'x^(-1/2)', '-1/2'], ['sin x/2', 'sin(x/2)', 'x/2'], ['ln 1/x', 'ln(1/x)', '1/x'],
    ['sin 1/2x', 'sin(1/2x)', '1/2x'], ['ln 2sin x', 'ln(2sin x)', '2sin x'], ['sqrt 2x', 'sqrt(2x)', '2x'], ['\u221a2\u03c0x', '\u221a(2\u03c0x)', '2\u03c0x'],
  ];
  for (const before of BEFORE) for (const [pattern, fixed, inside] of BRACKETED) for (const after of AFTER) {
    const result = parseStatement(`${before}${pattern}${after}`);
    if (!result.ok) continue;
    const offer = result.suggestions.find(({ replacement }) => replacement.startsWith(`${before}${fixed}`));
    if (offer === undefined) continue;
    const part = statementOf(`y = ${inside}`);
    assert.ok(part.kind === 'cartesian');
    // A number, constant or letter typed straight after joins the bracket, and a power goes with the last of them.
    if (after !== 'x' && after !== '^2') assert.ok(containsTree(statementOf(offer.replacement), part.body), `${before}${pattern}${after} offers ${offer.replacement}`);
  }
});

test('a reading never runs letters together into another word', () => {
  for (const [typed, reads] of [['a sin x/2', '(a sin(x))/2'], ['e x p 1/2x', '(ex p)(1/2)x']] as const) {
    const result = parseStatement(typed);
    assert.ok(result.ok, typed);
    const reading = parseStatement(result.suggestions[0]?.reads ?? '');
    assert.ok(reading.ok, `${typed} reads ${result.suggestions[0]?.reads}`);
    assert.deepEqual(reading.statement, result.statement, `${typed} reads ${result.suggestions[0]?.reads}, expected ${reads}`);
  }
});
