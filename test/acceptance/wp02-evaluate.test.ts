import assert from 'node:assert/strict';
import functions from '../../fixtures/functions.json' with { type: 'json' };
import { compile, compileInXAndY } from '../../src/core/evaluate.ts';
import type { AngleUnit, Expr } from '../../src/core/types.ts';
import { packageTest } from '../support/package-test.ts';
import { assertClose, bodyOf, functionOf, statementOf } from '../support/helpers.ts';

for (const { text, unit, samples, undefinedAt } of functions) {
  packageTest('WP2', `values of ${text} (${unit})`, () => {
    const evaluate = functionOf(text, unit as AngleUnit);
    for (const { x, y } of samples) assertClose(evaluate(x), y, 1e-12, `${text} at ${x}`);
    for (const x of undefinedAt) assertClose(evaluate(x), NaN, 0, `${text} at ${x}`);
  });
}

packageTest('WP2', 'odd roots of negative numbers are real, even roots are not', () => {
  assertClose(functionOf('x^(1/3)')(-8), -2, 1e-12, 'x^(1/3)');
  assertClose(functionOf('x^(2/3)')(-8), 4, 1e-12, 'x^(2/3)');
  assertClose(functionOf('x^(2/6)')(-8), -2, 1e-12, 'x^(2/6) is x^(1/3)');
  assertClose(functionOf('∛x')(-8), -2, 1e-12, 'cube root');
  assertClose(functionOf('x^(1/2)')(-4), NaN, 0, 'x^(1/2)');
  assertClose(functionOf('1/(1/x)')(0), NaN, 0, 'an undefined part makes the whole undefined');
});

packageTest('WP2', 'sliders', () => {
  assert.equal(compile(bodyOf('a(x - p)^2 + q'), 'x', { a: 2, p: 1, q: -3 })(4), 15);
  assertClose(compile(bodyOf('ax'), 'x', {})(1), 1, 0, 'a slider with no value is 1');
  assert.equal(compile(bodyOf('x^n'), 'x', { n: 2 })(-2), 4);
  assert.equal(compile(bodyOf('x^n'), 'x', { n: 3 })(-2), -8);
  assertClose(compile(bodyOf('x^n'), 'x', { n: 0.5 })(-2), NaN, 0, 'x^0.5');
});

packageTest('WP2', 'an equation in x and y', () => {
  const circle = statementOf('x^2 + y^2 = 25');
  assert.ok(circle.kind === 'implicit');
  assert.equal(compileInXAndY(circle.left, {})(3, 4), 25);
});

packageTest('WP2', 'a restricted curve has no value outside its domain', () => {
  const x: Expr = { kind: 'variable', name: 'x' };
  const restricted = compile({ kind: 'restrict', operand: bodyOf('x^2'), argument: x, domain: { from: 0, to: 3, includesFrom: true, includesTo: false } }, 'x', {});
  assert.deepEqual([restricted(-1), restricted(0), restricted(2), restricted(3)], [NaN, 0, 4, NaN]);
});
