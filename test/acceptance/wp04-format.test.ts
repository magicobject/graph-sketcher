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
  for (const value of [0.333333, 3.14159, 1.41421356, 0.7390851332151607, 2.7182818, 0.8767262153950625, 1e-7]) assert.equal(recogniseExact(value), null, String(value));
});

packageTest('WP4', 'MathML and speech', () => {
  const tags: string[] = [];
  const collect = (node: MathNode): void => { tags.push(node.tag); node.children?.forEach(collect); };
  collect(toMathNode(bodyOf('(x+1)/√x')));
  assert.ok(tags.includes('mfrac') && tags.includes('msqrt'));
  assert.equal(toSpokenText(bodyOf('x^2 - 3x + 1')), 'x squared minus 3 x plus 1');
});
