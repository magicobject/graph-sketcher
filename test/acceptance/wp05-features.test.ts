import assert from 'node:assert/strict';
import { findFeatures, findIntersections } from '../../src/core/analyse.ts';
import { restrictTo } from '../../src/core/references.ts';
import { findTroubleSpots, stretchesWithValues } from '../../src/core/trouble-spots.ts';
import type { AngleUnit, Feature, Point } from '../../src/core/types.ts';
import { packageTest } from '../support/package-test.ts';
import { assertClose, between, bodyOf } from '../support/helpers.ts';

const root = (x: number, touches = false): Feature => ({ kind: 'root', x, touches });
const yIntercept = (y: number): Feature => ({ kind: 'y-intercept', y });
const turning = (nature: 'maximum' | 'minimum', x: number, y: number): Feature => ({ kind: 'turning-point', nature, x, y });
const inflection = (x: number, y: number, stationary = false): Feature => ({ kind: 'inflection', stationary, x, y });
const vertical = (x: number): Feature => ({ kind: 'vertical-asymptote', x });
const end = (gradient: number, intercept: number, side: 'left' | 'right' | 'both'): Feature => ({ kind: 'end-asymptote', gradient, intercept, side });

const { PI, SQRT2, E } = Math;
const CASES: readonly { readonly text: string; readonly from?: number; readonly to?: number; readonly unit?: AngleUnit; readonly features: readonly Feature[] }[] = [
  { text: 'x^2 - 4x + 3', features: [root(1), root(3), yIntercept(3), turning('minimum', 2, -1)] },
  { text: 'x^2', features: [root(0, true), yIntercept(0), turning('minimum', 0, 0)] },
  { text: '(x - 1)^2', features: [root(1, true), yIntercept(1), turning('minimum', 1, 0)] },
  { text: 'x^2 + 1', features: [yIntercept(1), turning('minimum', 0, 1)] },
  { text: '2x + 3', features: [root(-1.5), yIntercept(3)] },
  { text: '4', features: [yIntercept(4)] },
  { text: 'x^3 - 3x', features: [root(-Math.sqrt(3)), root(0), root(Math.sqrt(3)), yIntercept(0), turning('maximum', -1, 2), turning('minimum', 1, -2), inflection(0, 0)] },
  { text: 'x^3', features: [root(0), yIntercept(0), inflection(0, 0, true)] },
  { text: '1/x', features: [vertical(0), end(0, 0, 'both')] },
  { text: '3/(x - 2) + 1', features: [root(-1), yIntercept(-0.5), vertical(2), end(0, 1, 'both')] },
  { text: '(x^2 + 1)/(x - 1)', features: [yIntercept(-1), turning('maximum', 1 - SQRT2, 2 - 2 * SQRT2), turning('minimum', 1 + SQRT2, 2 + 2 * SQRT2), vertical(1), end(1, 1, 'both')] },
  { text: '(x^2 - 1)/(x - 1)', features: [root(-1), yIntercept(1), { kind: 'hole', x: 1, y: 2 }] },
  { text: '|x - 2|', features: [root(2, true), yIntercept(2), { kind: 'corner', x: 2, y: 0 }] },
  { text: '2^x', features: [yIntercept(1), end(0, 0, 'left')] },
  { text: 'e^-x', features: [yIntercept(1), end(0, 0, 'right')] },
  { text: 'ln x', features: [root(1), vertical(0)] },
  { text: '√x', features: [root(0), yIntercept(0)] },
  { text: 'x e^-x', features: [root(0), yIntercept(0), turning('maximum', 1, 1 / E), inflection(2, 2 / E ** 2), end(0, 0, 'right')] },
  { text: 'tan x', from: -1, to: 5, features: [root(0), root(PI), yIntercept(0), inflection(0, 0), inflection(PI, 0), vertical(PI / 2), vertical((3 * PI) / 2)] },
  { text: 'tanh x', features: [root(0), yIntercept(0), inflection(0, 0), end(0, -1, 'left'), end(0, 1, 'right')] },
  { text: 'cosh x', features: [yIntercept(1), turning('minimum', 0, 1)] },
  { text: 'cos(πx)', from: 0.25, to: 1.75, features: [root(0.5), root(1.5), turning('minimum', 1, -1), inflection(0.5, 0), inflection(1.5, 0)] },
  { text: 'sin x', from: 30, to: 200, unit: 'degrees', features: [root(180), turning('maximum', 90, 1), inflection(180, 0)] },
  { text: '(x^2 + 1)/(3x)', features: [turning('maximum', -1, -2 / 3), turning('minimum', 1, 2 / 3), vertical(0), end(1 / 3, 0, 'both')] },
  { text: '1/x + 3.1416', features: [root(-1 / 3.1416), vertical(0), end(0, 3.1416, 'both')] },
  { text: 'tanh^-1 x', features: [root(0), yIntercept(0), inflection(0, 0), vertical(-1), vertical(1)] },
  { text: 'x^(-1/3)', features: [vertical(0), end(0, 0, 'both')] },
  { text: 'x + ln x', features: [root(0.5671432904097838), vertical(0)] },
  { text: 'cos|x|', from: -3, to: 3, features: [root(-PI / 2), root(PI / 2), yIntercept(1), turning('maximum', 0, 1), inflection(-PI / 2, 0), inflection(PI / 2, 0)] },
  { text: '|x|^3', features: [root(0, true), yIntercept(0), turning('minimum', 0, 0)] },
  { text: 'cosec x', from: 0.5, to: 6, features: [turning('minimum', PI / 2, 1), turning('maximum', (3 * PI) / 2, -1), vertical(PI)] },
  { text: 'sec x', from: -1, to: 4, features: [yIntercept(1), turning('minimum', 0, 1), turning('maximum', PI, -1), vertical(PI / 2)] },
  { text: 'cot x', from: 0.5, to: 6, features: [root(PI / 2), root((3 * PI) / 2), inflection(PI / 2, 0), inflection((3 * PI) / 2, 0), vertical(PI)] },
  { text: 'sin^-1 x', features: [root(0), yIntercept(0), inflection(0, 0)] },
  { text: 'cos^-1 x', features: [root(1), yIntercept(PI / 2), inflection(0, PI / 2)] },
  { text: 'tan^-1 x', features: [root(0), yIntercept(0), inflection(0, 0), end(0, -PI / 2, 'left'), end(0, PI / 2, 'right')] },
  { text: 'cosec^-1 x', features: [end(0, 0, 'both')] },
  { text: 'sec^-1 x', features: [root(1), end(0, PI / 2, 'both')] },
  { text: 'cot^-1 x', features: [yIntercept(PI / 2), inflection(0, PI / 2), end(0, PI, 'left'), end(0, 0, 'right')] },
  { text: 'coth x', features: [vertical(0), end(0, -1, 'left'), end(0, 1, 'right')] },
  { text: 'cosech x', features: [vertical(0), end(0, 0, 'both')] },
  { text: 'sech x', features: [yIntercept(1), turning('maximum', 0, 1), inflection(-Math.asinh(1), 1 / SQRT2), inflection(Math.asinh(1), 1 / SQRT2), end(0, 0, 'both')] },
  { text: 'sinh^-1 x', features: [root(0), yIntercept(0), inflection(0, 0)] },
  { text: 'cosh^-1 x', features: [root(1)] },
  { text: 'coth^-1 x', features: [vertical(-1), vertical(1), end(0, 0, 'both')] },
  { text: 'sech^-1 x', features: [root(1), inflection(1 / SQRT2, Math.asinh(1)), vertical(0)] },
  { text: 'cosech^-1 x', features: [vertical(0), end(0, 0, 'both')] },
  { text: 'log x', features: [root(1), vertical(0)] },
  { text: 'x/|x|', features: [] },
  { text: 'tan^-1(1/x)', features: [end(0, 0, 'both')] },
  { text: '∛x', features: [root(0), yIntercept(0)] },
  { text: 'x|x|', features: [root(0), yIntercept(0)] },
  { text: 'x^0.01', features: [root(0), yIntercept(0)] },
  { text: '|x|^0.001', features: [root(0, true), yIntercept(0), { kind: 'corner', x: 0, y: 0 }] },
  { text: 'x^2 - 0.0001', features: [root(-0.01), root(0.01), yIntercept(-0.0001), turning('minimum', 0, -0.0001)] },
];

/** Same kinds and words exactly, numbers to 8 decimal places, in the promised order. */
function assertFeatures(actual: readonly Feature[], expected: readonly Feature[], text: string): void {
  assert.deepEqual(actual.map((feature) => feature.kind), expected.map((feature) => feature.kind), text);
  expected.forEach((feature, index) => {
    const found: Readonly<Record<string, unknown>> = { ...actual[index] };
    for (const [key, value] of Object.entries(feature)) {
      if (typeof value === 'number') assertClose(Number(found[key]), value, 1e-8, `${text}: ${feature.kind} ${key}`);
      else assert.equal(found[key], value, `${text}: ${feature.kind} ${key}`);
    }
  });
}

for (const { text, from = -10, to = 10, unit = 'radians', features } of CASES) {
  packageTest('WP5', `features of ${text} (${unit})`, () => assertFeatures(findFeatures(bodyOf(text, unit), {}, between(from, to)).features, features, text));
}

/** End asymptotes alone, as [gradient, intercept, side]. */
const ENDS: readonly (readonly [string, readonly (readonly [number, number, 'left' | 'right' | 'both'])[]])[] = [
  ['1/(1 + e^(-3x))', [[0, 0, 'left'], [0, 1, 'right']]], ['x/e^(3x)', [[0, 0, 'right']]], ['1/cosh(3x)', [[0, 0, 'both']]],
  ['(e^(3x) - 1)/(e^(3x) + 1)', [[0, -1, 'left'], [0, 1, 'right']]], ['e^(3x)/(1 + e^(3x))', [[0, 0, 'left'], [0, 1, 'right']]],
  ['sinh(3x)/cosh(3x)', [[0, -1, 'left'], [0, 1, 'right']]], ['e^(3x - 2) + 2', [[0, 2, 'left']]], ['e^(3.2x) - 4', [[0, -4, 'left']]],
  ['20^x + 20', [[0, 20, 'left']]], ['tanh(x - 7)', [[0, -1, 'left'], [0, 1, 'right']]], ['tanh(1.5x + 2)', [[0, -1, 'left'], [0, 1, 'right']]],
  ['1/(x - 1000)', [[0, 0, 'both']]], ['x/(x - 1000)', [[0, 1, 'both']]], ['1/(x + 1000)', [[0, 0, 'both']]], ['x/(x - 7300)', [[0, 1, 'both']]],
  ['x + e^(-(x - 7)^2)', [[1, 0, 'both']]], ['tanh(x - 20)', [[0, -1, 'left'], [0, 1, 'right']]], ['e^(-(x - 200)^2/50)', [[0, 0, 'both']]], ['1/ln x', [[0, 0, 'right']]],
  // Here the bottom gets too large to hold some way before the top does.
  ['e^x/(20e^x + 1)', [[0, 0, 'left'], [0, 0.05, 'right']]], ['2^x/(50*2^x + 1)', [[0, 0, 'left'], [0, 0.02, 'right']]],
  ['e^(-x)/(1 + 40e^(-x))', [[0, 0.025, 'left'], [0, 0, 'right']]], ['(e^x - e^-x)/(20e^x + 20e^-x)', [[0, -0.05, 'left'], [0, 0.05, 'right']]],
  ['e^(x - 3)/(e^x + 1)', [[0, 0, 'left'], [0, Math.exp(-3), 'right']]], ['sinh(x - 2)/cosh x', [[0, -Math.exp(2), 'left'], [0, Math.exp(-2), 'right']]],
  ...['ln x', 'ln(ln x)', '√x', 'x^1.01', 'x + √x', '5 - x^(1/9)', 'x ln x', 'x/ln x', 'sin x', 'x + sin x', 'x^2', '|x|', '2x + 3', '4'].map((text) => [text, []] as const),
];
for (const [text, ends] of ENDS) {
  packageTest('WP5', `end asymptotes of ${text}`, () => {
    const found = findFeatures(bodyOf(text), {}, between(-10, 10)).features.filter((feature) => feature.kind === 'end-asymptote');
    assertFeatures(found, ends.map(([gradient, intercept, side]) => end(gradient, intercept, side)), text);
  });
}

packageTest('WP5', 'a slider moved through a growth curve never loses an asymptote', () => {
  for (let k = 0.5; k <= 10; k += 0.5) {
    for (let b = -3; b <= 3; b += 1) {
      const features = findFeatures(bodyOf('a/(1 + e^(-kx + b))'), { a: 5, k, b }, between(-10, 10)).features;
      assertFeatures(features.filter((feature) => feature.kind === 'end-asymptote'), [end(0, 0, 'left'), end(0, 5, 'right')], `k = ${k}, b = ${b}`);
    }
  }
});

packageTest('WP5', 'however much larger the bottom of a fraction is, its asymptote is found', () => {
  for (const a of [1, 3, 7]) {
    for (const b of [2, 15, 40, 300, 5000]) {
      for (const [growing, before] of [['e^x', 'left'], ['e^(-2x)', 'right'], ['10^x', 'left'], ['cosh x', null], ['e^(x^2)', null]] as const) {
        const text = `(a*${growing} + 1)/(b*${growing} + 3)`;
        const ends = findFeatures(bodyOf(text), { a, b }, between(-10, 10)).features.filter((feature) => feature.kind === 'end-asymptote');
        const levelled = before === null ? [end(0, a / b, 'both')] : before === 'left' ? [end(0, 1 / 3, 'left'), end(0, a / b, 'right')] : [end(0, a / b, 'left'), end(0, 1 / 3, 'right')];
        assertFeatures(ends, levelled, `${text} with a = ${a}, b = ${b}`);
      }
    }
  }
});

packageTest('WP5', 'forty of a kind are labelled, and forty-one are too many', () => {
  const rootsUpTo = (to: number) => findFeatures(bodyOf('sin(πx)'), {}, between(0.5, to));
  assert.equal(rootsUpTo(40.5).features.filter((feature) => feature.kind === 'root').length, 40);
  assert.ok(!rootsUpTo(40.5).tooMany.includes('root'));
  assert.ok(rootsUpTo(41.5).tooMany.includes('root'));
});

packageTest('WP5', 'a search that could not follow the curve says so', () => {
  assert.equal(findIntersections(bodyOf('sin(1000x)'), bodyOf('0x'), {}, between(-10, 10)).isComplete, false);
  assert.equal(findTroubleSpots(bodyOf('tan x'), {}, between(-5000, 5000)).isComplete, false);
  assert.equal(findIntersections(bodyOf('sin x'), bodyOf('0x'), {}, between(-10, 10)).isComplete, true);
});

const MEETINGS: readonly (readonly [string, string, readonly Point[]])[] = [
  ['x^2', 'x + 2', [{ x: -1, y: 1 }, { x: 2, y: 4 }]], ['x^2', '2x - 1', [{ x: 1, y: 1 }]], ['e^x', 'ln x', []],
  ['1/x', 'x', [{ x: -1, y: -1 }, { x: 1, y: 1 }]], ['x^2', 'x^2', []], ['(x + 1)^2', 'x^2 + 2x + 1', []],
];
for (const [first, second, points] of MEETINGS) {
  packageTest('WP5', `where ${first} meets ${second}`, () => {
    const { points: found, isComplete } = findIntersections(bodyOf(first), bodyOf(second), {}, between(-10, 10));
    assert.equal(isComplete, true);
    assert.equal(found.length, points.length);
    points.forEach((point, index) => {
      assertClose(found[index]?.x ?? NaN, point.x, 1e-8, 'x');
      assertClose(found[index]?.y ?? NaN, point.y, 1e-8, 'y');
    });
  });
}

packageTest('WP5', 'too many to label is said, not hidden', () => {
  const report = findFeatures(bodyOf('sin(100x)'), {}, between(-10, 10));
  assert.ok(report.tooMany.includes('root') && report.tooMany.includes('turning-point'));
  assert.ok(report.features.every((feature) => feature.kind === 'y-intercept'));
});

packageTest('WP5', 'a hole is found by looking near it, not at it', () => {
  const holes = findFeatures(bodyOf('(1 - cos x)/x^2'), {}, between(-3, 3)).features.filter((feature) => feature.kind === 'hole');
  assert.equal(holes.length, 1);
  assertClose(holes[0]?.y ?? NaN, 0.5, 1e-6, 'the height of the hole');
});

packageTest('WP5', 'a typed domain: no end asymptote where the curve has stopped', () => {
  const features = findFeatures(restrictTo(bodyOf('1/x'), { from: 0, to: 5, includesFrom: false, includesTo: false }), {}, between(-10, 10)).features;
  assert.deepEqual(features.map((feature) => feature.kind), ['vertical-asymptote']);
});

packageTest('WP5', 'trouble spots have no limit on their number', () => {
  const { spots, isComplete } = findTroubleSpots(bodyOf('tan x'), {}, between(0, 200));
  assert.equal(isComplete, true);
  assert.equal(spots.filter((spot) => spot.kind === 'asymptote').length, 64);
  assert.deepEqual(stretchesWithValues(bodyOf('ln x'), {}, between(-10, 10)).map(({ from, to }) => [from, to]), [[0, 10]]);
});

packageTest('WP5', 'coth and cosech of a growth curve keep their end asymptotes', () => {
  // e^x is too small to hold far to the left, which is not the same as being 0.
  for (const [text, height] of [['coth(e^x)', 1], ['cosech(e^x)', 0], ['coth(2^x)', 1], ['coth(e^(-x))', 1], ['cosech(e^(-x))', 0], ['1/tanh(e^x)', 1]] as const) {
    const report = findFeatures(bodyOf(text), {}, between(-10, 10));
    const ends = report.features.filter((feature) => feature.kind === 'end-asymptote');
    assert.deepEqual(ends.map(({ gradient, intercept }) => [gradient, intercept]), [[0, height]], text);
  }
});
