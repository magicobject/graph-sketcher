import assert from 'node:assert/strict';
import { compile } from '../../src/core/evaluate.ts';
import { toPlainText } from '../../src/core/format.ts';
import { findInverseFormula, oneToOnePieces, valuesOnStretch } from '../../src/core/inverse.ts';
import { applySteps, describeStep, movePoint } from '../../src/core/transform.ts';
import type { TransformStep } from '../../src/core/types.ts';
import { packageTest } from '../support/package-test.ts';
import { assertClose, assertSameFunction, between, bodyOf, functionOf, statementOf } from '../support/helpers.ts';

const translate = (right: number, up: number): TransformStep => ({ kind: 'translate', right, up });
const stretchX = (factor: number): TransformStep => ({ kind: 'stretch-x', factor });
const stretchY = (factor: number): TransformStep => ({ kind: 'stretch-y', factor });

const RESULTS: readonly (readonly [string, readonly TransformStep[], string])[] = [
  ['x^2', [translate(3, 2)], '(x - 3)^2 + 2'], ['sin x', [stretchX(0.5)], 'sin(2x)'], ['x^3 - x', [stretchY(3)], '3(x^3 - x)'],
  ['x^3 + 1', [{ kind: 'reflect-in-x-axis' }], '-(x^3 + 1)'], ['x^3 + 1', [{ kind: 'reflect-in-y-axis' }], '-x^3 + 1'],
  ['x^2 - 4', [{ kind: 'modulus-of-output' }], '|x^2 - 4|'], ['x^3 - x', [{ kind: 'modulus-of-input' }], '|x|^3 - |x|'], ['x^2 + 1', [{ kind: 'reciprocal' }], '1/(x^2 + 1)'],
  ['x^3', [translate(4, 0), stretchX(2)], '(x/2 - 4)^3'], ['x^3', [stretchX(2), translate(4, 0)], '((x - 4)/2)^3'],
  ['x^2', [translate(0, 1), stretchY(2)], '2(x^2 + 1)'], ['x^2', [stretchY(2), translate(0, 1)], '2x^2 + 1'], ['x^2', [], 'x^2'],
];
RESULTS.forEach(([start, steps, result]) => {
  packageTest('WP8', `${start} after ${steps.map((step) => step.kind).join(', ') || 'nothing'} is ${result}`, () =>
    assertSameFunction(applySteps(bodyOf(start), steps), result, [-3, -0.5, 0, 1.25, 4]));
});

const WORDS: readonly (readonly [TransformStep, string, string])[] = [
  [translate(3, 0), 'y = f(x - 3)', 'Translation 3 units right'], [translate(-2, 0), 'y = f(x + 2)', 'Translation 2 units left'],
  [translate(0, 5), 'y = f(x) + 5', 'Translation 5 units up'], [translate(0, -1), 'y = f(x) - 1', 'Translation 1 unit down'],
  [translate(3, -2), 'y = f(x - 3) - 2', 'Translation 3 units right and 2 units down'],
  [stretchX(0.5), 'y = f(2x)', 'Stretch parallel to the x-axis, scale factor 1/2'], [stretchX(2 / 3), 'y = f(3x/2)', 'Stretch parallel to the x-axis, scale factor 2/3'], [stretchX(3), 'y = f(x/3)', 'Stretch parallel to the x-axis, scale factor 3'],
  [stretchY(3), 'y = 3f(x)', 'Stretch parallel to the y-axis, scale factor 3'], [stretchY(0.5), 'y = (1/2)f(x)', 'Stretch parallel to the y-axis, scale factor 1/2'],
  [{ kind: 'reflect-in-x-axis' }, 'y = -f(x)', 'Reflection in the x-axis'], [{ kind: 'reflect-in-y-axis' }, 'y = f(-x)', 'Reflection in the y-axis'],
  [{ kind: 'modulus-of-output' }, 'y = |f(x)|', 'The parts below the x-axis are reflected in it'],
  [{ kind: 'modulus-of-input' }, 'y = f(|x|)', 'The part right of the y-axis is kept and reflected in it'], [{ kind: 'reciprocal' }, 'y = 1/f(x)', 'Reciprocal: each y becomes 1/y'],
];
for (const [step, notation, words] of WORDS) {
  packageTest('WP8', `describes ${notation}`, () => assert.deepEqual(describeStep(step), { notation, words }));
}

packageTest('WP8', 'a moved point is on the moved curve', () => {
  const f = functionOf('x^3 - 2x + 1.5');
  for (const [step] of WORDS) {
    const moved = compile(applySteps(bodyOf('x^3 - 2x + 1.5'), [step]), 'x', {});
    for (const x of [0.5, 1.25, 2]) {
      const point = movePoint({ x, y: f(x) }, step);
      assert.ok(point !== null);
      assertClose(moved(point.x), point.y, 1e-9, step.kind);
    }
  }
  assert.equal(movePoint({ x: 1, y: 0 }, { kind: 'reciprocal' }), null);
  assert.equal(movePoint({ x: -1, y: 3 }, { kind: 'modulus-of-input' }), null);
});

const PIECES: readonly (readonly [string, readonly (readonly [number, number])[]])[] = [
  ['2x + 3', [[-10, 10]]], ['x^3', [[-10, 10]]], ['x^2', [[-10, 0], [0, 10]]], ['1/x', [[-10, 10]]], ['(2x + 1)/(x - 3)', [[-10, 10]]],
  ['|x - 2|', [[-10, 2], [2, 10]]], ['x^3 - 3x', [[-10, -1], [-1, 1], [1, 10]]], ['ln x', [[0, 10]]],
  ['4', []], ['x^(2/3)', [[-10, 0], [0, 10]]], ['√(x^2)', [[-10, 0], [0, 10]]], ['2x + |x|', [[-10, 10]]],
];
for (const [text, pieces] of PIECES) {
  packageTest('WP8', `${text} is one-to-one on ${pieces.length} stretch(es)`, () => {
    const { pieces: found, isOneToOne, isComplete } = oneToOnePieces(bodyOf(text), {}, between(-10, 10));
    assert.equal(isComplete, true);
    assert.equal(isOneToOne, pieces.length === 1);
    assert.equal(found.length, pieces.length);
    pieces.forEach(([from, to], index) => {
      assertClose(found[index]?.from ?? NaN, from, 1e-8, 'from');
      assertClose(found[index]?.to ?? NaN, to, 1e-8, 'to');
    });
  });
}

packageTest('WP8', 'a flat part, a curve cut short and a curve that cannot be followed are told apart', () => {
  const look = (text: string) => oneToOnePieces(bodyOf(text), {}, between(-10, 10));
  const partlyFlat = look('x + |x|');
  assert.equal(partlyFlat.pieces.length, 1);
  assert.deepEqual([partlyFlat.isOneToOne, partlyFlat.isComplete], [false, true]);
  assert.equal(look('√x').isOneToOne, true);
  assert.deepEqual(look('sin(1000x)'), { pieces: [], isOneToOne: false, isComplete: false });
});

const INVERSES: readonly (readonly [string, readonly [number, number], string, readonly number[]])[] = [
  ['2x + 3', [-10, 10], '(x - 3)/2', [-4, 0, 5]], ['x^2 + 1', [0, 10], '√(x - 1)', [1.5, 2, 10]], ['x^2 + 1', [-10, 0], '-√(x - 1)', [1.5, 2, 10]], ['x^3', [-10, 10], '∛x', [-8, 0, 2]],
  ['e^(2x)', [-10, 10], '(ln x)/2', [0.5, 1, 7]], ['ln(x - 1)', [1, 10], 'e^x + 1', [-2, 0, 1]], ['5 - x', [-10, 10], '5 - x', [-1, 0, 9]], ['3/x', [-10, 10], '3/x', [-1, 2, 9]],
  ['sinh x', [-10, 10], 'sinh^-1 x', [-2, 0, 3]], ['tanh x', [-10, 10], 'tanh^-1 x', [-0.5, 0, 0.9]], ['(2x + 1)/(x - 3)', [-10, 10], '(3x + 1)/(x - 2)', [-1, 0, 5]],
  ['x^2 - 4x + 3', [2, 10], '2 + √(x + 1)', [-0.5, 0, 8]], ['x^2 - 4x + 3', [-10, 2], '2 - √(x + 1)', [-0.5, 0, 8]],
  ['cosh x', [0, 10], 'cosh^-1 x', [1.5, 4]], ['cosh x', [-10, 0], '-cosh^-1 x', [1.5, 4]], ['sin x', [-Math.PI / 2, Math.PI / 2], 'sin^-1 x', [-0.5, 0, 0.9]],
  ['sin x', [Math.PI / 2, (3 * Math.PI) / 2], 'π - sin^-1 x', [-0.5, 0, 0.9]], ['|x - 2|', [-10, 2], '2 - x', [0.5, 3]], ['|x - 2|', [2, 10], 'x + 2', [0.5, 3]],
  ['(x^2 - 1)^2', [0, 1], '√(1 - √x)', [0.25, 0.5]], ['(x^2 - 1)^2', [1, 10], '√(1 + √x)', [0.25, 4]],
];
for (const [text, [from, to], inverse, inputs] of INVERSES) {
  packageTest('WP8', `the inverse of ${text} from ${from.toFixed(1)} to ${to.toFixed(1)} is ${inverse}`, () => {
    const found = findInverseFormula(bodyOf(text), 'radians', {}, between(from, to));
    assert.ok(found !== null);
    assertSameFunction(found.formula, inverse, inputs);
  });
}

packageTest('WP8', 'the values taken on a stretch', () => {
  const cases: readonly (readonly [string, number, number, readonly (readonly [number, number])[]])[] = [
    ['x^2 - 4x + 3', 2, 5, [[-1, 8]]], ['2x + |x|', -10, 10, [[-10, 30]]],
    // The values can have a gap, and then so has the domain of the inverse.
    ['1/x', -10, 10, [[-Infinity, -0.1], [0.1, Infinity]]], ['(x^2 - 1)/(x - 1)', 0, 5, [[1, 2], [2, 6]]], ['(2x + 1)/(x - 3)', 4, 10, [[3, 9]]],
    ['sin(1000x)', -10, 10, []],
  ];
  for (const [text, from, to, expected] of cases) {
    const found = valuesOnStretch(bodyOf(text), {}, between(from, to));
    assert.equal(found.length, expected.length, text);
    expected.forEach(([lowest, highest], index) => {
      const values = found[index];
      assert.ok(values !== undefined);
      if (Number.isFinite(lowest)) assertClose(values.from, lowest, 1e-8, `${text}: lowest`);
      else assert.equal(values.from, lowest, text);
      if (Number.isFinite(highest)) assertClose(values.to, highest, 1e-8, `${text}: highest`);
      else assert.equal(values.to, highest, text);
    });
  }
  const eitherSideOfHole = valuesOnStretch(bodyOf('(x^2 - 1)/(x - 1)'), {}, between(0, 5));
  assert.deepEqual(eitherSideOfHole.map(({ includesFrom, includesTo }) => [includesFrom, includesTo]), [[true, false], [false, true]]);
});

packageTest('WP8', 'the function machine, and an honest "no formula"', () => {
  assert.deepEqual(findInverseFormula(bodyOf('2x + 3'), 'radians', {}, between(-10, 10))?.machine, [
    { does: 'multiply by 2', undoneBy: 'divide by 2' }, { does: 'add 3', undoneBy: 'subtract 3' },
  ]);
  const sine = statementOf('sin x');
  assert.ok(sine.kind === 'cartesian');
  assert.deepEqual(findInverseFormula(sine.body, 'degrees', {}, between(-90, 90))?.machine, [{ does: 'sin', undoneBy: 'sin^-1' }]);
  assert.deepEqual(findInverseFormula(bodyOf('(2x + 1)/(x - 3)'), 'radians', {}, between(-10, 10))?.machine, []);
  assert.equal(findInverseFormula(bodyOf('x + e^x'), 'radians', {}, between(-10, 10)), null);
});

packageTest('WP8', 'an exact shift stays exact in the equation', () => {
  assert.equal(toPlainText(applySteps(bodyOf('sin x'), [translate(Math.PI / 6, 0)])), 'sin(x - π/6)');
});
