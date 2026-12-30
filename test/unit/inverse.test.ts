import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile, normaliseAngles } from '../../src/core/evaluate.ts';
import { toPlainText } from '../../src/core/format.ts';
import { findInverseFormula, oneToOnePieces, valuesOnStretch } from '../../src/core/inverse.ts';
import type { AngleUnit, Expr, Interval, InverseFormula, ParameterValues } from '../../src/core/types.ts';
import { assertClose, between, statementOf } from '../support/helpers.ts';

const SHARES = [1e-6, 0.001, 0.07, 0.2, 0.33, 0.49, 0.5, 0.61, 0.8, 0.93, 0.999, 1 - 1e-6];

function typed(text: string): Expr {
  const statement = statementOf(text);
  assert.ok(statement.kind === 'cartesian');
  return statement.body;
}

/** f(inverse(y)) = y all the way along the stretch, and the answer is on the stretch. */
function assertUndoes(text: string, found: InverseFormula, stretch: Interval, unit: AngleUnit = 'radians', parameters: ParameterValues = {}): void {
  const f = compile(normaliseAngles(typed(text), unit), 'x', parameters);
  const inverse = compile(normaliseAngles(found.formula, unit), 'x', parameters);
  for (const share of SHARES) {
    const x = stretch.from + share * (stretch.to - stretch.from);
    const y = f(x);
    if (Number.isNaN(y)) continue;
    const back = inverse(y);
    assert.ok(back >= stretch.from - 1e-6 && back <= stretch.to + 1e-6, `${text}: ${toPlainText(found.formula)} leaves the stretch at x = ${x}`);
    assertClose(f(back), y, 1e-7, `${text}: ${toPlainText(found.formula)} at x = ${x}`);
  }
}

const EVERY_PIECE = [
  '2x + 3', 'x^2', 'x^3', 'x^4', 'x^5', 'x^-2', 'x^(2/3)', 'x^(3/2)', 'x^1.5', 'x^\u03c0', '1/x', '1/x^2', '\u221ax', '\u221bx', '|x - 2|', 'ln x', 'log_2 x', 'e^x', '2^x',
  'sin x', 'cos x', 'tan x', 'sec x', 'cosec x', 'cot x', 'sinh x', 'cosh x', 'tanh x', 'sech x', 'cosech x', 'coth x', 'sin^-1 x', 'cos^-1 x', 'tan^-1 x',
  'sinh^-1 x', 'cosh^-1 x', 'tanh^-1 x', '3 - 2 sin(2x + 1)', '(x - 1)^2 + 3', '\u221a(x + 2) - 1', '1/(x - 2) + 3', 'e^(1/x)', 'x^2 + x', '-2x^2 + 4x + 1',
  '(x + 1)/x', '1 + x/(x - 1)', '2(x + 1)/(3 - x)', '(x - 1)(x + 3)', 'x + x + 1', '(x^2 - 1)^2', 'ln|x|', '5 - 3/(x^3 + 1)',
];

test('every formula given undoes the function right across its stretch', () => {
  let formulas = 0;
  for (const text of EVERY_PIECE) {
    for (const piece of oneToOnePieces(typed(text), {}, between(-6, 6))) {
      const found = findInverseFormula(typed(text), 'radians', {}, piece);
      if (found === null) continue;
      formulas += 1;
      assertUndoes(text, found, piece);
    }
  }
  assert.ok(formulas > 70, `only ${formulas} formulas`);
});

test('pieces are never joined when they share a y-value', () => {
  const count = (text: string): number => oneToOnePieces(typed(text), {}, between(-10, 10)).length;
  // Each branch of cosec goes to the same infinity as the next.
  assert.equal(count('cosec x'), 7);
  assert.equal(count('1/x^2'), 2);
  // 1/x on the right of 0 shares nothing with 1/x + x just left of it, so those two are one stretch.
  assert.equal(count('1/x + x'), 3);
  assert.equal(count('tan x'), 7);
  assert.equal(count('e^(1/x)'), 1);
  // The two sides of the jump take none of each other's values.
  assert.equal(count('tan^-1(1/x)'), 1);
});

test('a flat stretch is left out, and no piece runs across it', () => {
  const ends = (text: string): number[][] => oneToOnePieces(typed(text), {}, between(-10, 10)).map(({ from, to }) => [from, to]);
  assert.deepEqual(ends('x + |x|'), [[0, 10]]);
  assert.deepEqual(ends('|x - 1| - |x + 1|'), [[-1, 1]]);
  assert.deepEqual(ends('|x - 1| + |x + 1|'), [[-10, -1], [1, 10]]);
  assert.deepEqual(ends('|x|/x'), []);
  // The two sides share no y-value here, so only the flat part between them keeps them apart.
  assert.deepEqual(ends('2x + |x - 1| - |x + 1| + |x - 1|/(x - 1)'), [[-10, -1], [1, 10]]);
});

test('a curve that cannot be followed has no pieces and no formula', () => {
  for (const text of ['sin(1000x)', 'tan(1/x)', 'x sin(1/x)']) assert.deepEqual(oneToOnePieces(typed(text), {}, between(-10, 10)), [], text);
  assert.equal(findInverseFormula(typed('sin(1000x)'), 'radians', {}, between(-10, 10)), null);
  // Wiggles too small for a few samples to see: only the search knows that it could not follow them.
  assert.deepEqual(oneToOnePieces(typed('x + sin(100000x)/50000'), {}, between(-10, 10)), []);
});

test('no formula for a stretch that is not one-to-one, or that is flat', () => {
  assert.equal(findInverseFormula(typed('x^2'), 'radians', {}, between(-10, 10)), null);
  assert.equal(findInverseFormula(typed('sin x'), 'radians', {}, between(0, 3)), null);
  assert.equal(findInverseFormula(typed('x + |x|'), 'radians', {}, between(-10, 10)), null);
  assert.equal(findInverseFormula(typed('4'), 'radians', {}, between(-10, 10)), null);
});

test('a joined stretch needs a formula that is right on every part of it', () => {
  // tan^-1 x is right on one side of the asymptote only.
  assert.equal(findInverseFormula(typed('tan x'), 'radians', {}, between(1, 2)), null);
  const stretch = between(0, Math.PI);
  const found = findInverseFormula(typed('sec x'), 'radians', {}, stretch);
  assert.equal(found && toPlainText(found.formula), 'sec^-1(x)');
});

const words = (text: string, stretch: Interval, unit: AngleUnit = 'radians'): string[] | undefined =>
  findInverseFormula(typed(text), unit, {}, stretch)?.machine.map(({ does, undoneBy }) => `${does} / ${undoneBy}`);

test('the words of the machine', () => {
  const all = between(-10, 10);
  assert.deepEqual(words('5 - x/2', all), ['divide by 2 / multiply by 2', 'subtract from 5 / subtract from 5']);
  assert.deepEqual(words('-(3/x) - 4', all), ['divide 3 by it / divide 3 by it', 'change the sign / change the sign', 'subtract 4 / add 4']);
  assert.deepEqual(words('\u221b(x^5)', all), ['raise to the power 5 / take the 5th root', 'cube root / cube']);
  assert.deepEqual(words('2^(\u221ax)', between(0, 10)), ['square root / square', '2 to the power of it / log to base 2']);
  assert.deepEqual(words('log(e^x)', all), ['e to the power of it / ln', 'log to base 10 / 10 to the power of it']);
  assert.deepEqual(words('sinh^-1(x^3)', all), ['cube / cube root', 'sinh^-1 / sinh']);
});

test('no machine when a step has two answers, even in the middle of a stretch', () => {
  assert.deepEqual(words('x^2 + 1', between(0, 10)), []);
  assert.deepEqual(words('|x| + 1', between(0, 10)), []);
  assert.deepEqual(words('cosh x', between(0, 10)), []);
  assert.deepEqual(words('sin x', between(2, 4)), []);
  assert.deepEqual(words('cos x', between(0, 3)), ['cos / cos^-1']);
  assert.deepEqual(words('tan x', between(-1.5, 1.5)), ['tan / tan^-1']);
});

test('angles in degrees: the formula and its turns are in degrees', () => {
  const cases: readonly (readonly [string, Interval, string])[] = [
    ['sin x', between(90, 270), '180 - sin^-1(x)'], ['cos x', between(180, 360), '360 - cos^-1(x)'], ['tan x', between(91, 269), 'tan^-1(x) + 180'],
  ];
  for (const [text, stretch, expected] of cases) {
    const found = findInverseFormula(typed(text), 'degrees', {}, stretch);
    assert.ok(found !== null, text);
    assert.equal(toPlainText(found.formula), expected);
    assertUndoes(text, found, stretch, 'degrees');
  }
});

test('a tiny stretch is checked as closely, for its size, as a wide one', () => {
  // The root x is within 1e-9 of minus it everywhere here, and still wrong.
  const found = findInverseFormula(typed('x^2'), 'radians', {}, between(-1e-10, 0));
  assert.equal(found && toPlainText(found.formula), '-\u221ax');
});

test('sliders stay as letters where x is written once', () => {
  const parameters = { a: -2, b: 3 };
  const stretch = between(0, 5);
  const found = findInverseFormula(typed('a x^2 + b'), 'radians', parameters, stretch);
  assert.ok(found !== null);
  assert.match(toPlainText(found.formula), /a/);
  assertUndoes('a x^2 + b', found, stretch, 'radians', parameters);
});

test('the values taken on a stretch, with ends that are only approached', () => {
  const values = (text: string, from: number, to: number): Interval => valuesOnStretch(typed(text), {}, between(from, to));
  assert.deepEqual(values('ln x', 0, 1), { from: -Infinity, to: 0, includesFrom: false, includesTo: true });
  assert.deepEqual(values('x^2', 0, 3), { from: 0, to: 9, includesFrom: true, includesTo: true });
  // tanh 100 is 1 to a computer, and e^-1000 is 0, but neither curve ever gets there.
  assert.deepEqual(values('tanh x', -100, 100), { from: -1, to: 1, includesFrom: false, includesTo: false });
  assert.deepEqual(values('e^x', -1000, 1000), { from: 0, to: Infinity, includesFrom: false, includesTo: false });
  const falling = values('-e^x', -5, 800);
  assert.deepEqual([falling.from, falling.includesFrom, falling.includesTo], [-Infinity, false, true]);
  assertClose(falling.to, -Math.exp(-5), 1e-12, 'the top');
  assert.deepEqual(values('(x - 1)^6 + 1', 1, 2), { from: 1, to: 2, includesFrom: true, includesTo: true });
  const hole = values('(x^2 - 1)/(x - 1)', 1, 3);
  assertClose(hole.from, 2, 1e-9, 'the hole');
  assert.equal(hole.includesFrom, false);
});
