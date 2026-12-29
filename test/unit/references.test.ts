import assert from 'node:assert/strict';
import { test } from 'node:test';
import { differentiate } from '../../src/core/differentiate.ts';
import { compile } from '../../src/core/evaluate.ts';
import { expandReferences, restrictTo } from '../../src/core/references.ts';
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
