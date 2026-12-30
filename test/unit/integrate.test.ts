// Areas beyond the acceptance tests. Every expected answer is an exact antiderivative worked by hand.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { areaBetweenCurves, areaUnderCurve, polarArea, runningTotal, trapeziumRule } from '../../src/core/integrate.ts';
import { integrate } from '../../src/core/integrate-parts.ts';
import { restrictTo } from '../../src/core/references.ts';
import type { AreaRefusal, AreaResult, Expr, ParameterValues } from '../../src/core/types.ts';
import { assertClose, bodyOf, statementOf } from '../support/helpers.ts';

type Areas = Extract<AreaResult, { readonly ok: true }>;

function areasOf(text: string, from: number, to: number, parameters: ParameterValues = {}): Areas {
  const result = areaUnderCurve(bodyOf(text), parameters, from, to);
  assert.ok(result.ok, `${text} from ${from} to ${to}: ${result.ok ? '' : result.reason}`);
  return result;
}

/** "above 0..1 = 0.5", to compare a whole list of regions by eye. */
const regionsOf = ({ regions }: Areas): readonly string[] =>
  regions.map(({ from, to, side, size }) => `${side} ${Number(from.toPrecision(6))}..${Number(to.toPrecision(6))} = ${Number(size.toPrecision(6))}`);

function assertRefused(text: string, from: number, to: number, reason: AreaRefusal, at: number | null): void {
  const result = areaUnderCurve(bodyOf(text), {}, from, to);
  const message = `${text} from ${from} to ${to}`;
  assert.ok(!result.ok, message);
  assert.equal(result.reason, reason, message);
  if (at === null) assert.equal(result.at, null, message);
  else assertClose(result.at ?? NaN, at, 1e-9, message);
}

function assertSums(result: Areas, message: string): void {
  const sizeOn = (side: 'above' | 'below'): number => result.regions.filter((region) => region.side === side).reduce((total, region) => total + region.size, 0);
  assertClose(result.above, sizeOn('above'), 1e-12, `${message} above`);
  assertClose(result.below, sizeOn('below'), 1e-12, `${message} below`);
  assertClose(Math.abs(result.integral), Math.abs(result.above - result.below), 1e-12, `${message} integral`);
  assertClose(result.totalArea, result.above + result.below, 1e-12, `${message} total`);
  assert.ok(result.above >= 0 && result.below >= 0 && result.regions.every((region) => region.size > 0), message);
}

test('the four numbers always fit together', () => {
  for (const [text, from, to] of [['x^2 - 4', 0, 3], ['x^2 - 4', 3, 0], ['sin x', -7, 11], ['x^3', 2, -1], ['ln x', 3, 0.5]] as const) {
    const result = areasOf(text, from, to);
    assertSums(result, text);
    assertClose(result.integral, (from < to ? 1 : -1) * (result.above - result.below), 1e-12, text);
  }
});

test('limits that are not finite are refused, and equal limits have no area even on an asymptote', () => {
  for (const [from, to] of [[-Infinity, 0], [0, Infinity], [NaN, 1], [1, NaN], [Infinity, Infinity]] as const) {
    assertRefused('x', from, to, 'range-not-finite', null);
  }
  assert.deepEqual(areasOf('1/x', 0, 0).regions, []);
  assert.equal(areasOf('\u221ax', -4, -4).totalArea, 0);
});

test('an asymptote at either limit or inside is refused, whichever way the limits run', () => {
  assertRefused('1/x', -2, 0, 'asymptote-in-range', 0);
  assertRefused('1/x', 2, -2, 'asymptote-in-range', 0);
  assertRefused('ln x', 1, 0, 'asymptote-in-range', 0);
  assertRefused('1/\u221ax', 0, 4, 'asymptote-in-range', 0);
  assertRefused('1/((x - 1)(x - 3))', 4, 0, 'asymptote-in-range', 1);
  assertRefused('tan x', 0, Math.PI / 2, 'asymptote-in-range', Math.PI / 2);
});

test('a stretch with no value is refused at the start of it', () => {
  assertRefused('\u221a(x^2 - 1)', -2, 2, 'undefined-in-range', -1);
  assertRefused('\u221ax', -4, -1, 'undefined-in-range', -4);
  assertRefused('\u221a(1 - x)', 0, 3, 'undefined-in-range', 1);
  assertRefused('cos^-1 x', 0.5, 2, 'undefined-in-range', 1);
});

test('of an asymptote and a stretch with no value, the one further left is reported', () => {
  assertRefused('1/(x - 3) + \u221ax', -1, 4, 'undefined-in-range', -1);
  assertRefused('1/(x + 3) + \u221a(1 - x)', -4, 4, 'asymptote-in-range', -3);
  assertRefused('ln x', -1, 1, 'undefined-in-range', -1);
  assertRefused('tanh^-1 x', 0, 2, 'asymptote-in-range', 1);
});

test('a limit a rounding error past the end of a curve is at the end', () => {
  assertClose(areasOf('\u221a(2 - x^2)', -Math.SQRT2, Math.SQRT2).totalArea, Math.PI, 1e-9, 'half circle');
  assertClose(areasOf('\u221a(1 - x^2)', -1, 1).totalArea, Math.PI / 2, 1e-9, 'half circle');
});

test('a single missing point is ignored', () => {
  assertClose(areasOf('(x^2 - 1)/(x - 1)', 0, 2).totalArea, 4, 1e-9, 'x + 1 with a hole');
  assertClose(areasOf('(x^2 - 1)/(x - 1)', 1, 2).totalArea, 2.5, 1e-9, 'hole at a limit');
  assert.deepEqual(regionsOf(areasOf('x/x', -1, 1)), ['above -1..1 = 2']);
});

test('a typed domain with an end left out loses no area', () => {
  const statement = statementOf('y = x for 0 < x < 2');
  assert.ok(statement.kind === 'cartesian');
  const result = areaUnderCurve(restrictTo(statement.body, statement.domain), {}, 0, 2);
  assert.ok(result.ok);
  assertClose(result.totalArea, 2, 1e-9, 'triangle');
});

test('a touching root does not split a region', () => {
  assert.deepEqual(regionsOf(areasOf('(x - 1)^2', 0, 2)), ['above 0..2 = 0.666667']);
  assert.deepEqual(regionsOf(areasOf('-x^2', -1, 1)), ['below -1..1 = 0.666667']);
  assert.deepEqual(regionsOf(areasOf('x^2 - 2x + 1', -1, 3)), ['above -1..3 = 5.33333']);
  assert.deepEqual(regionsOf(areasOf('1 - cos x', -1, 7)).length, 1);
});

test('corners and jumps cut the work but not a region that stays on one side', () => {
  assert.deepEqual(regionsOf(areasOf('|x|', -1, 2)), ['above -1..2 = 2.5']);
  assert.deepEqual(regionsOf(areasOf('|x|/x + 3', -1, 1)), ['above -1..1 = 6']);
  assert.deepEqual(regionsOf(areasOf('|x|/x', -1, 2)), ['below -1..0 = 1', 'above 0..2 = 2']);
});

test('where the curve runs along the axis there is no region', () => {
  assert.deepEqual(regionsOf(areasOf('|x| - x', -2, 2)), ['above -2..0 = 4']);
  assert.deepEqual(regionsOf(areasOf('|x - 1| + |x + 1| - 2', -2, 2)), ['above -2..-1 = 1', 'above 1..2 = 1']);
  assert.deepEqual(areasOf('0', -2, 2).regions, []);
});

test('a narrow peak in a wide range is not missed', () => {
  assertClose(areasOf('e^(-1000(x - 0.3)^2)', -100, 100).totalArea, Math.sqrt(Math.PI / 1000), 1e-9, 'gaussian');
  assertClose(areasOf('e^(-1000x)', 0, 100).totalArea, 0.001, 1e-9, 'decay');
  assertClose(areasOf('1/(1 + 1000000(x - 2)^2)', -50, 50).totalArea, (Math.atan(48000) + Math.atan(52000)) / 1000, 1e-9, 'peak');
  assertClose(areasOf('e^(-1000|x - 0.3|)', -100, 100).totalArea, 0.002, 1e-9, 'sharp peak');
});

test('sliders are put in first', () => {
  assertClose(areasOf('a x + b', 0, 2, { a: 3, b: 1 }).integral, 8, 1e-12, 'line');
});

test('a curve that wiggles too fast, or cannot be worked out, is refused', () => {
  assertRefused('sin(1/x)', -1, 1, 'not-accurate-enough', null);
  assertRefused('sin(1000000x)', -10, 10, 'not-accurate-enough', null);
  assertRefused('e^x', 0, 1000, 'not-accurate-enough', null);
  assertRefused('x', 0, 1e20, 'not-accurate-enough', null);
});

test('a polynomial with many regions', () => {
  const result = areasOf('(x - 1)(x - 2)(x - 3)(x - 4)', 0, 5);
  assert.deepEqual(result.regions.map((region) => region.side), ['above', 'below', 'above', 'below', 'above']);
  const antiderivative = (x: number): number => x ** 5 / 5 - (10 * x ** 4) / 4 + (35 * x ** 3) / 3 - 25 * x ** 2 + 24 * x;
  assertClose(result.integral, antiderivative(5) - antiderivative(0), 1e-12, 'integral');
});

test('between two curves, the sides say which is higher', () => {
  const result = areaBetweenCurves(bodyOf('x'), bodyOf('x^2'), {}, 2, -1);
  assert.ok(result.ok);
  assert.deepEqual(regionsOf(result), ['below -1..0 = 0.833333', 'above 0..1 = 0.166667', 'below 1..2 = 0.833333']);
  assertClose(result.integral, 1.5, 1e-9, 'backwards');
});

test('curves that are the same have no area between them, however they are written', () => {
  for (const [first, second] of [['x^2 + 2x + 1', '(x + 1)^2'], ['sin x', 'sin x'], ['sin^2 x + cos^2 x', '1']] as const) {
    const result = areaBetweenCurves(bodyOf(first), bodyOf(second), {}, -3, 3);
    assert.ok(result.ok, first);
    assert.deepEqual([result.totalArea, result.regions], [0, []], first);
  }
});

test('between curves, an asymptote of the difference is refused', () => {
  const result = areaBetweenCurves(bodyOf('1/x'), bodyOf('x'), {}, -1, 1);
  assert.ok(!result.ok && result.reason === 'asymptote-in-range');
});

test('the running total agrees with the area at every step, both ways', () => {
  for (const [text, from, to] of [['x^2 - 4', -3, 3], ['x^2 - 4', 3, -3], ['|x - 1| - 1', -1, 4], ['cos x', 0, 7], ['(x^2 - 1)/(x - 1)', 0, 2]] as const) {
    const total = runningTotal(bodyOf(text), {}, from, to, 41);
    assert.equal(total?.length, 41);
    total?.forEach(({ x, y }, index) => {
      assertClose(x, from + ((to - from) * index) / 40, 1e-12, text);
      assertClose(y, areasOf(text, from, x).integral, 1e-9, `${text} up to ${x}`);
    });
  }
});

test('the running total goes wherever the area does', () => {
  assert.equal(runningTotal(bodyOf('\u221ax'), {}, -1, 1, 11), null);
  assert.equal(runningTotal(bodyOf('x'), {}, 0, Infinity, 11), null);
  assert.equal(runningTotal(bodyOf('sin(1/x)'), {}, 0, 1, 11), null);
  assert.deepEqual(runningTotal(bodyOf('x'), {}, 2, 2, 3), [{ x: 2, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 0 }]);
  for (const pointCount of [0, 1, 2.5, NaN]) assert.equal(runningTotal(bodyOf('x'), {}, 0, 1, pointCount), null);
});

test('a running total with many points is right, and closes in on a square root once', () => {
  const total = runningTotal(bodyOf('\u221ax'), {}, 0, 4, 1001);
  assertClose(total?.at(-1)?.y ?? NaN, 16 / 3, 1e-9, 'end');
  assertClose(total?.[250]?.y ?? NaN, 2 / 3, 1e-9, 'quarter');
});

test('the work of a running total grows in step with the number of points', () => {
  let evaluations = 0;
  const plan = { f: (x: number) => { evaluations += 1; return Math.sqrt(x); }, errorAt: () => 0, edges: [0, 4], turningPoints: [] };
  const evaluationsFor = (pointCount: number): number => {
    evaluations = 0;
    integrate(plan, Array.from({ length: pointCount }, (_, index) => (4 * index) / (pointCount - 1)));
    return evaluations;
  };
  // Fifteen for each new piece and no more: closing in on the root is not done again for each point.
  assert.ok(evaluationsFor(1001) - evaluationsFor(1) <= 15 * 1000, 'more than one piece for each point');
});

const polarOf = (text: string, from: number, to: number): number | null => polarArea(bodyOf(text), {}, from, to);

test('polar area counts r below 0 as area, whichever way the limits run', () => {
  assertClose(polarOf('r = -2', 0, Math.PI) ?? NaN, 2 * Math.PI, 1e-12, 'negative circle');
  assertClose(polarOf('r = cos 2\u03b8', 0, 2 * Math.PI) ?? NaN, Math.PI / 2, 1e-9, 'four petals');
  assertClose(polarOf('r = 2', Math.PI, 0) ?? NaN, 2 * Math.PI, 1e-12, 'backwards');
  assert.equal(polarOf('r = 2', 1, 1), 0);
});

test('polar area is null where r has no value', () => {
  assert.equal(polarOf('r = \u221a(cos 2\u03b8)', 0, Math.PI), null);
  assert.equal(polarOf('r = sec \u03b8', 0, 2), null);
  assert.equal(polarOf('r = 1/\u03b8', 0, 1), null);
  assert.equal(polarOf('r = \u03b8', 0, Infinity), null);
});

test('the trapezium rule says which way it is out', () => {
  const ruleOf = (text: string, from: number, to: number, strips: number): string | undefined => trapeziumRule(bodyOf(text), {}, from, to, strips)?.verdict;
  assert.equal(ruleOf('-x^2', 0, 2, 4), 'underestimate');
  assert.equal(ruleOf('x^2', 2, 0, 4), 'underestimate');
  assert.equal(ruleOf('x^3', -1, 1, 4), 'equal');
  assert.equal(ruleOf('x^2', 0, 0.001, 4), 'overestimate');
  assert.equal(ruleOf('2x + 3', 1, 1, 3), 'equal');
  assertClose(trapeziumRule(bodyOf('x^2'), {}, 2, 0, 4)?.estimate ?? NaN, -2.75, 1e-12, 'backwards');
  assert.equal(trapeziumRule(bodyOf('x^2'), {}, 0, 1, 100)?.verdict, 'overestimate');
});

test('the trapezium rule gives nothing when the area is refused', () => {
  assert.equal(trapeziumRule(bodyOf('1/x'), {}, -1, 1, 3), null);
});

test('a long range with many roots is still right', () => {
  const expr: Expr = bodyOf('sin x');
  const result = areaUnderCurve(expr, {}, 0, 100 * Math.PI);
  assert.ok(result.ok);
  assert.equal(result.regions.length, 100);
  assertClose(result.totalArea, 200, 1e-9, 'total');
});

test('a fast change just after a crossing is not missed', () => {
  // x e^-x = 1/100000 at about 1.00001e-5 and at 14.16360081580, and the tail of x e^-x from a is (a + 1)e^-a.
  const second = 14.163600815810177;
  const first = 1.0000100001500027e-5;
  const antiderivative = (x: number): number => -(x + 1) * Math.exp(-x) - x / 1e5;
  const result = areasOf('x e^(-x) - 0.00001', 0, 10000);
  assertClose(result.above, antiderivative(second) - antiderivative(first), 1e-9, 'above');
  assertClose(result.below, antiderivative(second) - antiderivative(10000) - antiderivative(first) + antiderivative(0), 1e-9, 'below');
});

test('rounding right next to a hole does not lose the area', () => {
  // The integral of (1 - cos x)/x^2 from 0 to 1, from its series: the sum of (-1)^n/((2n + 2)!(2n + 1)).
  let series = 0;
  for (let n = 0, factorial = 2; n < 8; n += 1, factorial *= (2 * n + 1) * (2 * n + 2)) series += (-1) ** n / (factorial * (2 * n + 1));
  assertClose(areasOf('(1 - cos x)/x^2', 0, 1).totalArea, series, 1e-7, 'hole at a limit');
  assertClose(areasOf('(1 - cos x)/x^2', -1, 1).totalArea, 2 * series, 1e-7, 'hole inside');
});

test('a curve that is nothing but rounding is refused, not called 0', () => {
  assertRefused('(x + 100000000000000000) - 100000000000000000', 0, 1, 'not-accurate-enough', null);
  assertRefused('(x + 10000000)^2 - 20000000x - 100000000000000', 0.4, 2.5, 'not-accurate-enough', null);
});

test('a step far from both ends of a wide range is not missed', () => {
  // tanh(50(x - 5)) + 1 is a step from 0 to 2 at 5, and is even about it.
  for (const width of [100, 10000, 1000000]) assertClose(areasOf('tanh(50(x - 5)) + 1', -width, width).totalArea, 2 * width - 10, 1e-9, `step in ${width}`);
});

test('a curve that reads 0 only because its values are too small to hold is refused', () => {
  // The peak is narrower than any search finds, and everywhere else the value underflows. 0 would be a wrong fact.
  assertRefused('e^(-10000000(x - 1.33)^2)', -500, 500, 'not-accurate-enough', null);
  assertRefused('e^(-10000000(x + 0.11)^2)', -500, 500, 'not-accurate-enough', null);
  assertRefused('e^(-x^2)', 100, 200, 'not-accurate-enough', null);
});

test('a few rounding errors past the end of a curve leave no sliver to fail on', () => {
  assertClose(areasOf('\u221a(2 - x^2)', -1.414213562373096, 1.414213562373096).totalArea, Math.PI, 1e-9, 'half circle');
  assertClose(areasOf('\u221ax', -1e-15, 1).totalArea, 2 / 3, 1e-9, 'root');
});

test('a curve that cannot be searched all the way is refused, even when its integral looks easy', () => {
  // Wiggles far too small to matter to the integral, but far too many to know where the curve breaks or crosses.
  assertRefused('1 + 0.00000000001|sin(100000x)|', 0, 10, 'not-accurate-enough', null);
  assertRefused('1 + 0.00000000001 sin(100000x)', 0, 10, 'not-accurate-enough', null);
});

test('the start of a very fast decay is not missed', () => {
  assertClose(areasOf('e^(-1000000x)', 0, 100).totalArea, 1e-6, 1e-12, 'decay');
  assertClose((areasOf('e^(-1000000x)', 0, 100).totalArea) * 1e6, 1, 1e-9, 'decay, as a share');
});

test('the trapezium rule on a straight line is equal even when the sums round', () => {
  assert.equal(trapeziumRule(bodyOf('x/3 + 0.1'), {}, 0.1, 1.3, 7)?.verdict, 'equal');
});

test('a small peak standing on a background is not missed', () => {
  assertClose(areasOf('e^(-100(x - 45.55)^2) + 1', -1000, 1000).totalArea, 2000 + Math.sqrt(Math.PI / 100), 1e-9, 'peak on 1');
  assertClose(areasOf('e^(-1000000(x - 0.7)^2) + x', 0, 10).totalArea, 50 + Math.sqrt(Math.PI / 1000000), 1e-9, 'peak on a line');
});

test('a curve whose breaks cannot all be found is refused, though every crossing can', () => {
  // The added part is nought times a curve that breaks far too often, so the value is simply x.
  assertRefused('x + 0|sin(100000x)|', 0, 10, 'not-accurate-enough', null);
});

test('a part with area on both sides of the axis is refused, in case a crossing is ever missed', () => {
  const plan = { f: Math.sin, errorAt: () => 1e-16, edges: [0, 2 * Math.PI], turningPoints: [] };
  assert.equal(integrate(plan), null);
  assert.equal(integrate({ ...plan, edges: [0, Math.PI, 2 * Math.PI] })?.length, 2);
});

test('a value seen once and then lost as the pieces are halved is refused, not called 0', () => {
  let onlyValueAt: number | null = null;
  const f = (x: number): number => (x === (onlyValueAt ??= x) ? 1 : 0);
  assert.equal(integrate({ f, errorAt: () => 0, edges: [0, 1], turningPoints: [] }), null);
});

function assertRefusedBetween(first: string, second: string, from: number, to: number, reason: AreaRefusal, at: number): void {
  for (const [one, other] of [[first, second], [second, first]] as const) {
    const result = areaBetweenCurves(bodyOf(one), bodyOf(other), {}, from, to);
    const message = `${one} and ${other} from ${from} to ${to}`;
    assert.ok(!result.ok, message);
    assert.equal(result.reason, reason, message);
    assertClose(result.at ?? NaN, at, 1e-9, message);
  }
}

test('of the breaks in two curves, the one further left is reported', () => {
  assertRefusedBetween('1/(x - 2)', '1/(x + 1)', -3, 3, 'asymptote-in-range', -1);
  assertRefusedBetween('1/(x - 2)', '\u221ax', -3, 3, 'undefined-in-range', -3);
  assertRefusedBetween('1/(x + 2)', '\u221ax', -3, 3, 'undefined-in-range', -3);
  assertRefusedBetween('1/(x + 2)', '\u221a(1 - x)', -3, 3, 'asymptote-in-range', -2);
});

test('an asymptote of one curve comes before a gap of the other at the same place', () => {
  assertRefusedBetween('1/x', '\u221a(-x)', -1, 1, 'asymptote-in-range', 0);
});

test('a break that the difference of two curves hides is still found', () => {
  assertRefusedBetween('ln x', 'ln x + x', 0, 1, 'asymptote-in-range', 0);
  assertRefusedBetween('\u221a(x^2 - 1)', '\u221a(x^2 - 1) + 1', -2, 2, 'undefined-in-range', -1);
});

test('a narrow peak on a background that bends more than it does is not left out', () => {
  // Such a sum has no turning point or inflection at the peak, so nothing about its shape says where to look.
  const peak = (height: number, width: number): number => height * width * Math.sqrt(Math.PI);
  assertClose(areasOf('5e^(-225(x - 14.8)^2) + x^4 + 1', 0, 20).totalArea, 640020 + peak(5, 1 / 15), 1e-9, 'on x^4');
  assertClose(areasOf('e^(-0.09(x - 517.3)^2) + 0.1x^2 + 1', 0, 1000).totalArea, 100000000 / 3 + 1000 + peak(1, 10 / 3), 1e-9, 'on x^2');
});

test('the asymptote wins a tie even when the difference of the curves has only the gap', () => {
  assertRefusedBetween('1/x + \u221a(-x)', '1/x', -1, 1, 'asymptote-in-range', 0);
});

test('when the breaks of one curve cannot all be found, no place is claimed', () => {
  const result = areaBetweenCurves(bodyOf('x + 0|sin(100000x)|'), bodyOf('1/x'), {}, -1, 1);
  assert.deepEqual(result, { ok: false, reason: 'not-accurate-enough', at: null });
});

/** The curve with its typed domain, which bodyOf leaves behind. */
function curveWithDomain(text: string): Expr {
  const statement = statementOf(text);
  assert.ok(statement.kind === 'cartesian', text);
  return restrictTo(statement.body, statement.domain);
}

test('the trapezium rule reaches an end that a typed domain leaves out', () => {
  const squares = trapeziumRule(curveWithDomain('x^2 for 0 < x < 2'), {}, 0, 2, 4);
  assertClose(squares?.estimate ?? NaN, 2.75, 1e-9, 'x^2');
  assert.equal(squares?.verdict, 'overestimate');
  // Heights 1, 1/2, 1/3, 1/4, 1/5 on strips 1 wide.
  const reciprocals = trapeziumRule(curveWithDomain('1/x for 0 < x < 5'), {}, 1, 5, 4);
  assertClose(reciprocals?.estimate ?? NaN, 0.6 + 1 / 2 + 1 / 3 + 1 / 4, 1e-9, '1/x');
});

test('an equal step that lands a rounding error from a hole does not get the area refused', () => {
  assertClose(areasOf('(x^2 - 0.09)/(x - 0.3)', 0.1, 0.500000000000002).totalArea, 0.24, 1e-9, 'x + 0.3');
});

test('a strip edge a rounding error from a hole does not get a height made of rounding', () => {
  // 0.1 + 0.2 is not quite 0.3, so the second edge is beside the hole at 0.3 and not on it. The curve is x + 0.3.
  const found = trapeziumRule(bodyOf('(x^2 - 0.09)/(x - 0.3)'), {}, 0.1, 0.5, 2);
  assertClose(found?.estimate ?? NaN, 0.24, 1e-9, 'hole beside an edge');
  assert.equal(found?.verdict, 'equal');
  // A little further off there is a value, but most of it is rounding.
  const nearby = trapeziumRule(bodyOf('(x^2 - 0.09)/(x - 0.3)'), {}, 0.1, 0.500000000000002, 2);
  assert.equal(nearby?.verdict, 'equal');
});

test('where the curve comes to no one height at an edge, there is no estimate', () => {
  assert.equal(trapeziumRule(bodyOf('|x|/x + x'), {}, -1, 1, 4), null);
  assert.equal(trapeziumRule(bodyOf('sin(1/x) x/x'), {}, 0, 1, 1), null);
});

test('a typed constant has a height at an end that its domain leaves out', () => {
  // It reads with no error at all, and a slip in the last digit of the estimate of its limit must not rule that out.
  for (const strips of [1, 3, 7, 13]) {
    const found = trapeziumRule(curveWithDomain('-20 for 0 <= x < 2'), {}, 0, 2, strips);
    assertClose(found?.estimate ?? NaN, -40, 1e-9, `${strips} strips`);
    assert.equal(found?.verdict, 'equal');
  }
});

test('a curve that is on the axis has an estimate of exactly 0', () => {
  assert.deepEqual(trapeziumRule(bodyOf('sin^2 x + cos^2 x - 1'), {}, 0, 5, 4), { estimate: 0, verdict: 'equal' });
  assert.deepEqual(trapeziumRule(bodyOf('x^2 - x^2'), {}, 10000, 0, 4), { estimate: 0, verdict: 'equal' });
});

test('a height at an edge is not given when it cannot be had closely enough', () => {
  // At the end, then at a middle edge where only one side creeps towards its value.
  assert.equal(trapeziumRule(bodyOf('\u221ax ln x'), {}, 0, 1, 4), null);
  assert.equal(trapeziumRule(bodyOf('(x + |x|)^0.5 ln|x|'), {}, -1, 1, 2), null);
  assert.equal(trapeziumRule(bodyOf('(|x| - x)^0.5 ln|x|'), {}, -1, 1, 2), null);
  // Over a wide range the height must be closer, as its error is multiplied by the width.
  assert.equal(trapeziumRule(bodyOf('x^0.4 ln x'), {}, 0, 100, 4), null);
});

test('an end is approached from inside the range when the limits run backwards', () => {
  const reciprocals = trapeziumRule(curveWithDomain('1/x for 0 < x < 5'), {}, 5, 1, 4);
  assertClose(reciprocals?.estimate ?? NaN, -(0.6 + 1 / 2 + 1 / 3 + 1 / 4), 1e-9, '1/x');
  const squares = trapeziumRule(curveWithDomain('x^2 for 0 < x < 2'), {}, 2, 0, 4);
  assertClose(squares?.estimate ?? NaN, -2.75, 1e-9, 'x^2');
});

test('the trapezium rule uses the values of the sliders', () => {
  assertClose(trapeziumRule(bodyOf('a x^2'), { a: 3 }, 0, 2, 4)?.estimate ?? NaN, 8.25, 1e-12, 'a x^2');
});

// ---------- Faults that a review put in and no test noticed ----------

test('regions far apart are not joined', () => {
  assert.equal(areasOf('|x - 1| + |x + 1| - 2', -50, 50).regions.length, 2);
});

test('equal is judged against the total area, as an integral may be 0', () => {
  assert.equal(trapeziumRule(bodyOf('sin x'), {}, 0, 2 * Math.PI, 5)?.verdict, 'equal');
});

test('rounding inside the curve counts towards the error allowed', () => {
  assertRefused('(x + 10000)^2 - 20000x - 100000000', 0, 1, 'not-accurate-enough', null);
});

test('a small curve worked out from large numbers is not taken to be on the axis', () => {
  const result = areaUnderCurve(bodyOf('x^2 + 1000000 - 1000000'), {}, 0, 0.01);
  assert.ok(!result.ok || Math.abs(result.totalArea - 1e-6 / 3) <= 1e-9 * (1e-6 / 3), 'refused, or right');
});

test('a crossing close to a limit is not mistaken for rounding', () => {
  assert.equal(areasOf('x - 1.00000005', 1, 1.0000001).regions.length, 2);
});

test('a fast rise at the right-hand end is not missed', () => {
  assertClose(areasOf('e^(1000000(x - 100))', 0, 100).totalArea * 1e6, 1, 1e-7, 'rise');
});
