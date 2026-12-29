// Key features beyond the acceptance tests: every expected answer here is known from the way the curve was built.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFeatures, findIntersections } from '../../src/core/analyse.ts';
import { normaliseAngles } from '../../src/core/evaluate.ts';
import { findZeros } from '../../src/core/find-zeros.ts';
import { restrictTo } from '../../src/core/references.ts';
import { findTroubleSpots, stretchesWithValues } from '../../src/core/trouble-spots.ts';
import type { AngleUnit, Expr, Feature, Interval, ParameterValues } from '../../src/core/types.ts';
import { assertClose, between, statementOf } from '../support/helpers.ts';

/** The curve with its typed domain. */
function curveOf(text: string, unit: AngleUnit = 'radians'): Expr {
  const statement = statementOf(text);
  assert.ok(statement.kind === 'cartesian', text);
  return restrictTo(normaliseAngles(statement.body, unit), statement.domain);
}

const rounded = (value: number): string => String(Number(value.toPrecision(6)));

/** Short enough to compare by eye: "root 2 touches", "maximum 1 4", "asymptote y = 2x + 1 both". */
function inShort(feature: Feature): string {
  switch (feature.kind) {
    case 'root': return `root ${rounded(feature.x)}${feature.touches ? ' touches' : ''}`;
    case 'y-intercept': return `y-intercept ${rounded(feature.y)}`;
    case 'turning-point': return `${feature.nature} ${rounded(feature.x)} ${rounded(feature.y)}`;
    case 'inflection': return `${feature.stationary ? 'stationary ' : ''}inflection ${rounded(feature.x)} ${rounded(feature.y)}`;
    case 'corner':
    case 'hole': return `${feature.kind} ${rounded(feature.x)} ${rounded(feature.y)}`;
    case 'vertical-asymptote': return `asymptote x = ${rounded(feature.x)}`;
    case 'end-asymptote': return `asymptote y = ${rounded(feature.gradient)}x + ${rounded(feature.intercept)} ${feature.side}`;
    default: {
      const unreachable: never = feature;
      return unreachable;
    }
  }
}

interface Look { readonly range?: Interval; readonly parameters?: ParameterValues; readonly unit?: AngleUnit }

function assertFeatures(text: string, expected: readonly string[], { range = between(-10, 10), parameters = {}, unit = 'radians' }: Look = {}): void {
  const { features, tooMany } = findFeatures(curveOf(text, unit), parameters, range);
  const message = `${text} ${JSON.stringify(parameters)} from ${range.from} to ${range.to}`;
  assert.deepEqual(features.map(inShort), expected, message);
  assert.deepEqual(tooMany, [], message);
}

test('a zero of a high power is one touch or one crossing, not a cluster', () => {
  assertFeatures('(x - 2)^10', ['root 2 touches', 'y-intercept 1024', 'minimum 2 0']);
  assertFeatures('x^3 - 0.3x^2 + 0.03x - 0.001', ['root 0.1', 'y-intercept -0.001', 'stationary inflection 0.1 0']);
  assertFeatures('x^5 - 5x^4 + 10x^3 - 10x^2 + 5x - 1', ['root 1', 'y-intercept -1', 'stationary inflection 1 0']);
});

test('two roots very close together are both found', () => {
  assertFeatures('(x - 1)(x - 1.001)', ['root 1', 'root 1.001', 'y-intercept 1.001', 'minimum 1.0005 -2.5e-7']);
  assertFeatures('(x - 1)(x - 1.001)', ['root 1', 'root 1.001', 'y-intercept 1.001', 'minimum 1.0005 -2.5e-7'], { range: between(-1000, 1000) });
});

test('a modulus that leaves the curve smooth is a turning point, and one that does not is a corner', () => {
  assertFeatures('|x|^(3/2)', ['root 0 touches', 'y-intercept 0', 'minimum 0 0']);
  assertFeatures('x|x|^3 + x', ['root 0', 'y-intercept 0', 'inflection 0 0']);
  assertFeatures('|x|^(1/3)', ['root 0 touches', 'y-intercept 0', 'corner 0 0']);
  assertFeatures('\u221A(x^2 - 2x + 1)', ['root 1 touches', 'y-intercept 1', 'corner 1 0']);
});

test('a gap inside a fraction in a fraction is a hole', () => {
  assertFeatures('1/(1 + 1/x)', ['hole 0 0', 'asymptote x = -1', 'asymptote y = 0x + 1 both']);
});

test('a wave has no end asymptote, in radians or in degrees', () => {
  const waves = ['sin x', 'cos(2x) - 1/2', 'sin x cos x', '3sin(6x + 30)', 'cos(18x + 45)', 'sin(9x) + x', 'cos(\u03C0x)', '\u221A(sin x + 2)'];
  for (const text of waves) {
    for (const unit of ['degrees', 'radians'] as const) {
      const { features } = findFeatures(curveOf(text, unit), {}, between(-5, 5));
      assert.ok(!features.some(({ kind }) => kind === 'end-asymptote'), `${text} in ${unit}`);
    }
  }
});

test('a curve that dies away slowly still has its asymptote, and one that never settles has none', () => {
  assertFeatures('(ln x)/\u221Ax', ['root 1', 'maximum 7.38906 0.735759', 'asymptote x = 0', 'asymptote y = 0x + 0 right']);
  assertFeatures('5 - x^(1/9) for x > 0', [], { range: between(1, 10) });
});

test('a curve on its way to 0 is not mistaken for an asymptote, however its fraction is written', () => {
  // (x + 0.9)^2 (x + 1.1)(x + 1.2)^3 (x + 5.7) / ((x + 1.2)(x - 7.2)), multiplied out
  const text = '(x^7 + 12.3x^6 + 55.74x^5 + 129.77x^4 + 172.7073x^3 + 133.39755x^2 + 55.852632x + 9.8323632)/(x^2 - 6x - 8.64)';
  const asymptotes = findFeatures(curveOf(text), {}, between(-37.3, 22.1)).features.filter(({ kind }) => kind === 'vertical-asymptote');
  assert.deepEqual(asymptotes.map(inShort), ['asymptote x = 7.2']);
});

test('sliders can change what kind of curve it is', () => {
  assertFeatures('x^a', ['y-intercept 1'], { parameters: { a: 0 } });
  assertFeatures('x^a', ['root 0', 'y-intercept 0'], { parameters: { a: 1 } });
  assertFeatures('x^a', ['root 0 touches', 'y-intercept 0', 'minimum 0 0'], { parameters: { a: 2 } });
  assertFeatures('x^a', ['asymptote x = 0', 'asymptote y = 0x + 0 both'], { parameters: { a: -1 } });
  assertFeatures('(x - a)/(x - 1)', ['y-intercept 1', 'hole 1 1'], { parameters: { a: 1 } });
  assertFeatures('x/a', [], { parameters: { a: 0 } });
});

test('a typed domain has roots at its closed ends and nothing at its open ones', () => {
  assertFeatures('sin(3x) for 0 <= x < 2\u03C0/3', ['root 0', 'root 1.0472', 'y-intercept 0', 'maximum 0.523599 1', 'minimum 1.5708 -1', 'inflection 1.0472 0']);
  assertFeatures('x(x - 1) for 0 < x < 1', ['minimum 0.5 -0.25']);
  assertFeatures('1/x for 0 < x <= 1', ['asymptote x = 0']);
});

test('the ends of the range count only if they are included', () => {
  assertFeatures('x^2 - 1', ['root -1', 'root 1', 'y-intercept -1', 'minimum 0 -1'], { range: between(-1, 1) });
  assertFeatures('x^2 - 1', ['y-intercept -1', 'minimum 0 -1'], { range: { from: -1, to: 1, includesFrom: false, includesTo: false } });
});

test('a feature does not come or go when the range changes', () => {
  const curves: readonly (readonly [string, readonly string[]])[] = [
    ['(x + 2)(x - 1)^2/(x - 3)', ['root -2', 'root 1 touches', 'y-intercept -0.666667', 'asymptote x = 3']],
    ['x^2 - 0.0001', ['root -0.01', 'root 0.01', 'y-intercept -0.0001', 'minimum 0 -0.0001']],
    ['1/(x^2 - 4)', ['y-intercept -0.25', 'maximum 0 -0.25', 'asymptote x = -2', 'asymptote x = 2', 'asymptote y = 0x + 0 both']],
    ['x e^-x', ['root 0', 'y-intercept 0', 'maximum 1 0.367879', 'inflection 2 0.270671', 'asymptote y = 0x + 0 right']],
  ];
  const ranges = [between(-10, 10), between(-3.3, 4.1), between(-47, 80), between(-1000, 1000), between(-100_000, 90_000)];
  for (const [text, expected] of curves) {
    for (const range of ranges) {
      const found = new Set(findFeatures(curveOf(text), {}, range).features.map(inShort));
      for (const feature of expected) assert.ok(found.has(feature), `${text} from ${range.from} to ${range.to}: ${feature}`);
    }
  }
});

test('features too many to find are reported as too many, never as none', () => {
  const { tooMany } = findFeatures(curveOf('|sin x|'), {}, between(-100_000, 100_000));
  assert.deepEqual(tooMany, ['root', 'turning-point', 'inflection', 'corner']);
});

/** Always the same numbers, so that a failure can be repeated. */
function numbersFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

test('fractions built from chosen roots give back exactly those roots, holes and asymptotes', () => {
  const next = numbersFrom(20_261);
  const pick = (values: number[]): number => values.splice(Math.floor(next() * values.length), 1)[0] ?? 0;
  const factor = (zero: number, power: number): string => `(x ${zero < 0 ? '+' : '-'} ${Math.abs(zero)})^${power}`;
  for (let round = 0; round < 60; round += 1) {
    const free = Array.from({ length: 40 }, (_, index) => (index - 20) / 4);
    const roots = [pick(free), pick(free), pick(free)].map((x) => ({ x, power: 1 + Math.floor(next() * 3) }));
    const [hole, pole] = [pick(free), pick(free)];
    const text = `${roots.map(({ x, power }) => factor(x, power)).join('')}${factor(hole, 1)}/(${factor(pole, 1)}${factor(hole, 1)})`;
    const { features } = findFeatures(curveOf(text), {}, between(-10, 10));
    const found = features.map(inShort).filter((feature) => /^(root|asymptote x)/.test(feature));
    const sorted = roots.toSorted((first, second) => first.x - second.x);
    assert.deepEqual(found, [...sorted.map(({ x, power }) => `root ${x}${power % 2 === 0 ? ' touches' : ''}`), `asymptote x = ${pole}`], text);
    assert.deepEqual(features.flatMap((feature) => (feature.kind === 'hole' ? [feature.x] : [])), [hole], text);
  }
});

test('where two curves meet', () => {
  const meet = (first: string, second: string): readonly string[] =>
    findIntersections(curveOf(first), curveOf(second), {}, between(-10, 10)).map(({ x, y }) => `${rounded(x)} ${rounded(y)}`);
  assert.deepEqual(meet('x^2', '2x - 1'), ['1 1']);
  assert.deepEqual(meet('\u221A(4 - x^2)', 'x - 2'), ['2 0']);
  assert.deepEqual(meet('(x + 1)^2', 'x^2 + 2x + 1'), [], 'the same curve');
  assert.deepEqual(meet('|x|', 'x'), [], 'the same for half its length');
  assert.deepEqual(meet('(x^2 - 1)/(x - 1)', '2'), [], 'they would meet at a hole');
  assert.deepEqual(meet('x^2 for x > 0', 'x'), ['1 1'], 'the domain leaves out 0');
});

test('findZeros: a cut can be a zero, but a pole is not one', () => {
  const zeros = (f: (x: number) => number, derivative: (x: number) => number, cuts: readonly number[]): readonly { x: number; changesSign: boolean }[] =>
    findZeros(f, derivative, between(-5, 5), cuts);
  assert.deepEqual(zeros(Math.abs, Math.sign, [0]), [{ x: 0, changesSign: false }]);
  assert.deepEqual(zeros((x) => 1 / x, (x) => -1 / x ** 2, [0]), []);
  const poles = [-1.5, -0.5, 0.5, 1.5].map((turns) => turns * Math.PI);
  const zerosOfTan = zeros(Math.tan, (x) => 1 / Math.cos(x) ** 2, poles);
  assert.equal(zerosOfTan.length, 3);
  zerosOfTan.forEach(({ x }, index) => assertClose(x, (index - 1) * Math.PI, 1e-12, 'tan'));
  assert.deepEqual(zeros(() => 0, () => 0, []), []);
  assert.deepEqual(zeros((x) => x * x - 4, (x) => 2 * x, [3, 0, 0, NaN, Infinity]), [{ x: -2, changesSign: true }, { x: 2, changesSign: true }]);
});

test('findZeros has no limit on how many', () => {
  assert.equal(findZeros(Math.sin, Math.cos, between(0, 3000), []).length, 955);
});

test('stretches with values stop where the curve does, even if it starts again beyond the range', () => {
  const stretches = stretchesWithValues(curveOf('\u221A(sin x)'), {}, between(1, 10));
  assert.equal(stretches.length, 2);
  assertClose(stretches[0]?.to ?? NaN, Math.PI, 1e-12, 'end of the first');
  assertClose(stretches[1]?.from ?? NaN, 2 * Math.PI, 1e-12, 'start of the second');
  assertClose(stretches[1]?.to ?? NaN, 3 * Math.PI, 1e-12, 'end of the second');
});

test('a curve drawn sideways or in theta is searched along its own letter', () => {
  const sideways = statementOf('x = 1/(y - 2)');
  assert.ok(sideways.kind === 'sideways');
  assert.deepEqual(findTroubleSpots(sideways.body, {}, between(-10, 10)), [{ x: 2, kind: 'asymptote' }]);
});

test('no range and no line, however strange, stops it or slows it down for long', () => {
  const lines = ['tan(tan(tan(tan(tan x))))', `${'sin('.repeat(38)}x${')'.repeat(38)}`, `${'1/(x+'.repeat(30)}x${')'.repeat(30)}`, 'tan(100000x)', 'x^x^x^x', '1/0', 'x^1000'];
  const ranges = [between(-10, 10), between(0, 0), between(5, -5), between(NaN, 1), between(-Infinity, Infinity), between(1, 1 + 1e-15), between(-1e300, 1e300)];
  for (const line of lines) {
    for (const range of ranges) {
      const startMs = performance.now();
      const { features } = findFeatures(curveOf(line), {}, range);
      // Generous, because the machine may be busy. It is under half a second when it is not.
      assert.ok(performance.now() - startMs < 5000, `${line} from ${range.from} to ${range.to}`);
      for (const feature of features) if ('x' in feature) assert.ok(Number.isFinite(feature.x), line);
    }
  }
  assert.deepEqual(findFeatures(curveOf('x^2'), {}, between(5, -5)), { features: [], tooMany: [] });
});
