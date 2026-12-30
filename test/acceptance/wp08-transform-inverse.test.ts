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
  // A decimal the student typed stays a decimal. A number that is neither exact nor short has 3 figures.
  [translate(0.37, 0), 'y = f(x - 0.37)', 'Translation 0.37 units right'], [translate(0, 0.005), 'y = f(x) + 0.005', 'Translation 0.005 units up'],
  [translate(0, 1.999), 'y = f(x) + 1.999', 'Translation 1.999 units up'], [translate(0, 0.123456789), 'y = f(x) + 0.123', 'Translation ≈ 0.123 units up'],
  [stretchX(0.37), 'y = f(x/0.37)', 'Stretch parallel to the x-axis, scale factor 0.37'], [stretchX(0.005), 'y = f(200x)', 'Stretch parallel to the x-axis, scale factor 0.005'],
  [stretchX(1 / Math.E), 'y = f(ex)', 'Stretch parallel to the x-axis, scale factor 1/e'], [stretchY(0.37), 'y = 0.37f(x)', 'Stretch parallel to the y-axis, scale factor 0.37'],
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

packageTest('WP8', 'heights close together are not the same height', () => {
  for (const [text, end] of [['cosech(3x)', 10], ['cosech x', 29], ['1/sinh(2x)', 14], ['1/x^5', 300]] as const) {
    const { pieces, isOneToOne, isComplete } = oneToOnePieces(bodyOf(text), {}, between(-end, end));
    assert.deepEqual([pieces.length, isOneToOne, isComplete], [1, true, true], text);
  }
});

packageTest('WP8', 'a height at π, which a computer cannot hold exactly, is still the height it should be', () => {
  const half = Math.PI / 2;
  const notOneToOne = [
    ['tan x', 0, Math.PI], ['tan x', -Math.PI, 0], ['tan x', Math.PI, 2 * Math.PI], ['2tan x', 0, Math.PI], ['(tan x)^3', 0, Math.PI], ['x tan x', 0, Math.PI],
    ['cot x', -half, half], ['cos x/sin x', -half, half],
  ] as const;
  for (const [text, from, to] of notOneToOne) {
    const { pieces, isOneToOne, isComplete } = oneToOnePieces(bodyOf(text), {}, between(from, to));
    assert.deepEqual([pieces.length, isOneToOne, isComplete], [2, false, true], `${text} from ${from}`);
  }
  const oneToOne = [
    ['1/tan x', 0, Math.PI], ['1/tan x', 0.1, 3], ['1/tan x', -half, half], ['1/sec x', 0, Math.PI], ['1/cot x', 0.1, 1.5], ['sin x/tan x', 0, Math.PI],
    ['1/(1 + tan x)', -half, half], ['1/(2 + tan x)', -half, half], ['tan x', -half, half], ['cot x', 0, Math.PI], ['cos x', 0, Math.PI], ['cos x', Math.PI, 2 * Math.PI],
  ] as const;
  for (const [text, from, to] of oneToOne) {
    const { pieces, isOneToOne, isComplete } = oneToOnePieces(bodyOf(text), {}, between(from, to));
    assert.deepEqual([pieces.length, isOneToOne, isComplete], [1, true, true], `${text} from ${from}`);
  }
  const [left, right] = oneToOnePieces(bodyOf('tan x'), {}, between(0, Math.PI)).pieces;
  assert.ok(left !== undefined && right !== undefined);
  assertSameFunction(findInverseFormula(bodyOf('tan x'), 'radians', {}, left)?.formula ?? bodyOf('0'), 'tan^-1 x', [0.5, 1, 7]);
  assertSameFunction(findInverseFormula(bodyOf('tan x'), 'radians', {}, right)?.formula ?? bodyOf('0'), 'tan^-1 x + π', [-0.5, -1, -7]);
});

packageTest('WP8', 'a turning point on an asymptote is a value the curve takes', () => {
  const cases = [['(x - 20)^2 e^(-x)', 0, 20], ['(x - 10)^2 e^(-x^2)', (10 - Math.sqrt(104)) / 2, 10], ['(1 + sin x)e^(-x)', 6 * Math.PI, 7.5 * Math.PI]] as const;
  for (const [text, from, to] of cases) {
    const [values, ...others] = valuesOnStretch(bodyOf(text), {}, between(from, to));
    assert.equal(others.length, 0, text);
    assertClose(values?.from ?? NaN, 0, 1e-9, text);
    assert.equal(values?.includesFrom, true, text);
  }
});

packageTest('WP8', 'a curve is never called one-to-one, or not, on the strength of a guess', () => {
  // 9.9 and about 4.7e-13 both give -0.03523.
  assert.equal(oneToOnePieces(bodyOf('1/ln x - x/21'), {}, between(-10, 10)).isOneToOne, false);
  for (const [text, end] of [['sinh(x^3)', 200], ['sinh(x^5)', 100]] as const) {
    const { isOneToOne, isComplete } = oneToOnePieces(bodyOf(text), {}, between(-end, end));
    assert.ok(isOneToOne || !isComplete, text);
  }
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

packageTest('WP8', 'a height that a curve only creeps up to is right, or none is given', () => {
  const cases: readonly (readonly [string, number])[] = [
    ['1/ln x', 0], ['1/log x', 0], ['1/(ln x)^2', 0], ['e^(1/ln x)', 1], ['(ln x)/(1 + ln x)', 1], ['tan^-1(ln x)', -Math.PI / 2],
  ];
  for (const [text, height] of cases) {
    const values = valuesOnStretch(bodyOf(text), {}, between(-10, 10));
    const ends = values.flatMap(({ from, to }) => [from, to]);
    assert.ok(values.length === 0 || ends.some((end) => Math.abs(end - height) < 1e-9), `${text}: ${ends.join(', ')}`);
    const f = functionOf(text);
    for (const x of [1e-300, 1e-100, 1e-10, 0.01, 0.5, 2, 9]) {
      assert.ok(values.length === 0 || values.some(({ from, to }) => from <= f(x) && f(x) <= to), `${text} takes the value ${f(x)}`);
    }
  }
});

packageTest('WP8', 'a height that a curve has settled on is given exactly, and is never taken', () => {
  for (const end of [15, 18, 20, 22, 40]) {
    const only = (text: string) => valuesOnStretch(bodyOf(text), {}, between(-end, end)).map(({ from, to, includesFrom, includesTo }) => [from, to, includesFrom, includesTo]);
    assert.deepEqual(only('tanh x'), [[-1, 1, false, false]], `tanh x to ${end}`);
    assert.deepEqual(only('coth x'), [[-Infinity, -1, false, false], [1, Infinity, false, false]], `coth x to ${end}`);
    assert.deepEqual(only('e^(-x^2)'), [[0, 1, false, true]], `e^(-x^2) to ${end}`);
  }
  // At the edge of the screen a curve that is still moving does take its value.
  assert.deepEqual(valuesOnStretch(bodyOf('x^2'), {}, between(0, 10)).map(({ includesFrom, includesTo }) => [includesFrom, includesTo]), [[true, true]]);
});

/** Each piece of a curve, with whether it holds its own ends, and the values it takes. */
function piecesAndValues(text: string, from: number, to: number) {
  return oneToOnePieces(bodyOf(text), {}, between(from, to)).pieces.map((piece) => ({ piece, values: valuesOnStretch(bodyOf(text), {}, piece) }));
}

packageTest('WP8', 'a square root holds the 0 where it starts or stops, wherever that is', () => {
  for (let k = 1; k <= 20; k += 1) {
    const root = Math.sqrt(k);
    const [left, right, ...others] = piecesAndValues(`√(${k} - x^2)`, -10, 10);
    assert.ok(left !== undefined && right !== undefined && others.length === 0, `√(${k} - x^2) has two pieces`);
    for (const { piece, values } of [left, right]) {
      assert.deepEqual([piece.includesFrom, piece.includesTo], [true, true], `√(${k} - x^2) holds its ends`);
      assert.deepEqual(values.map(({ from, includesFrom, includesTo }) => [from, includesFrom, includesTo]), [[0, true, true]], `√(${k} - x^2)`);
      assertClose(values[0]?.to ?? NaN, root, 1e-12, `the top of √(${k} - x^2)`);
    }
    assertClose(left.piece.from, -root, 1e-12, 'left end');
    assertClose(right.piece.to, root, 1e-12, 'right end');

    const outside = piecesAndValues(`√(x^2 - ${k})`, -10, 10);
    assert.equal(outside.length, 2, `√(x^2 - ${k}) has two pieces`);
    for (const { piece, values } of outside) {
      assert.deepEqual([piece.includesFrom, piece.includesTo], [true, true], `√(x^2 - ${k}) holds its ends`);
      assert.deepEqual(values.map(({ from, includesFrom, includesTo }) => [from, includesFrom, includesTo]), [[0, true, true]], `√(x^2 - ${k})`);
    }
    // A range that stops at the edge itself, as a student may set it.
    assert.deepEqual(valuesOnStretch(bodyOf(`√(${k} - x^2)`), {}, between(0, root)).map(({ from, includesFrom }) => [from, includesFrom]), [[0, true]], `√(${k} - x^2) from 0 to √${k}`);
  }
});

packageTest('WP8', 'the height at the edge of a root or an inverse function is exact and is taken', () => {
  const lowest = (text: string, from: number, to: number) => piecesAndValues(text, from, to).map(({ values }) => [values[0]?.from, values[0]?.includesFrom]);
  assert.deepEqual(lowest('√(3 - x^2)', 0, 3), [[0, true]]);
  assert.deepEqual(lowest('2√(7 - x^2) + 1', 0, 10), [[1, true]]);
  assert.deepEqual(lowest('(5 - x^2)^(1/4)', 0, 10), [[0, true]]);
  assert.deepEqual(lowest('(x^2 - 3)^(3/2)', 0, 10), [[0, true]]);
  assert.deepEqual(lowest('√(sin x)', 0, Math.PI), [[0, true], [0, true]]);
  assert.deepEqual(lowest('√(2sin x - 1)', 0, Math.PI), [[0, true], [0, true]]);
  const highest = (text: string, from: number, to: number) => piecesAndValues(text, from, to).map(({ values }) => [values.at(-1)?.to, values.at(-1)?.includesTo]);
  assert.deepEqual(highest('-√(5 - x^2)', 0, 10), [[0, true]]);
  assert.deepEqual(highest('4 - √(x^2 - 3)', 0, 10), [[4, true]]);
  const [arc] = piecesAndValues('sin^-1(x/√5)', -10, 10);
  assertClose(arc?.values[0]?.from ?? NaN, -Math.PI / 2, 1e-12, 'lowest of sin^-1');
  assertClose(arc?.values[0]?.to ?? NaN, Math.PI / 2, 1e-12, 'highest of sin^-1');
  assert.deepEqual([arc?.values[0]?.includesFrom, arc?.values[0]?.includesTo, arc?.piece.includesFrom, arc?.piece.includesTo], [true, true, true, true]);
});

packageTest('WP8', 'an edge that the curve only comes close to is still left out', () => {
  // ln has no value at 0, so neither do these, though the curve comes to a height there.
  for (const [text, from, to] of [['x ln x', 0, 0.3], ['(5 - x^2)ln(5 - x^2)', 2.2, 3], ['√(5 - x^2)ln(5 - x^2)', 2.23, 3]] as const) {
    const ends = piecesAndValues(text, from, to).map(({ values }) => [values.at(-1)?.to, values.at(-1)?.includesTo]);
    // The last one may say "can't tell": it comes to 0 too slowly.
    assert.ok(ends.length > 0 || text.startsWith('√'), `${text} has pieces`);
    assert.ok(ends.every(([height, isTaken]) => height !== 0 || isTaken === false), `${text} never takes the value 0`);
  }
  for (const { piece, values } of piecesAndValues('1/√(5 - x^2)', -10, 10)) {
    assert.equal(piece.includesFrom && piece.includesTo, false);
    assert.deepEqual([values.at(-1)?.to, values.at(-1)?.includesTo], [Infinity, false]);
  }
});

packageTest('WP8', 'an asymptote of any function is one, wherever it falls', () => {
  // [lowest, highest, whether each is taken] for each interval of y-values, on a curve that is one-to-one.
  const cases: readonly (readonly [string, number, number, readonly (readonly [number, number, boolean, boolean])[]])[] = [
    ['coth(x^2 - 2)', 0, 5, [[-Infinity, -1 / Math.tanh(2), false, true], [1, Infinity, false, false]]],
    ['cosech(x^2 - 3)', 0, 5, [[-Infinity, -1 / Math.sinh(3), false, true], [0, Infinity, false, false]]],
    ['cosech^-1(x^2 - 2)', 0, 5, [[-Infinity, -Math.asinh(1 / 2), false, true], [Math.asinh(1 / 23), Infinity, true, false]]],
    ['coth(e^x - 2)', 0, 5, [[-Infinity, -1 / Math.tanh(1), false, true], [1, Infinity, false, false]]],
    ['√(coth(x^2 - 2))', 0, 5, [[1, Infinity, false, false]]],
    ['tan^-1(coth(x^2 - 2))', 0, 5, [[-Math.PI / 2, -Math.atan(1 / Math.tanh(2)), false, true], [Math.PI / 4, Math.PI / 2, false, false]]],
  ];
  for (const [text, from, to, expected] of cases) {
    assert.equal(oneToOnePieces(bodyOf(text), {}, between(from, to)).pieces.length, 1, `${text} is one-to-one`);
    const values = valuesOnStretch(bodyOf(text), {}, between(from, to));
    assert.deepEqual(values.map(({ includesFrom, includesTo }) => [includesFrom, includesTo]), expected.map(([, , low, high]) => [low, high]), text);
    for (const [index, [low, high]] of expected.entries()) {
      for (const [given, right] of [[values[index]?.from, low], [values[index]?.to, high]] as const) {
        if (Number.isFinite(right)) assertClose(given ?? NaN, right, 1e-9, text);
        else assert.equal(given, right, text);
      }
    }
  }
  for (const { values } of piecesAndValues('coth(sin x)', 0.1, 6)) {
    for (const { from, to } of values) {
      for (const height of [from, to]) assert.ok(!Number.isFinite(height) || Math.abs(height) < 11, `coth(sin x) has no end at ${height}`);
    }
  }
});

packageTest('WP8', 'a small height that is really there is not called 0', () => {
  const lowest = (text: string, from: number, to: number) => valuesOnStretch(bodyOf(text), {}, between(from, to))[0]?.from ?? NaN;
  assertClose(lowest('√(5 - x^2)', 0, 2.236), Math.sqrt(5 - 2.236 ** 2), 1e-9, '√(5 - x^2) at 2.236');
  assertClose(lowest('√(5 - x^2)', 0, 2.23606797) / Math.sqrt((Math.sqrt(5) - 2.23606797) * 2 * Math.sqrt(5)), 1, 1e-6, '√(5 - x^2) at 2.23606797');
  assertClose(lowest('√(x^2 + 10^-12)', 0, 3) / 1e-6, 1, 1e-6, '√(x^2 + 10^-12)');
  assertClose(lowest('e^x', -20, 0) / Math.exp(-20), 1, 1e-9, 'e^x at -20');
});

packageTest('WP8', 'a break too small to see is a break, however far from 0', () => {
  assert.equal(oneToOnePieces(bodyOf('x - 10^-9|x - 1000|/(x - 1000)'), {}, between(990, 1010)).pieces.length, 2);
  assert.equal(oneToOnePieces(bodyOf('tan x'), {}, between(100 * Math.PI, 101 * Math.PI)).pieces.length, 2);
});

packageTest('WP8', 'no rounding shows in a formula', () => {
  const longNumber = /\d\.\d{7}/;
  let count = 0;
  for (let b = -3; b <= 3; b += 0.3) {
    for (let c = -2; c <= 2; c += 0.5) {
      for (const a of [1, 2, -0.5]) {
        const middle = -Number(b.toFixed(1)) / (2 * a);
        const text = `${a}x^2 + ${b.toFixed(1)}x + ${c.toFixed(1)}`;
        const formula = findInverseFormula(bodyOf(text), 'radians', {}, between(middle, 10))?.formula;
        assert.ok(formula !== undefined, text);
        assert.doesNotMatch(toPlainText(formula), longNumber, text);
        count += 1;
      }
    }
  }
  assert.ok(count > 500);
  assert.equal(toPlainText(findInverseFormula(bodyOf('x^2 - 2.7x - 2'), 'radians', {}, between(1.35, 10))?.formula ?? bodyOf('0x')), '1.35 + √(x + 3.8225)');
  // No exact form: no formula, rather than a rounded one that looks exact.
  const irrational = findInverseFormula(bodyOf('x^2 + πx'), 'radians', {}, between(0, 10));
  assert.ok(irrational === null || !longNumber.test(toPlainText(irrational.formula)));
});

packageTest('WP8', 'the words of a machine for powers', () => {
  const words = (text: string) => findInverseFormula(bodyOf(text), 'radians', {}, between(0.5, 4))?.machine;
  assert.deepEqual(words('x^-1'), [{ does: 'raise to the power -1', undoneBy: 'raise to the power -1' }]);
  assert.deepEqual(words('x^(-1/2)'), [{ does: 'raise to the power -1/2', undoneBy: 'raise to the power -2' }]);
  assert.deepEqual(words('x^-3'), [{ does: 'raise to the power -3', undoneBy: 'cube root of 1 over it' }]);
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
