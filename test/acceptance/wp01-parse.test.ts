import assert from 'node:assert/strict';
import { constantValue, parseStatement } from '../../src/core/parse.ts';
import type { ParseErrorCode, Statement } from '../../src/core/types.ts';
import { packageTest } from '../support/package-test.ts';
import { statementOf } from '../support/helpers.ts';

const SAME_MEANING: readonly (readonly [string, string])[] = [
  ['x^2', 'y = x^2'], ['Y=2X+3', 'y = 2x + 3'], ['2x', '2*x'], ['2 × x', '2*x'], ['x ÷ 2', 'x/2'], ['x − 1', 'x - 1'],
  ['x²', 'x^2'], ['x³ + 1', 'x^3 + 1'], ['2x^2', '2*(x^2)'], ['-x^2', '-(x^2)'], ['2^3^x', '2^(3^x)'], ['e^-x', 'e^(-x)'],
  ['1/2x', '(1/2)*x'], ['e^2x', '(e^2)*x'], ['x^1/2', '(x^1)/2'], ['x(x+1)', 'x*(x+1)'], ['(x+1)(x-2)', '(x+1)*(x-2)'],
  ['sin 2x', 'sin(2x)'], ['sin 2x + 1', 'sin(2x) + 1'], ['sin x cos x', 'sin(x)*cos(x)'], ['sin x/2', 'sin(x)/2'], ['sin x^2', 'sin(x^2)'],
  ['sin^2 x', '(sin(x))^2'], ['sin(x)^2', '(sin(x))^2'], ['sin -x', 'sin(-x)'], ['sin 2πx', 'sin(2*π*x)'], ['sin x(x+1)', 'sin(x)*(x+1)'], ['sin 2(x+30)', 'sin(2*(x+30))'],
  ['sin^-1 x', 'arcsin(x)'], ['asin x', 'arcsin(x)'], ['sinh^-1 x', 'arsinh(x)'], ['arcsinh x', 'arsinh(x)'], ['csc x', 'cosec(x)'],
  ['x sin x', 'x*sin(x)'], ['xsin x', 'x*sin(x)'], ['2sin(x)', '2*sin(x)'], ['ln 2x', 'ln(2x)'], ['log x', 'log_10(x)'], ['log_2 x', 'log_2(x)'],
  ['√x', 'sqrt(x)'], ['sqrt 2x', 'sqrt(2)*x'], ['∛x', 'cbrt(x)'], ['|x - 2|', 'abs(x - 2)'], ['2|x|', '2*abs(x)'], ['ln|x|', 'ln(abs(x))'], ['e^|x|', 'e^(abs(x))'], ['√|x|', 'sqrt(abs(x))'], ['exp(2x)', 'e^(2x)'], ['|x||x + 1|', 'abs(x)*abs(x + 1)'],
  ['pi x', 'π*x'], ['r = 1 + cos theta', 'r = 1 + cos(θ)'], ['1 + cos θ', 'r = 1 + cos(θ)'], ['2(x + 1', '2(x + 1)'],
  // Added after the first review (spec 1.2 and 1.4).
  ['ln sin x', 'ln(sin(x))'], ['ln -sin x', 'ln(-sin(x))'], ['ln f(x)', 'ln(f(x))'], ['√sin x', 'sqrt(sin(x))'], ['√f(x)', 'sqrt(f(x))'],
  ['sin 60 cos x + cos 60 sin x', 'sin(60)*cos(x) + cos(60)*sin(x)'], ['y = +3x', 'y = 3x'], ['x^+2', 'x^2'],
  ['|2|x| - 3|', 'abs(2*abs(x) - 3)'], ['|x^2 - 2|x| - 3|', 'abs(x^2 - 2*abs(x) - 3)'], ['|3|x| + 2|', 'abs(3*abs(x) + 2)'], ['|5 - 2|x||', 'abs(5 - 2*abs(x))'],
  ['|x + 2|x||', 'abs(x + 2*abs(x))'], ['|3|x', 'abs(3)*x'], ['|2||x|', 'abs(2)*abs(x)'], ['|2|x| - 3', 'abs(2*abs(x) - 3)'],
  // Added after the second review.
  ['|a|x| - b|', 'abs(a*abs(x) - b)'], ['|m|x| + c|', 'abs(m*abs(x) + c)'], ['|ax^2|x| - b|', 'abs(a*x^2*abs(x) - b)'], ['|x|x| - x|', 'abs(x*abs(x) - x)'],
  ['|x|x - a| - b|', 'abs(x*abs(x - a) - b)'], ['|x|x - 2| - x|', 'abs(x*abs(x - 2) - x)'], ['|a|x| - b', 'abs(a*abs(x) - b)'], ['|x||-x|', 'abs(x)*abs(-x)'],
  ['√-x', 'sqrt(-x)'], ['-√-x', '-sqrt(-x)'], ['√-x + 2', 'sqrt(-x) + 2'], ['sqrt -x', 'sqrt(-x)'], ['f"(x)', "f''(x)"],
  ["f’(x)", "f'(x)"], ["f″(x)", "f''(x)"], ['x⁴', 'x^4'], ['x⁻¹', 'x^-1'], ['sin⁻¹ x', 'arcsin(x)'], ['[x + 1]^2', '(x + 1)^2'], ['y => 2x', 'y >= 2x'],
];

for (const [typed, meaning] of SAME_MEANING) {
  packageTest('WP1', `"${typed}" means "${meaning}"`, () => assert.deepEqual(statementOf(typed), statementOf(meaning)));
}

const KINDS: readonly (readonly [string, Statement['kind']])[] = [
  ['y = 2x + 3', 'cartesian'], ['y = 4', 'cartesian'], ['f(x) = x^2', 'cartesian'], ['x = 3', 'sideways'], ['x = y^2', 'sideways'],
  ['r = 2', 'polar'], ['r = θ', 'polar'], ['θ = π/3', 'polar-line'], ['(cos t, sin t)', 'parametric'], ['(t^2, 2t)', 'parametric'], ['(2, 3)', 'point'],
  ['x^2 + y^2 = 25', 'implicit'], ['y^2 = 4x', 'implicit'], ['x + y = 4', 'implicit'], ['y > 2x + 1', 'region'], ['x + y <= 4', 'region'], ['x ≥ 2', 'region'],
];

for (const [typed, kind] of KINDS) {
  packageTest('WP1', `"${typed}" is ${kind}`, () => assert.equal(statementOf(typed).kind, kind));
}

packageTest('WP1', 'a precise tree for 2x + 3', () => {
  assert.deepEqual(statementOf('y = 2x + 3'), {
    kind: 'cartesian', name: null, domain: null,
    body: {
      kind: 'binary', operator: 'add',
      left: { kind: 'binary', operator: 'multiply', left: { kind: 'number', value: 2 }, right: { kind: 'variable', name: 'x' } },
      right: { kind: 'number', value: 3 },
    },
  });
});

packageTest('WP1', 'names and references', () => {
  const named = statementOf('f(x) = x^2');
  assert.ok(named.kind === 'cartesian' && named.name === 'f');
  const gradient = statementOf("y = f'(x)");
  assert.ok(gradient.kind === 'cartesian' && gradient.body.kind === 'reference');
  assert.equal(gradient.body.derivativeOrder, 1);
  const moved = statementOf('y = g(x + 2)');
  assert.ok(moved.kind === 'cartesian' && moved.body.kind === 'reference' && moved.body.argument.kind === 'binary');
});

packageTest('WP1', 'a domain after "for"', () => {
  const both = statementOf('y = x^2 for 0 <= x < 3');
  assert.ok(both.kind === 'cartesian');
  assert.deepEqual(both.domain, { from: 0, to: 3, includesFrom: true, includesTo: false });
  const oneSided = statementOf('y = x^2 for x > 1');
  assert.ok(oneSided.kind === 'cartesian');
  assert.deepEqual(oneSided.domain, { from: 1, to: Infinity, includesFrom: false, includesTo: false });
  const angle = statementOf('r = 2 for 0 <= θ <= 2π');
  assert.ok(angle.kind === 'polar' && angle.domain !== null);
  assert.equal(angle.domain.to, 2 * Math.PI);
});

const MISTAKES: readonly (readonly [string, ParseErrorCode, number, number])[] = [
  ['', 'empty', 0, 0], ['y = 2x +', 'missing-value', 8, 8], ['y = blob', 'unknown-word', 4, 8], ['y = x & 2', 'unknown-symbol', 6, 7],
  ['y = 2x)', 'extra-bracket', 6, 7], ['y = x = 2', 'two-equals', 6, 7], ['y = x + t', 'mixed-variables', 8, 9],
  ['h(x) = x^2', 'unsupported-form', 0, 4], ["f'(x) = 2x", 'unsupported-form', 0, 5], ['f(2) = 3', 'unsupported-form', 0, 4], ['dy/dx = 2x', 'unsupported-form', 0, 5],
  ['y = fg(x)', 'unsupported-form', 4, 9], ['y = f^-1(x)', 'unsupported-form', 4, 11], ['r^2 = cos 2θ', 'unsupported-form', 0, 3], ['(x, x^2)', 'unsupported-form', 1, 2],
  ['y = d/dx(x^2)', 'unsupported-form', 4, 8], ['y = dy/dx', 'unsupported-form', 4, 9], ['f^3(x)', 'unsupported-form', 0, 6],
  ['a = 3', 'unsupported-form', 0, 1], ['y = 1 000x', 'unsupported-form', 4, 9],
  ['x + y', 'missing-equals', 5, 5], ['y = x^2 for 3 < x < 1', 'bad-domain', 12, 21],
];

for (const [typed, code, start, end] of MISTAKES) {
  packageTest('WP1', `"${typed}" is refused as ${code}`, () => {
    const result = parseStatement(typed);
    assert.ok(!result.ok);
    assert.equal(result.code, code);
    assert.deepEqual(result.range, { start, end });
    assert.match(result.message, /^[A-Z].*[.?]$/, 'a full sentence');
  });
}

packageTest('WP1', 'over 200 characters is refused, and deep nesting does not crash', () => {
  const long = parseStatement(`y = ${'x+'.repeat(150)}1`);
  assert.ok(!long.ok && long.code === 'too-long');
  assert.doesNotThrow(() => parseStatement('('.repeat(200)));
  assert.doesNotThrow(() => parseStatement('-'.repeat(200)));
});

const SUGGESTIONS: readonly (readonly [string, string])[] = [
  ['e^2x', 'e^(2x)'], ['e^-2x', 'e^(-2x)'], ['1/2x', '1/(2x)'], ['x^1/2', 'x^(1/2)'], ['sin x/2', 'sin(x/2)'], ['sqrt 2x', 'sqrt(2x)'],
  ['e^2πx', 'e^(2πx)'], ['e^kx', 'e^(kx)'], ['√2πx', '√(2πx)'], ['1/2πx', '1/(2πx)'], ['x^-1/2', 'x^(-1/2)'],
  ['ln 1/x', 'ln(1/x)'], ['sin 1/2x', 'sin(1/2x)'], ['ln 2sin x', 'ln(2sin x)'], ['asin(bx + c)', 'a sin(bx + c)'], ['sin x/2π', 'sin(x/2π)'],
  ['ln 1/√x', 'ln(1/√x)'], ['ln 1/|x|', 'ln(1/|x|)'], ['ln 1/sin x', 'ln(1/sin x)'], ['ln 1/f(x)', 'ln(1/f(x))'], ['sin 1/√x', 'sin(1/√x)'],
];
for (const [typed, replacement] of SUGGESTIONS) {
  packageTest('WP1', `"${typed}" offers "${replacement}"`, () => {
    const result = parseStatement(typed);
    assert.ok(result.ok);
    assert.equal(result.suggestions[0]?.replacement, replacement);
  });
}

packageTest('WP1', 'what a suggestion says was read is the true reading', () => {
  for (const [typed, reads] of [['1/e^2x', '(1/e^2)x'], ['x^-1/2x', '((x^-1)/2)x'], ['e^2x', '(e^2)x']] as const) {
    const result = parseStatement(typed);
    assert.ok(result.ok);
    assert.equal(result.suggestions[0]?.reads, reads, typed);
  }
});

packageTest('WP1', 'refusals tell the student what to type instead', () => {
  const messageOf = (typed: string): string => {
    const result = parseStatement(typed);
    assert.ok(!result.ok, typed);
    return result.message;
  };
  assert.match(messageOf('h(x) = x^2'), /Only f and g/);
  assert.match(messageOf('r^2 = cos 2θ'), /r = sqrt/);
  assert.match(messageOf('y = d/dx(x^2)'), /Gradient tool/);
  assert.match(messageOf('f^3(x)'), /this power of f/);
  assert.match(messageOf('x = cos t, y = sin t'), /\(cos t, sin t\)/);
  assert.match(messageOf('1 < x < 3'), /for 1 < x < 3/);
  assert.match(messageOf('y = x^2, x > 1'), /for 1 < x < 3/);
  assert.match(messageOf('t^2'), /pair/);
  assert.match(messageOf('x^2 + y^2 = 4 for x > 0'), /only limit/);
  assert.match(messageOf('y = x^2 for x > a'), /numbers here, not letters/);
});

packageTest('WP1', 'plain input offers nothing', () => {
  for (const typed of ['y = 2x + 3', 'sin 2x', 'x^2/4', '(1/2)x', 'e^(2x)']) {
    const result = parseStatement(typed);
    assert.ok(result.ok);
    assert.deepEqual(result.suggestions, [], typed);
  }
});

packageTest('WP1', 'constant values', () => {
  for (const [typed, value] of [['3', 3], ['-1.5', -1.5], ['2pi', 2 * Math.PI], ['3/2', 1.5], ['2^3', 8]] as const) assert.equal(constantValue(typed), value, typed);
  const naturalLog = constantValue('ln 3');
  assert.ok(naturalLog !== null && Math.abs(naturalLog - Math.log(3)) < 1e-15);
  for (const typed of ['', 'x', 'a', '1/0', '2 +', 'y = 3']) assert.equal(constantValue(typed), null, typed);
});
