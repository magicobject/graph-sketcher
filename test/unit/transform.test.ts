import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile } from '../../src/core/evaluate.ts';
import { toPlainText } from '../../src/core/format.ts';
import { applySteps, describeStep, movePoint } from '../../src/core/transform.ts';
import type { Expr, RealFunction, TransformStep } from '../../src/core/types.ts';
import { assertClose, bodyOf, functionOf, statementOf } from '../support/helpers.ts';

const INPUTS = [-4.3, -2.1, -0.6, 0.35, 1.7, 3.2, 5.9];

/** What a step does to a graph, worked out on numbers and not on the expression. */
function onNumbers(f: RealFunction, step: TransformStep): RealFunction {
  switch (step.kind) {
    case 'translate': return (x) => f(x - step.right) + step.up;
    case 'stretch-x': return (x) => f(x / step.factor);
    case 'stretch-y': return (x) => step.factor * f(x);
    case 'reflect-in-x-axis': return (x) => -f(x);
    case 'reflect-in-y-axis': return (x) => f(-x);
    case 'modulus-of-output': return (x) => Math.abs(f(x));
    case 'modulus-of-input': return (x) => f(Math.abs(x));
    case 'reciprocal': return (x) => {
      const value = 1 / f(x);
      return Number.isFinite(value) ? value : NaN;
    };
    default: {
      const unreachable: never = step;
      return unreachable;
    }
  }
}

const STEPS: readonly TransformStep[] = [
  { kind: 'translate', right: 2, up: -3 }, { kind: 'translate', right: -Math.PI / 6, up: 0.5 }, { kind: 'stretch-x', factor: -2 / 3 },
  { kind: 'stretch-x', factor: Math.PI }, { kind: 'stretch-y', factor: -0.5 }, { kind: 'stretch-y', factor: 1.2345 }, { kind: 'reflect-in-x-axis' },
  { kind: 'reflect-in-y-axis' }, { kind: 'modulus-of-output' }, { kind: 'modulus-of-input' }, { kind: 'reciprocal' },
];

const X: Expr = { kind: 'variable', name: 'x' };

test('every pair of steps gives the equation of the transformed graph, gaps included', () => {
  for (const text of ['x^2 - 4x + 3', '1/(x - 1)', '\u221ax', '(x^2 - 1)/(x - 1)', 'sin x']) {
    for (const first of STEPS) {
      for (const second of STEPS) {
        const actual = compile(applySteps(bodyOf(text), [first, second]), 'x', {});
        const expected = onNumbers(onNumbers(functionOf(text), first), second);
        for (const x of INPUTS) assertClose(actual(x), expected(x), 1e-8, `${text}, ${first.kind} then ${second.kind}, at ${x}`);
      }
    }
  }
});

test('a domain moves with its curve', () => {
  const statement = statementOf('y = x^2 for 0 < x < 2');
  assert.ok(statement.kind === 'cartesian' && statement.domain !== null);
  const restricted = { kind: 'restrict', operand: statement.body, argument: { kind: 'variable', name: 'x' }, domain: statement.domain } as const;
  const moved = compile(applySteps(restricted, [{ kind: 'translate', right: 5, up: 0 }]), 'x', {});
  assert.equal(moved(6), 1);
  assert.ok(Number.isNaN(moved(1)));
});

test('exact numbers stay exact, and others stay as they are', () => {
  const written = (steps: readonly TransformStep[]): string => toPlainText(applySteps(bodyOf('x'), steps));
  assert.equal(written([{ kind: 'translate', right: 0, up: Math.sqrt(2) }]), 'x + \u221a2');
  assert.equal(written([{ kind: 'translate', right: 0, up: -1.2345 }]), 'x - 1.2345');
  assert.equal(written([{ kind: 'translate', right: 0, up: 1e-13 }]), 'x + 0.0000000000001');
});

const x = (factor: number): TransformStep => ({ kind: 'stretch-x', factor });
const y = (factor: number): TransformStep => ({ kind: 'stretch-y', factor });

const NOTATION: readonly (readonly [TransformStep, string])[] = [
  [x(1), 'y = f(x)'], [x(-1), 'y = f(-x)'], [x(-2), 'y = f(-x/2)'], [x(-0.5), 'y = f(-2x)'], [x(-2 / 3), 'y = f(-3x/2)'], [x(Math.PI), 'y = f(x/\u03c0)'],
  [x(Math.PI / 2), 'y = f(2x/\u03c0)'], [x(1 / 500), 'y = f(500x)'], [x(1.23456789), 'y = f(0.810x)'], [x(-1.23456789), 'y = f(-0.810x)'], [x(1.2345), 'y = f(x/1.2345)'],
  [y(1), 'y = f(x)'], [y(-1), 'y = -f(x)'], [y(-2), 'y = -2f(x)'], [y(-0.5), 'y = -(1/2)f(x)'], [y(Math.PI), 'y = \u03c0f(x)'],
  [y(2 * Math.sqrt(3)), 'y = (2\u221a3)f(x)'], [y(1.23456789), 'y = 1.23f(x)'],
  [{ kind: 'translate', right: Math.PI / 6, up: 0 }, 'y = f(x - \u03c0/6)'], [{ kind: 'translate', right: -1.23456789, up: 0 }, 'y = f(x + 1.23)'],
];

test('notation for whole, fractional, negative and inexact factors', () => {
  for (const [step, notation] of NOTATION) assert.equal(describeStep(step).notation, notation);
});

test('a distance that is neither exact nor short has 3 figures, and says it is rounded', () => {
  assert.equal(describeStep({ kind: 'translate', right: 0.0012345, up: 0 }).words, 'Translation \u2248 0.00123 units right');
});

test('a point that disappears, including a root that rounding has left just off 0', () => {
  assert.equal(movePoint({ x: Math.PI, y: Math.sin(Math.PI) }, { kind: 'reciprocal' }), null);
  assert.deepEqual(movePoint({ x: 2, y: -4 }, { kind: 'reciprocal' }), { x: 2, y: -0.25 });
  assert.deepEqual(movePoint({ x: 0, y: 3 }, { kind: 'modulus-of-input' }), { x: 0, y: 3 });
  assert.equal(movePoint({ x: 1, y: 1e308 }, { kind: 'stretch-y', factor: 10 }), null);
});

test('a number that is neither exact nor short stays itself in a new equation, sign and all', () => {
  const stretched = applySteps(X, [{ kind: 'stretch-y', factor: -0.123456789 }]);
  assert.equal(compile(stretched, 'x', {})(1), -0.123456789);
});

test('a stretch of 1 over \u03c0 multiplies by \u03c0', () => {
  assert.equal(describeStep({ kind: 'stretch-x', factor: 1 / Math.PI }).notation, 'y = f(\u03c0x)');
});

test('a decimal of six places is written as it is', () => {
  assert.equal(describeStep({ kind: 'translate', right: 0.123457, up: 0 }).words, 'Translation 0.123457 units right');
});
