import assert from 'node:assert/strict';
import exactValues from '../../fixtures/exact-values.json' with { type: 'json' };
import functions from '../../fixtures/functions.json' with { type: 'json' };
import { differentiate } from '../../src/core/differentiate.ts';
import { recogniseExact, toMathNode, toPlainText, toSpokenText, type MathNode } from '../../src/core/format.ts';
import { packageTest } from '../support/package-test.ts';
import { assertClose, bodyOf, functionOf } from '../support/helpers.ts';

const WRITTEN: readonly (readonly [string, string])[] = [
  ['x^2-4x+3', 'x^2 - 4x + 3'], ['2*x', '2x'], ['(x+1)*(x-2)', '(x + 1)(x - 2)'], ['3*(x+1)', '3(x + 1)'], ['x*2', 'x × 2'], ['6*32', '6 × 32'],
  ['sin 2x', 'sin(2x)'], ['arcsin x', 'sin^-1(x)'], ['arsinh x', 'sinh^-1(x)'], ['sin(x)^2', 'sin^2(x)'], ['e^(2x)', 'e^(2x)'], ['log_2 x', 'log_2(x)'],
  ['sqrt(x+1)', '√(x + 1)'], ['abs(x-2)', '|x - 2|'], ['(x+1)/(x-2)', '(x + 1)/(x - 2)'], ['1/2x', '(1/2)x'], ['-x^2', '-x^2'], ['x - (x - 1)', 'x - (x - 1)'],
  ['-1/2x + 3', '-(1/2)x + 3'], ['x + (-2/3)x', 'x - (2/3)x'], ['x*x', 'x × x'], ['2x*x', '2x × x'], ['x^2*x^3', 'x^2 × x^3'], ['a*x', 'ax'],
];
for (const [typed, written] of WRITTEN) {
  packageTest('WP4', `${typed} is written ${written}`, () => assert.equal(toPlainText(bodyOf(typed)), written));
}

for (const { text, samples } of functions) {
  packageTest('WP4', `${text} can be written and typed back in`, () => {
    const original = functionOf(text);
    const typedBack = functionOf(toPlainText(bodyOf(text)));
    for (const { x } of samples) assertClose(typedBack(x), original(x), 1e-12, text);
  });
}

const DERIVATIVES: readonly (readonly [string, string])[] = [
  ['x^2 - 4x + 3', '2x - 4'], ['x^3 - 3x', '3x^2 - 3'], ['5', '0'], ['x^4/4', 'x^3'], ['sin x', 'cos(x)'], ['cos x', '-sin(x)'], ['e^(2x)', '2e^(2x)'],
  ['ln x', '1/x'], ['1/x', '-1/x^2'], ['1/x^2', '-2/x^3'], ['x ln x', 'ln(x) + 1'], ['ln(x^2)', '2/x'], ['x^1.1', '1.1x^0.1'], ['sinh x', 'cosh(x)'], ['cosh x', 'sinh(x)'],
];
for (const [typed, derivative] of DERIVATIVES) {
  packageTest('WP4', `the derivative of ${typed} is written ${derivative}`, () => assert.equal(toPlainText(differentiate(bodyOf(typed), 'x')), derivative));
}

for (const { text, value } of exactValues) {
  packageTest('WP4', `${value} is recognised as ${text}`, () => assert.equal(recogniseExact(value)?.text, text));
}

packageTest('WP4', 'a rounded number or an ordinary irrational is never called exact', () => {
  for (const value of [0.333333, 3.14159, 1.41421356, 0.7390851332151607, 2.7182818, 0.8767262153950625, 1e-7, 1e-10, 3.8e-11,
    Math.tanh(12), 1 - Math.exp(-24), 1 - Math.exp(-25), Math.sqrt(1e12 + 50), 66317 * Math.PI]) assert.equal(recogniseExact(value), null, String(value));
});

const EXAM_VALUES: readonly (readonly [string, number])[] = [
  ['4/27', 4 / 27], ['-32/27', -32 / 27], ['256/27', 256 / 27], ['3/16', 3 / 16], ['7/20', 0.35], ['49/20', 2.45], ['1/24', 1 / 24],
  ['√21', Math.sqrt(21)], ['32√2/3', (32 * Math.SQRT2) / 3], ['25π', 25 * Math.PI], ['1/(2e)', 1 / (2 * Math.E)], ['2/e', 2 / Math.E], ['4/e^2', 4 / Math.E ** 2],
  ['27/e^3', 27 / Math.E ** 3], ['e^2/2', Math.E ** 2 / 2], ['3e^2', 3 * Math.E ** 2], ['√e', Math.sqrt(Math.E)], ['1/√e', 1 / Math.sqrt(Math.E)], ['ln(3/2)', Math.log(1.5)],
];
for (const [text, value] of EXAM_VALUES) {
  packageTest('WP4', `the exam answer ${text} is recognised`, () => assert.equal(recogniseExact(value)?.text, text));
}

packageTest('WP4', 'a minus sign stands in front of a fraction in MathML', () => {
  const fractions: MathNode[] = [];
  const collect = (node: MathNode): void => { if (node.tag === 'mfrac') fractions.push(node); node.children?.forEach(collect); };
  for (const typed of ['-1/x^2', '-(x - 3)/2', '-1/2x + 3', 'x + (-2/3)x']) collect(toMathNode(bodyOf(typed)));
  assert.equal(fractions.length, 4);
  const firstSymbol = (node: MathNode | undefined): string | undefined => (node?.children?.length ? firstSymbol(node.children[0]) : node?.text);
  for (const fraction of fractions) {
    const first = firstSymbol(fraction.children?.[0]);
    assert.ok(first !== undefined && first !== '-' && first !== '\u2212', JSON.stringify(fraction));
  }
});

packageTest('WP4', 'common lines are short to hear, and never sound like another', () => {
  const heard = (text: string): string => toSpokenText(bodyOf(text));
  assert.equal(heard('sin 2x'), 'sine of 2 x');
  assert.equal(heard('e^(2x)'), 'e to the power 2 x');
  assert.equal(heard('1/2x'), 'one half times x');
  assert.equal(heard('x^(2/3)'), 'x to the power two thirds');
  assert.equal(heard('x*x'), 'x times x');
  assert.equal(heard('1/(2x)'), '1 over open bracket 2 x close bracket');
  const alike = [['sin 2x', 'sin(2)x'], ['e^(2x)', 'e^2x', 'e^2*x'], ['1/2x', '1/(2x)'], ['x^(1/2)', 'x^1/2'], ['x^(1/2)x', 'x^((1/2)x)'], ['sin(1/2x)', 'sin(1/2)x', 'sin(1/(2x))']];
  for (const [first, ...others] of alike) for (const other of others) if (toPlainText(bodyOf(first ?? '')) !== toPlainText(bodyOf(other))) assert.notEqual(heard(first ?? ''), heard(other), `${first} and ${other}`);
});

packageTest('WP4', 'MathML and speech', () => {
  const tags: string[] = [];
  const collect = (node: MathNode): void => { tags.push(node.tag); node.children?.forEach(collect); };
  collect(toMathNode(bodyOf('(x+1)/√x')));
  assert.ok(tags.includes('mfrac') && tags.includes('msqrt'));
  assert.equal(toSpokenText(bodyOf('x^2 - 3x + 1')), 'x squared minus 3 x plus 1');
});
