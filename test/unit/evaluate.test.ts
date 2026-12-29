// Cases from docs/spec/2-maths-engine.md sections 2.2 and 2.3 that the acceptance tests do not reach.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import functions from '../../fixtures/functions.json' with { type: 'json' };
import { compile, compileInXAndY, normaliseAngles } from '../../src/core/evaluate.ts';
import type { AngleUnit, Expr, Interval } from '../../src/core/types.ts';
import { assertClose, bodyOf, functionOf, statementOf } from '../support/helpers.ts';

const x: Expr = { kind: 'variable', name: 'x' };
const everywhere: Interval = { from: -Infinity, to: Infinity, includesFrom: true, includesTo: true };

test('cos 90 degrees is 0, and tan, sec at 90 degrees have no value', () => {
  assertClose(functionOf('cos x', 'degrees')(90), 0, 1e-12, 'cos 90 degrees');
  assertClose(functionOf('tan x', 'degrees')(90), NaN, 0, 'tan 90 degrees');
  assertClose(functionOf('sec x', 'degrees')(90), NaN, 0, 'sec 90 degrees');
  assertClose(functionOf('cot x', 'degrees')(0), NaN, 0, 'cot 0');
  assertClose(functionOf('cosec x', 'degrees')(0), NaN, 0, 'cosec 0');
});

test('inverse trig in degrees gives degrees, and hyperbolic functions are not changed', () => {
  assertClose(functionOf('sin^-1 x', 'degrees')(0.5), 30, 1e-12, 'sin^-1 0.5 in degrees');
  assertClose(functionOf('cos^-1 x', 'degrees')(0.5), 60, 1e-12, 'cos^-1 0.5 in degrees');
  assertClose(functionOf('sinh x', 'degrees')(1), Math.sinh(1), 1e-12, 'sinh is never in degrees');
});

test('normaliseAngles does nothing in radians, and leaves the tree alone when there is no trig', () => {
  const body = bodyOf('x^2 + 1');
  assert.equal(normaliseAngles(body, 'radians'), body);
  assert.deepEqual(normaliseAngles(body, 'degrees'), body);
});

test('normaliseAngles reaches inside every kind of node', () => {
  const statement = statementOf('y = sin(x) + ln(sin(x))');
  assert.ok(statement.kind === 'cartesian');
  const degrees = normaliseAngles(statement.body, 'degrees');
  assertClose(compile(degrees, 'x', {})(90), 1, 1e-12, 'nested sin in degrees');
});

test('odd roots of negative numbers, and negative exponents with odd denominators', () => {
  assertClose(functionOf('x^(1/5)')(-32), -2, 1e-12, 'fifth root');
  assertClose(functionOf('x^(3/5)')(-32), -8, 1e-12, 'x^(3/5)');
  assertClose(functionOf('x^(-1/3)')(-8), -0.5, 1e-12, 'x^(-1/3)');
  assertClose(functionOf('x^(-2/3)')(-8), 0.25, 1e-12, 'x^(-2/3)');
  assertClose(functionOf('x^(1/4)')(-16), NaN, 0, 'even root of a negative');
});

test('a power with an exponent that is not a fraction of whole numbers and a negative base has no value', () => {
  assertClose(functionOf('x^pi')(-2), NaN, 0, 'x^pi at -2');
  assertClose(functionOf('x^(2.5)')(-2), NaN, 0, 'x^2.5 at -2');
});

test('0 to the power 0 is 1', () => {
  assertClose(functionOf('x^0')(0), 1, 0, 'x^0 at 0');
  assertClose(compile(bodyOf('x^x'), 'x', {})(0), 1, 0, 'x^x at 0');
});

test('a power with a variable in the exponent and a negative base has no value', () => {
  assertClose(compile(bodyOf('x^x'), 'x', {})(-2), NaN, 0, 'x^x at -2');
});

test('an answer that is infinite becomes NaN, never Infinity', () => {
  assertClose(functionOf('1/x')(0), NaN, 0, '1/0');
  assertClose(functionOf('ln x')(0), NaN, 0, 'ln 0');
  assertClose(functionOf('x^100')(1e10), NaN, 0, 'overflow of x^100');
  assertClose(functionOf('10^400')(0), NaN, 0, 'overflow of a constant');
  assertClose(functionOf('sin(1/x)')(0), NaN, 0, 'an undefined part spreads');
});

test('inverse secant and cosecant have no value where |x| < 1, and cot^-1 0 is pi/2', () => {
  assertClose(functionOf('sec^-1 x')(0), NaN, 0, 'sec^-1 0');
  assertClose(functionOf('cosec^-1 x')(0.5), NaN, 0, 'cosec^-1 0.5');
  assertClose(functionOf('cot^-1 x')(0), Math.PI / 2, 1e-12, 'cot^-1 0');
});

test('log to a base, and a base of 1 has no value', () => {
  assertClose(functionOf('log_2 x')(8), 3, 1e-12, 'log base 2 of 8');
  assertClose(functionOf('log x')(1000), 3, 1e-12, 'log of 1000');
  assertClose(functionOf('log_1 x')(8), NaN, 0, 'log base 1');
});

test('a slider is looked up by name, and a missing slider is 1', () => {
  assert.equal(compile(bodyOf('mx + k'), 'x', { m: 3, k: 2 })(2), 8);
  assertClose(compile(bodyOf('mx + k'), 'x', { m: 3 })(2), 7, 0, 'k with no value is 1');
});

test('a restriction with an infinite end includes every finite point', () => {
  const restricted = compile({ kind: 'restrict', operand: x, argument: x, domain: { from: -Infinity, to: 3, includesFrom: true, includesTo: true } }, 'x', {});
  assert.deepEqual([restricted(-100), restricted(3), restricted(4), restricted(Infinity)], [-100, 3, NaN, NaN]);
});

test('a restriction never includes an infinite end', () => {
  const restricted = compile({ kind: 'restrict', operand: x, argument: x, domain: everywhere }, 'x', {});
  assert.deepEqual([restricted(-1e9), restricted(0), restricted(Infinity)], [-1e9, 0, NaN]);
});

test('a curve in y compiles with the variable named', () => {
  const sideways = statementOf('x = y^2');
  assert.ok(sideways.kind === 'sideways');
  assert.equal(compile(sideways.body, 'y', {})(3), 9);
});

test('a variable that is not the one compiled has no value', () => {
  const xPlusY: Expr = { kind: 'binary', operator: 'add', left: x, right: { kind: 'variable', name: 'y' } };
  assertClose(compile(xPlusY, 'x', {})(1), NaN, 0, 'y in an x function');
});

test('compileInXAndY reads x and y', () => {
  const difference = statementOf('x^2 - y = 0');
  assert.ok(difference.kind === 'implicit');
  assert.equal(compileInXAndY(difference.left, {})(5, 3), 22);
  assert.equal(compileInXAndY(difference.right, {})(5, 3), 0);
});

test('absolute value', () => {
  assertClose(functionOf('|x - 2|')(2), 0, 0, '|0|');
  assertClose(functionOf('|x - 2|')(-1), 3, 0, '|-3|');
});

test('no fixture function ever returns Infinity or throws, in radians or degrees', () => {
  for (const { text, unit } of functions) {
    const evaluate = functionOf(text, unit as AngleUnit);
    for (let index = -400; index <= 400; index += 1) {
      const input = index / 17;
      const output = evaluate(input);
      assert.ok(output !== Infinity && output !== -Infinity, `${text} at ${input}`);
    }
  }
});

test('whole-number logs and roots are exact, and no power is infinite', () => {
  assert.equal(functionOf('log x')(1000), 3);
  assert.equal(functionOf('log_2 x')(8), 3);
  assert.equal(functionOf('cbrt(x)')(27), 3);
  assert.equal(functionOf('cbrt(x)')(-27), -3);
  assert.ok(Number.isNaN(functionOf('x^(-5/3)')(-1e-300)));
});

/** Accurate to a relative tolerance, which is what matters for values near 0 (the absolute test above is too loose there). */
function assertRelativelyClose(actual: number, expected: number, tolerance: number, message: string): void {
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.abs(expected), `${message}: expected ${expected}, got ${actual}`);
}

test('coth is 1 or -1 far out, not missing (spec 2.3)', () => {
  assertClose(functionOf('coth x')(1000), 1, 1e-12, 'coth 1000');
  assertClose(functionOf('coth x')(-1000), -1, 1e-12, 'coth -1000');
  assertClose(functionOf('coth x')(0), NaN, 0, 'coth 0');
});

test('a log needs a base that is positive and not 1: base 0 has no value, not -0', () => {
  assert.ok(Number.isNaN(functionOf('log_0 x')(1)), 'log base 0 of 1');
  assert.ok(Number.isNaN(functionOf('log_0 x')(0.5)), 'log base 0 of 0.5');
  assert.ok(Number.isNaN(functionOf('log_(-2) x')(4)), 'log base -2 of 4');
});

test('asech just below 1 keeps its accuracy', () => {
  assertRelativelyClose(functionOf('asech x')(0.999999999999), 1.4141979198688646e-6, 1e-12, 'asech just below 1');
  assert.equal(functionOf('asech x')(1), 0, 'asech 1');
  assert.ok(Number.isNaN(functionOf('asech x')(1.5)), 'asech above 1');
  assert.ok(Number.isNaN(functionOf('asech x')(0)), 'asech 0');
  assert.ok(Number.isNaN(functionOf('asech x')(-0.5)), 'asech negative');
});

test('asec just above |x| = 1 keeps its accuracy, and tends to pi/2 far out without overflow', () => {
  assertRelativelyClose(functionOf('asec x')(1.000000007772785), 0.00012468187544219584, 1e-12, 'asec just above 1');
  assertRelativelyClose(functionOf('asec x')(-1.000000007772785), Math.PI - 0.00012468187544219584, 1e-12, 'asec just below -1');
  assertClose(functionOf('asec x')(1e200), Math.PI / 2, 1e-12, 'asec far out');
  assertClose(functionOf('asec x')(1e308), Math.PI / 2, 1e-12, 'asec at the largest sizes');
  assertClose(functionOf('asec x')(0.5), NaN, 0, 'asec inside |x| < 1');
});

test('acoth just above |x| = 1 keeps its accuracy, and has no value for |x| <= 1', () => {
  assertRelativelyClose(functionOf('acoth x')(1.000000007772785), 9.682892240397547, 1e-12, 'acoth just above 1');
  assertRelativelyClose(functionOf('acoth x')(-1.000000007772785), -9.682892240397547, 1e-12, 'acoth just below -1');
  assertRelativelyClose(functionOf('acoth x')(1e300), 1e-300, 1e-12, 'acoth far out');
  assertClose(functionOf('acoth x')(1), NaN, 0, 'acoth 1');
  assertClose(functionOf('acoth x')(-0.5), NaN, 0, 'acoth inside');
});

test('asech and acosech very close to 0 use ln 2 minus ln |x|', () => {
  assertRelativelyClose(functionOf('asech x')(1e-310), 714.4945260087141, 1e-12, 'asech 1e-310');
  assertRelativelyClose(functionOf('acosech x')(1e-310), 714.4945260087141, 1e-12, 'acosech 1e-310');
  assertRelativelyClose(functionOf('acosech x')(-1e-310), -714.4945260087141, 1e-12, 'acosech -1e-310');
  assert.ok(Number.isNaN(functionOf('acosech x')(0)), 'acosech 0');
  assert.ok(Number.isNaN(functionOf('asech x')(0)), 'asech 0');
});

test('tan, sec, cot and cosec have no value where rounding has grown with the angle (spec 2.3)', () => {
  assert.ok(Number.isNaN(functionOf('tan x', 'degrees')(341370)), 'tan 341370 degrees');
  assert.ok(Number.isNaN(functionOf('sec x', 'degrees')(341370)), 'sec 341370 degrees');
  assert.ok(Number.isNaN(functionOf('cosec x', 'degrees')(336420)), 'cosec 336420 degrees');
  assert.ok(Number.isNaN(functionOf('cot x', 'degrees')(336420)), 'cot 336420 degrees');
});

test('tan just short of 90 degrees keeps its value', () => {
  assertRelativelyClose(functionOf('tan x', 'degrees')(89.999999), 57295779.65774025, 1e-6, 'tan 89.999999 degrees');
});
