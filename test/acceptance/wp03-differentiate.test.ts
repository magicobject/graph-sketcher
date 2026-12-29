import assert from 'node:assert/strict';
import functions from '../../fixtures/functions.json' with { type: 'json' };
import { differentiate, simplify } from '../../src/core/differentiate.ts';
import { compile } from '../../src/core/evaluate.ts';
import { expandReferences, restrictTo, substituteParameters } from '../../src/core/references.ts';
import type { AngleUnit, Expr } from '../../src/core/types.ts';
import { packageTest } from '../support/package-test.ts';
import { assertClose, assertSameFunction, bodyOf } from '../support/helpers.ts';

for (const { text, unit, samples } of functions) {
  packageTest('WP3', `gradient of ${text} (${unit})`, () => {
    const gradient = compile(differentiate(bodyOf(text, unit as AngleUnit), 'x'), 'x', {});
    for (const { x, gradient: expected } of samples) assertClose(gradient(x), expected, 1e-9, `${text} at ${x}`);
  });
}

packageTest('WP3', 'no gradient at a corner', () => assertClose(compile(differentiate(bodyOf('|x - 2|'), 'x'), 'x', {})(2), NaN, 0, 'corner'));

packageTest('WP3', 'simplify keeps every value, and keeps a gap as a gap', () => {
  for (const { text, unit, samples, undefinedAt } of functions) {
    const tidied = compile(simplify(bodyOf(text, unit as AngleUnit)), 'x', {});
    for (const { x, y } of samples) assertClose(tidied(x), y, 1e-11, text);
    for (const x of undefinedAt) assertClose(tidied(x), NaN, 0, text);
  }
  assertClose(compile(simplify(bodyOf('(x^2 - 1)/(x - 1)')), 'x', {})(1), NaN, 0, 'a hole must not be cancelled away');
  assertClose(compile(simplify(bodyOf('x/x')), 'x', {})(0), NaN, 0, 'x/x');
});

packageTest('WP3', 'f(x + 2), f\'(x) and f(f(x)) are expanded; a circle of names is refused', () => {
  const f = bodyOf('x^3');
  const expanded = (text: string) => {
    const result = expandReferences(bodyOf(text), { f });
    assert.ok(result.ok);
    return result.expr;
  };
  assertSameFunction(expanded('f(x + 2)'), '(x + 2)^3', [-3, 0, 1.5]);
  assertSameFunction(expanded("f'(x)"), '3x^2', [-3, 0, 1.5]);
  assertSameFunction(expanded("f'(2x)"), '12x^2', [-3, 0, 1.5]);
  assertSameFunction(expanded("f''(x)"), '6x', [-3, 0, 1.5]);
  assertSameFunction(expanded('f(f(x))'), 'x^9', [-1.2, 0, 1.1]);
  assert.deepEqual(expandReferences(bodyOf('g(x)'), { f }), { ok: false, reason: 'not-defined', name: 'g' });
  const circle = expandReferences(bodyOf('f(x)'), { f: bodyOf('g(x)'), g: bodyOf('f(x)') });
  assert.ok(!circle.ok && circle.reason === 'circular');
  const huge = expandReferences(bodyOf('f(f(f(f(f(f(f(f(x))))))))'), { f: bodyOf('x^3 + x^2 + x + 1') });
  assert.ok(!huge.ok && huge.reason === 'too-big');
});

packageTest('WP3', 'the gradient of f in degrees keeps its π/180', () => {
  const result = expandReferences(bodyOf("f'(x)", 'degrees'), { f: bodyOf('sin x', 'degrees') });
  assert.ok(result.ok);
  assertClose(compile(result.expr, 'x', {})(60), Math.PI / 360, 1e-12, 'gradient of sin x at 60 degrees');
});

packageTest('WP3', "f'(x) is blank wherever f is", () => {
  const cases: readonly (readonly [string, string, readonly number[], readonly (readonly [number, number])[]])[] = [
    ['ln x', "f'(x)", [-2, 0], [[2, 0.5]]], ['ln x', "f''(x)", [-2, 0], [[2, -0.25]]], ['ln x', "f'(x + 3)", [-5, -3], [[-1, 0.5]]], ['ln x', "f'(-x)", [2], [[-2, 0.5]]],
    ['cosh^-1 x', "f'(x)", [-3, 0.5], [[2, 1 / Math.sqrt(3)]]], ['tanh^-1 x', "f'(x)", [3, -3], [[0.5, 4 / 3]]], ['ln(x^2 - 1)', "f'(x)", [0.5], [[2, 4 / 3], [-2, -4 / 3]]],
    ['x^2', "f'(x)", [], [[-3, -6], [0, 0], [1e6, 2e6]]], ['√x', "f'(x)", [-1], [[4, 0.25]]],
  ];
  for (const [f, typed, blankAt, values] of cases) {
    const result = expandReferences(bodyOf(typed), { f: bodyOf(f) });
    assert.ok(result.ok);
    for (const body of [result.expr, simplify(result.expr)]) {
      const value = compile(body, 'x', {});
      for (const x of blankAt) assertClose(value(x), NaN, 0, `${typed} with f = ${f} at ${x}`);
      for (const [x, expected] of values) assertClose(value(x), expected, 1e-12, `${typed} with f = ${f} at ${x}`);
    }
  }
});

packageTest('WP3', 'a number underneath does not make the answer clumsy', () => {
  const partsIn = (expr: Expr): number => 1 + Object.values(expr).reduce<number>((sum, part: unknown) => sum + (typeof part === 'object' && part !== null && 'kind' in part ? partsIn(part as Expr) : 0), 0);
  for (const [typed, written] of [['1/(2x)', '-1/(2x^2)'], ['1/(2x^2)', '-1/x^3'], ['1/x/3', '-1/(3x^2)'], ['x/2/x^3', '-1/x^3'], ['cosh^2 x - sinh^2 x', '0'], ['(1/2)x/(x+1)', '((x+1)/2 - x/2)/(x+1)^2']] as const) {
    const gradient = differentiate(bodyOf(typed), 'x');
    assert.ok(partsIn(gradient) <= partsIn(bodyOf(written)), `${typed} has ${partsIn(gradient)} parts`);
    assertSameFunction(gradient, written, [-2.5, 0.5, 3]);
  }
});

packageTest('WP3', 'cancelling never fills a gap', () => {
  const tidied = (text: string) => compile(simplify(bodyOf(text)), 'x', {});
  for (const text of ['x/x', 'x^2/x', '(x - 1)/(x - 1)', 'sin(x)/sin(x)', '0/x', 'x^2/x + 1', 'x/x + ln(x + 1)']) {
    const gapAt = text.includes('x - 1') ? 1 : 0;
    assertClose(tidied(text)(gapAt), NaN, 0, text);
  }
  assertClose(tidied('2x/x^4')(2), 0.25, 1e-15, '2x/x^4');
  assertClose(compile(simplify(bodyOf('x^(1/0.3333333333333333)')), 'x', {})(-2), compile(bodyOf('x^(1/0.3333333333333333)'), 'x', {})(-2), 0, 'a number as typed is not rounded');
});

packageTest('WP3', 'gradients that really exist have values', () => {
  const gradient = (expr: Expr) => compile(differentiate(expr, 'x'), 'x', {});
  assertClose(gradient(bodyOf('x|x|'))(0), 0, 0, 'x|x|');
  assertClose(gradient(bodyOf('|x^2/4|'))(0), 0, 0, '|x^2/4|');
  assertClose(gradient(restrictTo(bodyOf('x^2'), { from: -3, to: 3, includesFrom: true, includesTo: true }))(0), 0, 0, 'restricted');
  const power = bodyOf('x^a');
  assertClose(gradient(substituteParameters(power, { a: 0 }))(0), 0, 0, 'x^0');
  assertClose(gradient(substituteParameters(power, {}))(0), 1, 0, 'a slider with no value is 1');
  assertClose(gradient(differentiate(substituteParameters(power, { a: 1 }), 'x'))(0), 0, 0, 'second derivative of x');
});

packageTest('WP3', 'a derivative worked out once is not worked out again for every copy', () => {
  // Counts how often the curve is looked at, and not the time taken, so that a busy computer cannot change the answer.
  const looksAtF = (copies: number): number => {
    let looks = 0;
    const f = new Proxy(bodyOf('sin(x^2)/(x + 1)'), { get: (target, key) => { looks += 1; return Reflect.get(target, key); } });
    const line = (part: string): Expr => bodyOf(Array.from({ length: copies }, () => part).join('+'));
    assert.ok(expandReferences(line("g''(x)"), { f, g: line("f''(x)") }).ok, 'short enough to be worked out in full');
    return looks;
  };
  assert.ok(looksAtF(1) > 0);
  assert.equal(looksAtF(3), looksAtF(2));
});

packageTest('WP3', 'a domain travels with the curve', () => {
  const f = restrictTo(bodyOf('x^2'), { from: 0, to: Infinity, includesFrom: true, includesTo: false });
  const moved = expandReferences(bodyOf('f(x + 2)'), { f });
  assert.ok(moved.ok);
  const value = compile(moved.expr, 'x', {});
  assert.deepEqual([value(-3), value(-2), value(1)], [NaN, 0, 9]);
  const gradient = compile(differentiate(f, 'x'), 'x', {});
  assert.deepEqual([gradient(-1), gradient(3)], [NaN, 6]);
});

packageTest('WP3', 'a derivative is as short as a student would write it', () => {
  const partsIn = (expr: Expr): number => 1 + Object.values(expr).reduce<number>((sum, part: unknown) => sum + (isExpr(part) ? partsIn(part) : 0), 0);
  const isExpr = (part: unknown): part is Expr => typeof part === 'object' && part !== null && 'kind' in part;
  for (const [typed, written] of [['x^2 - 4x + 3', '2x - 4'], ['x^3 - 3x', '3x^2 - 3'], ['x^4/4', 'x^3'], ['cos x', '-sin(x)'], ['e^(2x)', '2e^(2x)'], ['ln x', '1/x'], ['1/x', '-1/x^2'], ['cosh x', 'sinh(x)'],
    ['x ln x', 'ln(x) + 1'], ['1/x^2', '-2/x^3'], ['ln(x^2)', '2/x'], ['x^1.1', '1.1x^0.1']] as const) {
    assert.equal(partsIn(differentiate(bodyOf(typed), 'x')), partsIn(bodyOf(written)), `${typed} gives ${written}`);
  }
});
