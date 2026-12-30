// Key features beyond the acceptance tests: every expected answer here is known from the way the curve was built.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFeatures, findIntersections, findZeros } from '../../src/core/analyse.ts';
import { tidied } from '../../src/core/analyse-ends.ts';
import { normaliseAngles } from '../../src/core/evaluate.ts';
import { scanForZeros } from '../../src/core/find-zeros-scan.ts';
import { restrictTo } from '../../src/core/references.ts';
import { readerOf } from '../../src/core/trouble-spots-reading.ts';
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
    findIntersections(curveOf(first), curveOf(second), {}, between(-10, 10)).points.map(({ x, y }) => `${rounded(x)} ${rounded(y)}`);
  assert.deepEqual(meet('x^2', '2x - 1'), ['1 1']);
  assert.deepEqual(meet('\u221A(4 - x^2)', 'x - 2'), ['2 0']);
  assert.deepEqual(meet('(x + 1)^2', 'x^2 + 2x + 1'), [], 'the same curve');
  assert.deepEqual(meet('|x|', 'x'), [], 'the same for half its length');
  assert.deepEqual(meet('(x^2 - 1)/(x - 1)', '2'), [], 'they would meet at a hole');
  assert.deepEqual(meet('x^2 for x > 0', 'x'), ['1 1'], 'the domain leaves out 0');
});

const zerosOf = (text: string, range: Interval = between(-5, 5)) => findZeros(curveOf(text), {}, range);
/** "0 crosses", "2 touches". */
const zerosInShort = (text: string, range?: Interval): readonly string[] =>
  zerosOf(text, range).zeros.map(({ x, changesSign }) => `${rounded(x)} ${changesSign ? 'crosses' : 'touches'}`);

test('findZeros: a flat crossing is found, and a touching zero does not cross', () => {
  assert.deepEqual(zerosInShort('x^3', between(-1, 2)), ['0 crosses']);
  assert.deepEqual(zerosInShort('x^5', between(-1, 2)), ['0 crosses']);
  assert.deepEqual(zerosInShort('(x - 2)^2'), ['2 touches']);
});

test('findZeros: a pole is not a zero, and a corner or the start of a curve can be one', () => {
  assert.deepEqual(zerosInShort('1/x'), []);
  assert.deepEqual(zerosInShort('tan x', between(-4, 4)), ['-3.14159 crosses', '0 crosses', '3.14159 crosses']);
  assert.deepEqual(zerosInShort('|x - 1|'), ['1 touches']);
  assert.deepEqual(zerosInShort('\u221A(x - 1)'), ['1 crosses'], 'the curve has one side only there');
});

test('findZeros has no limit on how many, and uses the sliders', () => {
  const { zeros, isComplete } = zerosOf('sin x', between(0, 300));
  assert.equal(zeros.length, 96, 'from 0 to 95 pi');
  assert.equal(isComplete, true);
  assert.deepEqual(findZeros(curveOf('x^2 - a'), { a: 4 }, between(-5, 5)).zeros.map(({ x }) => x), [-2, 2]);
});

test('findZeros says when some may be missing, and an empty range has none', () => {
  assert.equal(zerosOf('sin(100000x)', between(-10, 10)).isComplete, false);
  assert.equal(zerosOf('x - 1', between(-1e300, 1e300)).isComplete, false);
  assert.equal(zerosOf('f(x)').isComplete, false);
  assert.deepEqual(zerosOf('x', between(5, -5)), { zeros: [], isComplete: true });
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
  assert.deepEqual(findTroubleSpots(sideways.body, {}, between(-10, 10)).spots, [{ x: 2, kind: 'asymptote' }]);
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

/** What is found of the kinds named, in short, with "?" and the kind for any that could not be searched for fully. */
function foundOf(kinds: readonly Feature['kind'][], text: string, { range = between(-10, 10), parameters = {}, unit = 'radians' }: Look = {}): readonly string[] {
  const { features, tooMany } = findFeatures(curveOf(text, unit), parameters, range);
  return [...features.filter(({ kind }) => kinds.includes(kind)).map(inShort), ...tooMany.filter((kind) => kinds.includes(kind)).map((kind) => `? ${kind}`)];
}

/** Each curve with all that should be found of these kinds. */
function assertFound(kinds: readonly Feature['kind'][], expected: readonly (readonly [string, readonly string[]])[], look: Look = {}): void {
  for (const [text, features] of expected) assert.deepEqual(foundOf(kinds, text, look), features, text);
}

test('where a curve settles, at each end', () => {
  assertFound(['end-asymptote'], [
    ['ln(x + \u221A(x^2 + 1))', []],
    ['x + 1/x + (sin x)/x^2', ['asymptote y = 1x + 0 both']],
    ['ln(2^x + 3^x)', ['asymptote y = 0.693147x + 0 left', 'asymptote y = 1.09861x + 0 right']],
    ['e^(x - 600)/(1 + e^(x - 600))', ['asymptote y = 0x + 0 left', 'asymptote y = 0x + 1 right']],
    ['(1 + 1/x)^x', ['asymptote y = 0x + 2.71828 both']],
    ['x + e^(-0.5(x - 3)^2)', ['asymptote y = 1x + 0 both']],
    ['(x^4 + 10.8x^3 + 35.8x^2 + 32.4x - 8)/(3x^4 + 13.5x^3 + 18x^2 + 13.5x + 15)', ['asymptote y = 0x + 0.333333 both']],
  ]);
});

test('a wave that dies away settles, and one that does not is known not to', () => {
  assertFound(['end-asymptote'], [
    ['(sin x)/x', ['asymptote y = 0x + 0 both']],
    ['x + sin x', []],
    ['sin(e^x)', ['asymptote y = 0x + 0 left']],
    ['\u221A(sin x)/x', []],
    ['\u221A(cos(x/3) + 0.5)/x', []],
    ['|sin x|/x', ['asymptote y = 0x + 0 both']],
    // Poles for ever, so it never settles.
    ['(tan x)/x', []],
    ['1/(x sin x)', []],
  ]);
});

test('an end that cannot be judged is said to be so, and the other end is not shown alone', () => {
  // This goes to 2, but so slowly that it is still 0.004 away at x = 1e100.
  assertFound(['end-asymptote'], [
    ['2 + 1/(ln x)', ['? end-asymptote']],
    // To the right the numbers are too large to hold before the pole is passed. To the left it does settle on 0.
    ['e^x/(1 + e^x) + 1/(x - 517)', ['? end-asymptote']],
  ]);
});

test('a number too large to hold is not taken for the size of something worked out from it', () => {
  assertFound(['end-asymptote'], [
    ['1/tan^-1(e^x)', ['asymptote y = 0x + 0.63662 right']],
    ['1/(e^x/(1 + e^x))', ['asymptote y = 0x + 1 right']],
    ['1/(sin(e^x) + 2)', ['asymptote y = 0x + 0.5 left']],
    ['e^(100x - x^2)', ['asymptote y = 0x + 0 both']],
    ['1/(1 + e^(100x - x^2))', ['asymptote y = 0x + 1 both']],
    ['e^(100x - x^2) + 1/(x - 20)', ['asymptote y = 0x + 0 both']],
    // Flat on the axis from 10 to 400, and only then on its way to y = x. That cannot be judged, so the left is not shown alone.
    ['x/(1 + e^(400x - x^2))', ['? end-asymptote']],
    ['x + 1/(1 + e^(x^9))', ['asymptote y = 1x + 1 left', 'asymptote y = 1x + 0 right']],
    ['e^(e^x)', ['asymptote y = 0x + 1 left']],
    ['e^(300x)/(1 + e^(300x))', ['asymptote y = 0x + 0 left', 'asymptote y = 0x + 1 right']],
    ['1/(e^x e^-x + 1/(x^2 + 1))', ['asymptote y = 0x + 1 both']],
    ['cosh(3x + 3)/(x/2 - 3)', []],
  ]);
  assertFound(['hole'], [['1/(1 + e^(1/x^2))', ['hole 0 0']], ['1/e^(1/x^2)', ['hole 0 0']]]);
});

test('a reading says whether a number is too large, or has only come from one that is', () => {
  const gapAt = (text: string, x: number): string | null => readerOf(curveOf(text), 'x', false)(x, 0).gap;
  // e^800 is too large to hold.
  for (const text of ['e^x', '3 - e^x', '2e^x', 'e^x e^x', 'e^x/0.5', '(e^x)^2', '|e^x|', 'cosh(e^x)', '-e^x', 'cosh x']) assert.equal(gapAt(text, 800), 'overflow', text);
  for (const text of ['e^x - e^(2x)', '0.5e^x', 'e^x e^-x', 'e^x/2', 'e^x/e^(2x)', '(e^x)^0.01', '(e^x)^(-1)', 'sin(e^x)', 'ln(e^x)', '\u221A(e^x)']) assert.equal(gapAt(text, 800), 'after-overflow', text);
  assert.equal(readerOf(curveOf('5/e^x'), 'x', false)(800, 0).value, 0);
});

test('0 divided by a number too large to hold is exactly 0, and anything else is not', () => {
  const read = (text: string) => readerOf(curveOf(text), 'x', false)(800, 0);
  assert.deepEqual(read('0/e^x'), { value: 0, error: 0, gap: null });
  // So small that its error would be 0 as well if it were not kept above that.
  const tiny = read('0.00000000000000000001/e^x');
  assert.equal(tiny.value, 0);
  assert.ok(tiny.error > 0);
});

test('an angle too large to know says nothing about where on the wave it is', () => {
  const read = (text: string) => readerOf(curveOf(text), 'x', false)(1e30, 0);
  assert.deepEqual(read('sin(x/3)'), { value: 0, error: 1, gap: null });
  assert.equal(read('tan(x/3)').gap, 'uncertain');
});

test('a pole far out, on either side, does not change where the curve settles', () => {
  for (const pole of [47, 331, 54_321, 100_000_000]) {
    for (const nearPole of [`1/(x - ${pole})`, `1/(x + ${pole})`, `5/(x - ${pole})^2`]) {
      const curves = [
        [`2x + 1 + ${nearPole}`, ['asymptote y = 2x + 1 both']],
        [`|x| + ${nearPole}`, ['asymptote y = -1x + 0 left', 'asymptote y = 1x + 0 right']],
        [`(x^2 + 1)/(x + 3) + ${nearPole}`, ['asymptote y = 1x + -3 both']],
      ] as const;
      for (const [text, expected] of curves) {
        const found = foundOf(['end-asymptote'], text);
        // Beyond a very distant pole rounding can hide the last of the approach. Then it must say so.
        if (pole < 1000 || found[0] !== '? end-asymptote') assert.deepEqual(found, expected, text);
      }
    }
  }
  assertFound(['end-asymptote'], [
    ['1/(x - 1000) + |sin x|/x^2', ['asymptote y = 0x + 0 both']],
    ['e^x + 1/(x - 100000000)', ['asymptote y = 0x + 0 left']],
    // The numbers are too large to hold before the pole is reached.
    ['e^x + 1/(x - 1000)', ['asymptote y = 0x + 0 left']],
    ['e^x + 1/(x - 517)', ['asymptote y = 0x + 0 left']],
  ]);
});

test('a height found from afar is put right only when its fraction could not be luck', () => {
  const heightOf = (text: string): number | undefined => findFeatures(curveOf(text), {}, between(-10, 10)).features.flatMap((feature) => (feature.kind === 'hole' ? [feature.y] : []))[0];
  assert.equal(heightOf('(sin x - x)/x^3'), -1 / 6);
  assert.deepEqual(findFeatures(curveOf('(x^2 + 1)/(x - 2500)'), {}, between(-10, 10)).features.at(-1), { kind: 'end-asymptote', gradient: 1, intercept: 2500, side: 'both' });
  assert.deepEqual(tidied({ value: 0.33334, error: 1e-5 }), { value: 0.33334, error: 1e-5 });
  assert.equal(tidied({ value: 1 / 3 + 1e-10, error: 1e-9 }).value, 1 / 3);
  assert.equal(tidied({ value: 25_000 + 1e-5, error: 1e-4 }).value, 25_000);
});

test('what happens at a break is told from the curve on both sides of it', () => {
  assertFound(['corner', 'hole', 'vertical-asymptote'], [
    ['|x| - x', ['corner 0 0']],
    ['\u221A((x + |x|)/2)', ['corner 0 0']],
    ['4cosh^-1(x + 1)', []],
    ['(cos^-1(x - 1))^2 - 2', []],
    // This has a hole at (0, 0), but goes there too slowly to say where it is. A wrong height is worse than none.
    ['1/ln|x|', ['asymptote x = -1', 'asymptote x = 1']],
  ]);
  assertFound(['vertical-asymptote'], [['x e^(1/x)', ['asymptote x = 0']]]);
  assert.deepEqual(findTroubleSpots(curveOf('1 + tan^-1(1/x)/100'), {}, between(-10, 10)).spots, [{ x: 0, kind: 'jump' }]);
});

test('a wave with no end to it near a point is not mistaken for a curve that settles or grows there', () => {
  const kinds = ['corner', 'hole', 'vertical-asymptote'] as const;
  for (const unit of ['radians', 'degrees'] as const) {
    for (const speed of [1, 5, 10, 12, 16, 20, 26, 57, 68]) {
      const waves = [`sin(${speed}ln|x|)`, `sin(${speed}/x)`, `cos(${speed}/x + 5) + x`, `(1/x)sin(${speed}/x) + 3`];
      assertFound(kinds, waves.map((text) => [text, []]), { range: between(-1, 1), unit });
    }
  }
});

test('the numbers in a typed curve come back exactly', () => {
  assertFound(['root', 'turning-point'], [
    ['x^6 - 3x^4', ['root -1.73205', 'root 0 touches', 'root 1.73205', 'minimum -1.41421 -4', 'maximum 0 0', 'minimum 1.41421 -4']],
    ['x^4 e^-x', ['root 0 touches', 'minimum 0 0', 'maximum 4 4.6888']],
  ]);
  const rootsOf = (text: string): readonly number[] => findFeatures(curveOf(text), {}, between(-10, 10)).features.flatMap((feature) => (feature.kind === 'root' ? [feature.x] : []));
  assert.deepEqual(rootsOf('x^2 - 0.3x + 0.02'), [0.1, 0.2]);
  assert.deepEqual(rootsOf('(x - 2.23)^2(x - 2.231)^3'), [2.23, 2.231]);
});

test('a zero that rounding hides is left out, not guessed at', () => {
  /** Every root shown must be one of these. Some may be missing. */
  const assertOnlyRoots = (text: string, range: Interval, roots: readonly number[]): void => {
    const found = findFeatures(curveOf(text), {}, range).features.flatMap((feature) => (feature.kind === 'root' ? [feature.x] : []));
    assert.ok(found.every((x) => roots.some((root) => Math.abs(x - root) < 1e-8)), `${text}: ${found.join()}`);
  };
  // (x - 1000)^3 and (x + 1.5)(x + 1.99)^2(x + 2)^3, multiplied out.
  assertOnlyRoots('x^3 - 3000x^2 + 3000000x - 1000000000', between(990, 1010), [1000]);
  assertOnlyRoots('x^6 + 11.47x^5 + 54.7153x^4 + 138.922249x^3 + 197.9662945x^2 + 150.08779x + 47.283594', between(-10, 10), [-1.5, -1.99, -2]);
  // (x - 2)^2(x - 2.01)^2(x - 2.02)^2, multiplied out.
  const [lowest] = findFeatures(curveOf('x^6 - 12.06x^5 + 60.6012x^4 - 162.409608x^3 + 244.828848x^2 - 196.838496x + 65.939264'), {}, between(-5, 5.5))
    .features.flatMap((feature) => (feature.kind === 'turning-point' ? [feature.x] : []));
  assertClose(lowest ?? NaN, 2.01, 1e-7, 'turning point');
});

test('a small feature is found in a very wide range', () => {
  const kinds = ['turning-point', 'inflection'] as const;
  assertFound(kinds, [['e^(-x^2)', ['maximum 0 1', 'inflection -0.707107 0.606531', 'inflection 0.707107 0.606531']]], { range: between(-100_000, 100_000) });
});

test('a search says when it may have missed something', () => {
  const spots = (text: string, range: Interval): boolean => findTroubleSpots(curveOf(text), {}, range).isComplete;
  assert.equal(spots('1/(x - 1)', between(-10, 10)), true);
  assert.equal(spots('tan x', between(-1000, 1000)), true);
  assert.equal(spots('1/(x - 1)', between(-1e300, 1e300)), false, 'the range is not searched to its ends');
  assert.equal(spots('1/(x - 1)', between(5, -5)), true, 'nothing in an empty range');
  assert.equal(spots('1/sin(1000000000000000x)', between(-10, 10)), false);
  assert.equal(spots('f(x)', between(-10, 10)), false, 'another curve that is not known here');

  const levels = [{ valueAt: Math.sin, errorAt: () => 1e-16, cost: 1, knownZeros: [] }];
  assert.equal(scanForZeros(levels, -10, 10, [], 1e6).isComplete, false, 'no derivative to show that the points follow the curve');
  assertFound(['turning-point', 'inflection'], [[`${'sin('.repeat(38)}x${')'.repeat(38)}`, ['? inflection']]], { range: between(-1, 1) });

  const meetings = (first: string, second: string, range: Interval): boolean => findIntersections(curveOf(first), curveOf(second), {}, range).isComplete;
  assert.equal(meetings('x^2', 'x + 1', between(-10, 10)), true);
  assert.equal(meetings('x^2', 'x + 1', between(-1e300, 1e300)), false);
  assert.equal(meetings('f(x)', 'x', between(-10, 10)), false);
});

test('when there are too many breaks, the ones nearest the middle are given', () => {
  const { spots, isComplete } = findTroubleSpots(curveOf('1/(sin x) + cos x + sin(2x)cos(3x)'), {}, between(-1000, 1000));
  assert.equal(isComplete, false);
  assert.ok(spots.length > 100);
  assertClose(spots[0]?.x ?? NaN, -(spots.at(-1)?.x ?? NaN), 1e-9, 'as far to the left as to the right');
});

test('a kind of break that could not be looked for is reported as too many', () => {
  assertFound(['vertical-asymptote'], [['1/sin(e^x)', ['? vertical-asymptote']]], { range: between(-3, 10) });
  assertFound(['vertical-asymptote'], [['1/sin(500x)', ['? vertical-asymptote']]]);
});

test('sech^-1 has an asymptote where its inside is 0, wherever that falls, and no root there', () => {
  const asymptotes = findFeatures(curveOf('sech^-1(x^2 - 2)'), {}, between(0, 4)).features.filter(({ kind }) => kind === 'vertical-asymptote');
  assert.deepEqual(asymptotes.map(inShort), ['asymptote x = 1.41421']);
  const { zeros } = findZeros(curveOf('(x^2 - 2)sech^-1(x^2 - 2)'), {}, between(0, 4));
  assert.deepEqual(zeros.map(({ x }) => rounded(x)), ['1.73205']);
});

test('a function that grows without limit at 0 has no value where its inside is 0, wherever that falls', () => {
  for (const name of ['coth', 'cosech', 'cosech^-1', 'sech^-1']) {
    const lastStretch = stretchesWithValues(curveOf(`${name}(\u221a(5 - x^2))`), {}, between(0, 4)).at(-1);
    assert.deepEqual([rounded(lastStretch?.to ?? NaN), lastStretch?.includesTo], ['2.23607', false], name);
  }
});
