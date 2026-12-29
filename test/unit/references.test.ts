import assert from 'node:assert/strict';
import { test } from 'node:test';
import { differentiate, simplify } from '../../src/core/differentiate.ts';
import { compile } from '../../src/core/evaluate.ts';
import { expandReferences, restrictTo, substituteParameters } from '../../src/core/references.ts';
import type { CurveName, Expr } from '../../src/core/types.ts';
import { assertClose, bodyOf } from '../support/helpers.ts';

function valueAt(text: string, definitions: Partial<Record<CurveName, Expr>>, x: number, parameters = {}): number {
  const expansion = expandReferences(bodyOf(text), definitions);
  assert.ok(expansion.ok, `${text} should expand`);
  return compile(expansion.expr, 'x', parameters)(x);
}

test('a function of the other function, and its derivatives', () => {
  const definitions = { f: bodyOf('g(x) + 1'), g: bodyOf('x^2') };
  assertClose(valueAt('f(x + 2)', definitions, 1), 10, 0, 'f(x + 2)');
  assertClose(valueAt("f'(x + 2)", definitions, 1), 6, 0, "f'(x + 2)");
  assertClose(valueAt("f''(g(x))", definitions, 7), 2, 0, "f''(g(x))");
});

test("putting a number in place of x does not give x^x a value it did not have", () => {
  const definitions = { f: bodyOf('x^x') };
  assertClose(valueAt('f(x)', definitions, -2), NaN, 0, 'f(x) at -2');
  assertClose(valueAt('f(-2)', definitions, 0), NaN, 0, 'f(-2)');
  assertClose(valueAt('f(a)', definitions, 0, { a: -2 }), NaN, 0, 'f(a)');
  assertClose(valueAt('f(2)', definitions, 0), 4, 0, 'f(2)');
  assertClose(valueAt('f(1/3)', { f: bodyOf('(-8)^x') }, 0), NaN, 0, '(-8)^x at 1/3');
});

test('a domain travels into derivatives, constants included', () => {
  const f = restrictTo(bodyOf('5'), { from: 0, to: 2, includesFrom: false, includesTo: false });
  assertClose(valueAt("f'(x)", { f }, 1), 0, 0, 'inside');
  assertClose(valueAt("f'(x)", { f }, 3), NaN, 0, 'outside');
  assertClose(valueAt("f'(x - 4)", { f }, 5), 0, 0, 'moved along');
});

test('a curve defined from itself is circular', () => {
  assert.deepEqual(expandReferences(bodyOf('f(x)'), { f: bodyOf("f'(x)") }), { ok: false, reason: 'circular', name: 'f' });
});

test('a missing curve inside an argument or a definition is named', () => {
  assert.deepEqual(expandReferences(bodyOf('f(g(x))'), { f: bodyOf('x') }), { ok: false, reason: 'not-defined', name: 'g' });
  assert.deepEqual(expandReferences(bodyOf('f(x)'), { f: bodyOf('g(x)') }), { ok: false, reason: 'not-defined', name: 'g' });
});

test('too long is too long, whether by nesting, adding up or differentiating', () => {
  const long = bodyOf('(x+1)(x+2)(x+3)(x+4)(x+5)(x+6)(x+7)(x+8)');
  const reasonFor = (text: string, definitions: Partial<Record<CurveName, Expr>>): string => {
    const expansion = expandReferences(bodyOf(text), definitions);
    return expansion.ok ? 'ok' : expansion.reason;
  };
  assert.equal(reasonFor('f(f(f(f(f(f(x))))))', { f: bodyOf('g(x)g(x)g(x)g(x)'), g: bodyOf('f(x)') }), 'circular');
  assert.equal(reasonFor('f(f(f(f(f(f(x))))))', { f: bodyOf('g(x)g(x)g(x)g(x)'), g: long }), 'too-big');
  assert.equal(reasonFor(Array.from({ length: 30 }, () => 'f(x)').join('+'), { f: bodyOf('g(x)g(x)g(x)'), g: long }), 'too-big');
  assert.equal(reasonFor("f''(x)", { f: long }), 'ok');
  assert.equal(reasonFor("f''(x)", { f: bodyOf('g(g(g(x)))'), g: long }), 'too-big');
});

test('nothing to expand leaves the expression as it is, and no domain adds nothing', () => {
  const expr = bodyOf('x^2');
  assert.equal(restrictTo(expr, null), expr);
  const expansion = expandReferences(expr, {});
  assert.ok(expansion.ok && expansion.expr === expr);
  assert.ok(expandReferences(differentiate(expr, 'x'), {}).ok);
});

test('slider values put into an expression give the same curve as the sliders', () => {
  const points = [-8, -1, 0, 0.5, 1, 2, 3];
  for (const [text, a] of [['x^a', -2], ['a x + a', -3], ['x^(a/3)', 1], ['(-8)^(a/3)', 1], ['x^(a/2)', 4], ['a^x', -1], ['x^a', 1 / 3]] as const) {
    const withSliders = compile(bodyOf(text), 'x', { a });
    const substituted = compile(substituteParameters(bodyOf(text), { a }), 'x', {});
    for (const x of points) assertClose(substituted(x), withSliders(x), 1e-12, `${text}, a = ${a}, at ${x}`);
  }
});

test('a negative slider value is written as a minus sign in front of a number', () => {
  assert.deepEqual(substituteParameters(bodyOf('a'), { a: -2 }), bodyOf('-2'));
  assert.deepEqual(substituteParameters(bodyOf('a x'), {}), bodyOf('1x'));
});

test("a derived curve keeps the gaps of the curve it comes from, through simplify and a second derivative", () => {
  const cases: readonly (readonly [string, string, number])[] = [
    ['ln x', "g(x)", -2], ['ln x', "g'(x)", -2], ['x ln x', "f'(x)", -2], ['e^x ln x', "f'(x)", -2], ['2 ln x', "f''(x)", -2], ['1/x + ln x', "f'(f(x))", -2],
    ['sin^-1 x', "f'(2x)", 1], ['\u221a(x - 1)', "f'(x)", 0.5],
  ];
  for (const [f, typed, blankAt] of cases) {
    const expansion = expandReferences(bodyOf(typed), { f: bodyOf(f), g: bodyOf("f'(x)") });
    assert.ok(expansion.ok, typed);
    for (const expr of [expansion.expr, simplify(expansion.expr)]) assertClose(compile(expr, 'x', {})(blankAt), NaN, 0, `${typed} with f = ${f}`);
  }
});

test('a derived curve of a curve with values everywhere reads as the derivative alone', () => {
  for (const [f, typed, written] of [['x^2', "f'(x)", '2x'], ['cosh x', "f'(x)", 'sinh x'], ['x^3', "f''(x)", '6x'], ['sin x', "f'(x)", 'cos x']] as const) {
    const expansion = expandReferences(bodyOf(typed), { f: bodyOf(f) });
    assert.ok(expansion.ok);
    assert.deepEqual(simplify(expansion.expr), simplify(bodyOf(written)), `${typed} with f = ${f}`);
  }
});

test('an ordinary line using derived curves is well inside the size limit', () => {
  const definitions = { f: bodyOf('(x^2 + 1) e^x sin x/(x - 1)'), g: bodyOf("f'(x)") };
  for (const text of ["f'(x) + f''(x) + f(x)", "g'(x) - f'(2x)", "f'(f'(x))"]) assert.ok(expandReferences(bodyOf(text), definitions).ok, text);
});
