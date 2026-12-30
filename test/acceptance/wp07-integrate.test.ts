import assert from 'node:assert/strict';
import areas from '../../fixtures/areas.json' with { type: 'json' };
import polarAreas from '../../fixtures/polar-areas.json' with { type: 'json' };
import { areaBetweenCurves, areaUnderCurve, polarArea, runningTotal, trapeziumRule } from '../../src/core/integrate.ts';
import { restrictTo } from '../../src/core/references.ts';
import type { AreaRefusal } from '../../src/core/types.ts';
import { packageTest } from '../support/package-test.ts';
import { assertClose, bodyOf } from '../support/helpers.ts';

for (const { text, from, to, regions, above, below, integral, totalArea } of areas) {
  packageTest('WP7', `areas of ${text} from ${from} to ${to}`, () => {
    const result = areaUnderCurve(bodyOf(text), {}, from, to);
    assert.ok(result.ok);
    assertClose(result.above, above, 1e-9, 'above');
    assertClose(result.below, below, 1e-9, 'below');
    assertClose(result.integral, integral, 1e-9, 'integral');
    assertClose(result.totalArea, totalArea, 1e-9, 'total area');
    assert.deepEqual(result.regions.map((region) => region.side), regions.map((region) => region.side));
    regions.forEach((region, index) => {
      const found = result.regions[index];
      assertClose(found?.from ?? NaN, region.from, 1e-8, 'left edge');
      assertClose(found?.to ?? NaN, region.to, 1e-8, 'right edge');
      assertClose(found?.size ?? NaN, region.size, 1e-9, 'size');
    });
  });
}

const REFUSED: readonly (readonly [string, number, number, AreaRefusal, number | null])[] = [
  ['1/x', -1, 1, 'asymptote-in-range', 0], ['1/x', 0, 1, 'asymptote-in-range', 0], ['1/(x - 2)^2', 0, 3, 'asymptote-in-range', 2],
  ['tan x', 0, 3, 'asymptote-in-range', Math.PI / 2], ['tan x', 0, 200, 'asymptote-in-range', Math.PI / 2], ['tanh^-1 x', 0, 1, 'asymptote-in-range', 1],
  ['sin(1/x)', 0, 1, 'not-accurate-enough', null], ['√x', -1, 4, 'undefined-in-range', -1], ['e^-x', 0, Infinity, 'range-not-finite', null],
];
for (const [text, from, to, reason, at] of REFUSED) {
  packageTest('WP7', `no area is claimed for ${text} from ${from} to ${to}`, () => {
    const result = areaUnderCurve(bodyOf(text), {}, from, to);
    assert.ok(!result.ok);
    assert.equal(result.reason, reason);
    if (at === null) assert.equal(result.at, null);
    else assertClose(result.at ?? NaN, at, 1e-6, 'where');
  });
}

packageTest('WP7', 'a range of no width has no area', () => {
  const result = areaUnderCurve(bodyOf('x^2'), {}, 2, 2);
  assert.ok(result.ok && result.totalArea === 0 && result.integral === 0 && result.regions.length === 0);
});

packageTest('WP7', 'between two curves, and between two that cross', () => {
  const simple = areaBetweenCurves(bodyOf('x + 2'), bodyOf('x^2'), {}, -1, 2);
  assert.ok(simple.ok);
  assertClose(simple.totalArea, 4.5, 1e-9, 'x + 2 and x^2');
  const crossing = areaBetweenCurves(bodyOf('x^3'), bodyOf('x'), {}, -1, 1);
  assert.ok(crossing.ok);
  assertClose(crossing.integral, 0, 1e-9, 'cancels');
  assertClose(crossing.totalArea, 0.5, 1e-9, 'does not cancel');
});

packageTest('WP7', 'no area is claimed between two curves where either of them breaks', () => {
  const cases: readonly (readonly [string, string, number, number, AreaRefusal, number])[] = [
    // The difference is smooth, but neither curve is there to be shaded up to.
    ['1/x + 1', '1/x', -1, 1, 'asymptote-in-range', 0], ['x + tan x', 'tan x', 0, 3, 'asymptote-in-range', Math.PI / 2], ['√x + x', '√x', -2, 4, 'undefined-in-range', -2],
    ['x^2', '1/(x - 1)', 0, 3, 'asymptote-in-range', 1], ['ln(x - 1) + 1/(x + 1)', '1/(x + 1)', -3, 4, 'undefined-in-range', -3],
  ];
  for (const [first, second, from, to, reason, at] of cases) {
    for (const [one, other] of [[first, second], [second, first]] as const) {
      const result = areaBetweenCurves(bodyOf(one), bodyOf(other), {}, from, to);
      assert.ok(!result.ok, `${one} and ${other}`);
      assert.equal(result.reason, reason);
      assertClose(result.at ?? NaN, at, 1e-6, 'where');
    }
  }
  const acrossHole = areaBetweenCurves(bodyOf('(x^2 - 1)/(x - 1)'), bodyOf('0x'), {}, 0, 2);
  assert.ok(acrossHole.ok);
  assertClose(acrossHole.integral, 4, 1e-9, 'a hole is ignored');
});

for (const { text, from, to, area } of polarAreas) {
  packageTest('WP7', `polar area of ${text}`, () => assertClose(polarArea(bodyOf(text), {}, from, to) ?? NaN, area, 1e-9, text));
}

packageTest('WP7', 'the trapezium rule', () => {
  const over = trapeziumRule(bodyOf('x^2'), {}, 0, 2, 4);
  assertClose(over?.estimate ?? NaN, 2.75, 1e-12, 'x^2');
  assert.equal(over?.verdict, 'overestimate');
  assert.equal(trapeziumRule(bodyOf('√x'), {}, 0, 4, 4)?.verdict, 'underestimate');
  assert.equal(trapeziumRule(bodyOf('2x + 3'), {}, 0, 4, 3)?.verdict, 'equal');
  for (const strips of [0, 1.5, -2, 101, NaN]) assert.equal(trapeziumRule(bodyOf('x^2'), {}, 0, 2, strips), null);
});

packageTest('WP7', 'the trapezium rule reaches the ends of a curve, even where they are rounded', () => {
  for (let square = 2; square < 60; square += 1) {
    if (Number.isInteger(Math.sqrt(square))) continue;
    const end = Math.sqrt(square);
    const found = trapeziumRule(bodyOf(`√(${square} - x^2)`), {}, -end, end, 4);
    // Heights 0, r√3/2, r, r√3/2, 0 on strips r/2 wide.
    assertClose(found?.estimate ?? NaN, (square * (1 + Math.sqrt(3))) / 2, 1e-7, `√(${square} - x^2)`);
    assert.equal(found?.verdict, 'underestimate');
  }
  assertClose(trapeziumRule(bodyOf('√(x^2 - 3)'), {}, 3, Math.sqrt(3), 1)?.estimate ?? NaN, (-(3 - Math.sqrt(3)) * Math.sqrt(6)) / 2, 1e-7, 'backwards');
});

packageTest('WP7', 'the trapezium rule uses the height a curve comes to where it has none of its own', () => {
  const sine = trapeziumRule(bodyOf('sin x/x'), {}, 0, Math.PI, 2);
  assertClose(sine?.estimate ?? NaN, (Math.PI / 2) * (1 / 2 + 2 / Math.PI), 1e-9, 'sin x/x');
  const hole = trapeziumRule(bodyOf('(x^2 - 1)/(x - 1)'), {}, 0, 2, 2);
  assertClose(hole?.estimate ?? NaN, 4, 1e-9, 'a hole at an inner edge');
  assert.equal(hole?.verdict, 'equal');
  assertClose(trapeziumRule(bodyOf('x ln x'), {}, 0, 1, 2)?.estimate ?? NaN, Math.log(0.5) / 4, 1e-9, 'x ln x');
  // No value at 0, and -1 on one side with 1 on the other: no height to choose.
  assert.equal(trapeziumRule(bodyOf('|x|/x'), {}, -1, 1, 2), null);
});

packageTest('WP7', 'the trapezium rule is exact for a constant, whatever the ends of its domain and the number of strips', () => {
  for (const [from, to] of [[0, 4], [-1, 1], [0, 2]] as const) {
    const domains = [[true, false], [false, true], [false, false]] as const;
    for (const [includesFrom, includesTo] of domains) {
      for (let height = -20; height <= 20; height += 1) {
        if (height === 0) continue;
        const expr = restrictTo(bodyOf(String(height)), { from, to, includesFrom, includesTo });
        for (const strips of [1, 2, 3, 4, 5, 7, 10, 13, 20]) {
          const found = trapeziumRule(expr, {}, from, to, strips);
          const label = `y = ${height} from ${from} to ${to} with ${strips} strips`;
          assertClose(found?.estimate ?? NaN, height * (to - from), 1e-9, label);
          assert.equal(found?.verdict, 'equal', label);
        }
      }
    }
  }
});

packageTest('WP7', 'the trapezium rule for a curve that lies on the axis is 0 and equal', () => {
  const cases = [['sin^2 x + cos^2 x - 1', 0, 5], ['ln(x^2) - 2ln x', 1, 3], ['sin 2x - 2sin x cos x', 0, 3], ['x^2 - x^2', 0, 10000], ['e^x - e^x', 0, 10], ['0', -2, 2]] as const;
  for (const [text, from, to] of cases) assert.deepEqual(trapeziumRule(bodyOf(text), {}, from, to, 4), { estimate: 0, verdict: 'equal' }, text);
});

packageTest('WP7', 'the running total follows the integral, down as well as up', () => {
  const total = runningTotal(bodyOf('sin x'), {}, 0, 2 * Math.PI, 101);
  assert.equal(total?.length, 101);
  for (const { x, y } of total ?? []) assertClose(y, 1 - Math.cos(x), 1e-9, `at ${x}`);
  assert.equal(runningTotal(bodyOf('1/x'), {}, -1, 1, 11), null);
});
