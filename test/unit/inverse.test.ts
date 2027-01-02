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

test('every stretch of each of these has a formula, and it undoes the function right across it', () => {
  for (const text of EVERY_PIECE) {
    const { pieces } = oneToOnePieces(typed(text), {}, between(-6, 6));
    assert.ok(pieces.length > 0, `${text}: no stretches`);
    for (const piece of pieces) {
      const found = findInverseFormula(typed(text), 'radians', {}, piece);
      assert.ok(found, `${text}: no formula from ${piece.from} to ${piece.to}`);
      assertUndoes(text, found, piece);
    }
  }
});

test('pieces are never joined when they share a y-value', () => {
  const count = (text: string): number => oneToOnePieces(typed(text), {}, between(-10, 10)).pieces.length;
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
  const ends = (text: string): number[][] => oneToOnePieces(typed(text), {}, between(-10, 10)).pieces.map(({ from, to }) => [from, to]);
  assert.deepEqual(ends('x + |x|'), [[0, 10]]);
  assert.deepEqual(ends('|x - 1| - |x + 1|'), [[-1, 1]]);
  assert.deepEqual(ends('|x - 1| + |x + 1|'), [[-10, -1], [1, 10]]);
  assert.deepEqual(ends('|x|/x'), []);
  // The two sides share no y-value here, so only the flat part between them keeps them apart.
  assert.deepEqual(ends('2x + |x - 1| - |x + 1| + |x - 1|/(x - 1)'), [[-10, -1], [1, 10]]);
});

test('a curve that cannot be followed has no pieces and no formula', () => {
  const nothingKnown = { pieces: [], isOneToOne: false, isComplete: false };
  for (const text of ['sin(1000x)', 'tan(1/x)', 'x sin(1/x)']) assert.deepEqual(oneToOnePieces(typed(text), {}, between(-10, 10)), nothingKnown, text);
  assert.equal(findInverseFormula(typed('sin(1000x)'), 'radians', {}, between(-10, 10)), null);
  // Wiggles too small for a few samples to see: only the search knows that it could not follow them.
  assert.deepEqual(oneToOnePieces(typed('x + sin(100000x)/50000'), {}, between(-10, 10)), nothingKnown);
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

test('the whole curve is one-to-one only with one piece and no flat part', () => {
  const look = (text: string) => {
    const { pieces, isOneToOne, isComplete } = oneToOnePieces(typed(text), {}, between(-10, 10));
    return [pieces.length, isOneToOne, isComplete];
  };
  assert.deepEqual(look('1/x'), [1, true, true]);
  assert.deepEqual(look('x^2'), [2, false, true]);
  assert.deepEqual(look('x + |x|'), [1, false, true]);
  assert.deepEqual(look('4'), [0, false, true]);
});

/** An interval as written in maths: [ and ] where the end is taken. */
const written = ({ from, to, includesFrom, includesTo }: Interval, figures = 9): string =>
  `${includesFrom ? '[' : '('}${Number(from.toPrecision(figures))}, ${Number(to.toPrecision(figures))}${includesTo ? ']' : ')'}`;
const values = (text: string, from: number, to: number): string[] => valuesOnStretch(typed(text), {}, between(from, to)).map((part) => written(part));

test('values are joined where two parts meet at a value that is taken', () => {
  // A corner, and a turning point.
  assert.deepEqual(values('2x + |x|', -10, 10), ['[-10, 30]']);
  assert.deepEqual(values('x^2', -2, 3), ['[0, 9]']);
  // Two sides of a jump whose values overlap.
  assert.deepEqual(values('x - |x|/x', -10, 10), ['[-9, 9]']);
  assert.deepEqual(values('1/x^2', -10, 10), ['[0.01, Infinity)']);
  assert.deepEqual(values('cosec x', 0.1, 3), [`[1, ${Number((1 / Math.sin(0.1)).toPrecision(9))}]`]);
});

test('values are split by a jump and by a missing point, open on both sides', () => {
  assert.deepEqual(values('x + |x|/x', -10, 10), ['[-11, -1)', '(1, 11]']);
  assert.deepEqual(values('(x^2 - 1)/(x - 1)', 0, 5), ['[1, 2)', '(2, 6]']);
  assert.deepEqual(values('1/x', -10, 10), ['(-Infinity, -0.1]', '[0.1, Infinity)']);
  assert.deepEqual(values('1/x + x', -10, 10), ['(-Infinity, -2]', '[2, Infinity)']);
});

test('joined values keep the furthest end, and take it if either part does', () => {
  // A hole at one end of one part, where the other part takes the same height.
  assert.deepEqual(values('x^2 (x + 2)/(x + 2)', -2, 2), ['[0, 4]']);
  assert.deepEqual(values('-|x| (x + 2)/(x + 2)', -2, 2), ['[-2, 0]']);
  // The second part goes on to infinity where the first stops.
  assert.deepEqual(values('1/(4 - x^2)', -1, 2), ['[0.25, Infinity)']);
});

test('the values taken on a stretch, with ends that are only approached', () => {
  assert.deepEqual(values('ln x', 0, 1), ['(-Infinity, 0]']);
  assert.deepEqual(values('x^2', 0, 3), ['[0, 9]']);
  // tanh 100 is 1 to a computer, and e^-1000 is 0, but neither curve ever gets there.
  assert.deepEqual(values('tanh x', -100, 100), ['(-1, 1)']);
  assert.deepEqual(values('e^x', -1000, 1000), ['(0, Infinity)']);
  assert.deepEqual(values('-e^x', -5, 800), [`(-Infinity, ${Number((-Math.exp(-5)).toPrecision(9))}]`]);
  assert.deepEqual(values('(x - 1)^6 + 1', 1, 2), ['[1, 2]']);
  assert.deepEqual(values('4', -1, 1), ['[4, 4]']);
  // Nothing is said about a curve that cannot be followed, or that has no values.
  assert.deepEqual(values('sin(1000x)', -10, 10), []);
  assert.deepEqual(values('ln x', -10, -5), []);
});

const formulaOn = (text: string, from: number, to: number): string | null => {
  const found = findInverseFormula(typed(text), 'radians', {}, between(from, to));
  return found && toPlainText(found.formula);
};

test('a stretch is compared with every stretch in its group, not only the last', () => {
  // The third stretch shares values with the first, and none with the second.
  const found = oneToOnePieces(typed('x + 5|x|/x - 8|x - 1|/(x - 1)'), {}, between(-10, 10));
  assert.deepEqual([found.pieces.length, found.isOneToOne], [2, false]);
});

test('heights a hair apart are two heights, well clear of any asymptote', () => {
  assert.equal(oneToOnePieces(typed('10^-13 x + 10^-13 |x|/x'), {}, between(-10, 10)).isOneToOne, true);
});

test('an end the range leaves out is left out of the stretch and of its values', () => {
  const open: Interval = { from: 0, to: 2, includesFrom: false, includesTo: false };
  const [piece] = oneToOnePieces(typed('x^2'), {}, open).pieces;
  assert.deepEqual(piece, open);
  assert.deepEqual(valuesOnStretch(typed('x^2'), {}, open), [{ from: 0, to: 4, includesFrom: false, includesTo: false }]);
});

test('nothing is told about a curve that cannot be judged', () => {
  for (const text of ['sin(1/x)', 'tan(e^x)']) {
    assert.deepEqual(oneToOnePieces(typed(text), {}, between(-10, 10)), { pieces: [], isOneToOne: false, isComplete: false }, text);
    assert.deepEqual(valuesOnStretch(typed(text), {}, between(-10, 10)), [], text);
  }
});

test('an asymptote gives an end of the values only where the curve runs out towards it', () => {
  // All within 1e-9 of the asymptote, so the stretch keeps its own values.
  assert.deepEqual(values('e^(-x)', 25, 30), ['[9.35762297e-14, 1.38879439e-11]']);
  assert.deepEqual(values('1/x^2', 1e5, 2e5), ['[2.5e-11, 1e-10]']);
  // It crosses the height of its asymptote again and again on the way, and takes that height.
  for (const piece of oneToOnePieces(typed('e^(-x) sin x'), {}, between(0, 40)).pieces.slice(-2)) {
    assert.equal(valuesOnStretch(typed('e^(-x) sin x'), {}, piece).length, 1);
  }
  assert.deepEqual(values('coth x', 0, 220), ['(1, Infinity)']);
  assert.deepEqual(values('tanh x', 0, 400), ['[0, 1)']);
});

test('no end is written as minus 0', () => {
  const [interval] = valuesOnStretch(typed('-x^2'), {}, between(0, 1));
  assert.ok(interval && Object.is(interval.to, 0));
});

test('a gentle rise a long way up is still a rise', () => {
  assert.equal(oneToOnePieces(typed('10^10 + x'), {}, between(0, 1)).isOneToOne, true);
});

test('no formula is given that could not be checked', () => {
  // Every value is too large for a computer number, so there is nothing to check against.
  assert.equal(formulaOn('e^x', 800, 900), null);
  // About half the places can be checked here, and that is enough.
  assert.equal(formulaOn('e^x', 700, 720), 'ln(x)');
});

test('the right one of two near answers is picked, even on a very narrow stretch', () => {
  assert.equal(formulaOn('x^2 - 2x', 0.9999, 1), '1 - \u221a(x + 1)');
  assert.equal(formulaOn('x^2 - 2x', 1, 1.0001), '1 + \u221a(x + 1)');
});

test('a ratio and a square are written with a positive term first', () => {
  assert.equal(formulaOn('x/(1 - x)', 2, 5), 'x/(x + 1)');
  assert.equal(formulaOn('(x + 1)/(2 - x)', 3, 5), '(2x - 1)/(x + 1)');
  assert.equal(formulaOn('1 - x/(x + 1)', 0, 5), '(1 - x)/x');
  assert.equal(formulaOn('4 - x^2', 0, 2), '\u221a(4 - x)');
});

test('a formula is found for a function with a domain of its own, and for turns of 2 either way', () => {
  assert.equal(formulaOn('x^2 for x > 0', 1, 2), '\u221ax');
  assert.equal(formulaOn('sin x', 11, 14), 'sin^-1(x) + 4\u03c0');
  assert.equal(formulaOn('sin x', -14, -11), 'sin^-1(x) - 4\u03c0');
  assert.equal(formulaOn('sec x', 4, 6), '2\u03c0 - sec^-1(x)');
});

test('a formula that takes many tries is still found', () => {
  for (const piece of oneToOnePieces(typed('sin(x^2)^2'), {}, between(-3, 3)).pieces) {
    assert.ok(findInverseFormula(typed('sin(x^2)^2'), 'radians', {}, piece), `${piece.from} to ${piece.to}`);
  }
});

test('each machine says what it does and how it is undone', () => {
  const rows: readonly (readonly [string, number, number, string, string])[] = [
    ['tanh x', -1, 1, 'tanh', 'tanh^-1'], ['cosh^-1 x', 2, 3, 'cosh^-1', 'cosh'], ['tanh^-1 x', 0, 0.5, 'tanh^-1', 'tanh'],
    ['x^11', 1, 2, 'raise to the power 11', 'take the 11th root'], ['x^(1/12)', 1, 2, 'take the 12th root', 'raise to the power 12'],
    ['x^13', 1, 2, 'raise to the power 13', 'take the 13th root'], ['x^21', 1, 1.5, 'raise to the power 21', 'take the 21st root'],
    ['x^-5', 1, 2, 'raise to the power -5', 'take the 5th root of 1 over it'],
    ['log_x 8', 2, 4, 'take the log of 8 to base it', 'raise 8 to the power 1 over it'],
  ];
  for (const [text, from, to, does, undoneBy] of rows) {
    assert.deepEqual(findInverseFormula(typed(text), 'radians', {}, between(from, to))?.machine, [{ does, undoneBy }], text);
  }
});

test('an end where the function has no value is not part of the stretch', () => {
  const [left, right] = oneToOnePieces(typed('1/x^2'), {}, between(-10, 10)).pieces;
  assert.deepEqual([left?.includesTo, right?.includesFrom], [false, false]);
});

test('a formula is not given where rounding leaves too little to check it by', () => {
  assert.equal(formulaOn('10^13 + x', 0, 1), null);
});

test('a lowest value of minus 0 is written as 0', () => {
  const [interval] = valuesOnStretch(typed('-x'), {}, between(-1, 0));
  assert.ok(interval && Object.is(interval.from, 0));
});

test('a tiny height is not called 0, so two sides that overlap by a hair are seen to', () => {
  const text = '10^-13 x - 10^-13 |x|/x';
  assert.equal(oneToOnePieces(typed(text), {}, between(-10, 10)).isOneToOne, false);
  assert.equal(valuesOnStretch(typed(text), {}, between(-10, 10)).length, 1);
});

test('a height a curve crosses, or one it only passes through, is one it takes', () => {
  // It comes down through 0 to just below it, where its asymptote is.
  const [crossing] = valuesOnStretch(typed('(20 - x) e^(-x)'), {}, between(0, 21));
  assert.ok(crossing && crossing.from < 0 && crossing.includesFrom);
  // At a zero of an oscillation the curve is at its asymptote, and will leave it again.
  const [swinging] = valuesOnStretch(typed('(sin x)/x'), {}, between(30, 10 * Math.PI));
  assert.ok(swinging?.includesTo);
});

test('a formula is tidy, and sec is no machine', () => {
  assert.equal(formulaOn('-x + 3', 0, 1), '3 - x');
  assert.equal(formulaOn('-\u221ax', 1, 4), 'x^2');
  assert.equal(formulaOn('-\u221bx', 1, 8), '(-x)^3');
  assert.equal(formulaOn('-x^2 + 2x', 1, 3), '1 + \u221a(1 - x)');
  assert.deepEqual(findInverseFormula(typed('sec x'), 'radians', {}, between(0, Math.PI))?.machine, []);
});

test('a stretch that is seen to rise and fall, so a turn was missed, is not judged', () => {
  assert.equal(oneToOnePieces(typed('1/sin(ln x)'), {}, between(-10, 10)).isComplete, false);
});

test('a hole inside the range is a height not taken, even where the curve has settled', () => {
  assert.equal(valuesOnStretch(typed('e^(-x) (x - 25)/(x - 25)'), {}, between(0, 40)).length, 2);
});

test('a height crept towards is given rightly or not at all', () => {
  // Coming up to 0, each is still a long way from 0.0001 when a computer runs out of x to try.
  for (const text of ['0.0001 + x^0.3 ln x', '0.0001 + \u221ax ln x']) {
    for (const piece of valuesOnStretch(typed(text), {}, between(0, 0.01))) {
      assertClose(piece.to, 0.0001, 1e-9, text);
    }
  }
});

test('an end inside the range is its own height, not that of an asymptote further out', () => {
  // Falling all the way, with a corner at 25 where it is within 1e-9 of 0.
  assert.equal(oneToOnePieces(typed('e^(-x) (1 + |x - 25|/1000)'), {}, between(0, 40)).isOneToOne, true);
});

/** Each piece, then the values it takes. */
const piecesOf = (text: string, from: number, to: number): string[][] => oneToOnePieces(typed(text), {}, between(from, to)).pieces.map((piece) =>
  [written(piece, 6), ...valuesOnStretch(typed(text), {}, piece).map((part) => written(part))]);

test('at an edge that is a number no computer can hold, the height is exact and is taken', () => {
  // One root inside another, a height that needs the inner one to be exactly 0, and approaches too slow to follow.
  assert.deepEqual(piecesOf('\u221a(1 - \u221a(5 - x^2))', 0, 3), [['[2, 2.23607]', '[0, 1]']]);
  assert.deepEqual(piecesOf('5 - x^2 + \u221a(5 - x^2)', 0, 3), [['[0, 2.23607]', '[0, 7.23606798]']]);
  for (const power of ['(1/20)', '0.01']) {
    assert.deepEqual(valuesOnStretch(typed(`(5 - x^2)^${power}`), {}, between(0, 3)).map(({ from, includesFrom }) => [from, includesFrom]), [[0, true]], power);
  }
  assert.deepEqual(piecesOf('(5 - x^2)^x', 1.5, 3), [['[1.5, 2.23607]', '[0, 4.56035909]']]);
  assert.deepEqual(piecesOf('cosh^-1(x^2 - 1) + \u03c0', 0, 2), [['[1.41421, 2]', '[3.14159265, 4.90433983]']]);
  assert.deepEqual(piecesOf('sin^-1(x^2 - 6)', 0, 2.5), [['[2.23607, 2.5]', '[-1.57079633, 0.252680255]']]);
  assert.deepEqual(piecesOf('sec^-1(1 - x^2)', 0, 2), [['[1.41421, 2]', '[1.91063324, 3.14159265]']]);
  assert.deepEqual(piecesOf('sec^-1(x^2 - 1)', 0, 2), [['[1.41421, 2]', '[0, 1.23095942]']]);
  assert.deepEqual(piecesOf('cosec^-1(x^2 - 1)', 1.2, 2), [['[1.41421, 2]', '[0.339836909, 1.57079633]']]);
  assert.deepEqual(piecesOf('cos^-1(x^2 - 4)', 0, 3), [['[1.73205, 2.23607]', '[0, 3.14159265]']]);
  assert.deepEqual(piecesOf('sech^-1(x^2 - 2) + \u03c0', 1.6, 2), [['[1.6, 1.73205]', '[3.14159265, 4.32490306]']]);
  assert.deepEqual(piecesOf('cosec^-1(1 - x^2)', 1.2, 2), [['[1.41421, 2]', '[-1.57079633, -0.339836909]']]);
  assert.deepEqual(piecesOf('sin^-1(6 - x^2)', 2, 2.5), [['[2.23607, 2.5]', '[-0.252680255, 1.57079633]']]);
  assert.deepEqual(piecesOf('cos^-1(6 - x^2) + \u03c0', 2, 2.5), [['[2.23607, 2.5]', '[3.14159265, 4.96506924]']]);
  assert.deepEqual(piecesOf('sec^-1(x^2 - 4) + \u03c0', 2, 3), [['[2.23607, 3]', '[3.14159265, 4.51103106]']]);
  // So is the height at a corner or a repeated root.
  assert.deepEqual(piecesOf('\u221a|x^2 - 5|', 0, 3), [['[0, 2.23607]', '[0, 2.23606798]'], ['[2.23607, 3]', '[0, 2]']]);
  assert.deepEqual(piecesOf('\u221a(x^4 - 10x^2 + 25)', 0, 2.5), [['[0, 2.23607]', '[0, 5]'], ['[2.23607, 2.5]', '[0, 1.25]']]);
});

test('no height is taken where the function stops for want of a value', () => {
  assert.deepEqual(piecesOf('1/\u221a(3 - x^2)', 0, 3), [['[0, 1.73205)', '[0.577350269, Infinity)']]);
  assert.deepEqual(piecesOf('sech^-1(x^2 - 2)', 0, 2), [['(1.41421, 1.73205]', '[0, Infinity)']]);
  assert.deepEqual(piecesOf('sin x ln(sin x)', 3, 4), [['[3, 3.14159)', '[-0.276333386, 0)']]);
  assert.deepEqual(values('e^(1/tan x)', 3, 3.2), ['(0, 0.000898078972]', '[26739712.5, Infinity)']);
});

test('neither side of a jump takes the height at a place where there is none', () => {
  assert.deepEqual(piecesOf('x + |x^2 - 2|/(x^2 - 2)', 0, 3), [['[0, 3]', '[-1, 0.414213562)', '(2.41421356, 4]']]);
  assert.deepEqual(piecesOf('tan^-1(1/(x^2 - 2))', 0, 3), [['[0, 3]', '(-1.57079633, -0.463647609]', '[0.141897055, 1.57079633)']]);
});

test('an end of the range beside an edge is the edge only if it is within rounding of it, or just past it', () => {
  const lowest = (to: number): readonly [number | undefined, boolean | undefined] => {
    const [part] = valuesOnStretch(typed('\u221a(5 - x^2)'), {}, between(0, to));
    return [part?.from, part?.includesFrom];
  };
  const edge = Math.sqrt(5);
  for (const to of [edge - 4e-16, edge, edge + 4e-16, edge + 5e-13]) assert.deepEqual(lowest(to), [0, true], `${to}`);
  for (const distance of [5e-13, 1e-13]) {
    const [justInside, isTaken] = lowest(edge - distance);
    assertClose((justInside ?? NaN) / Math.sqrt(distance * 2 * edge), 1, 1e-2, `${distance} inside`);
    assert.equal(isTaken, true);
  }
});

test('a small height at an edge is not called 0', () => {
  assert.deepEqual(values('\u221a(5 - x^2) + 10^-13', 0, 3), ['[1e-13, 2.23606798]']);
});

test('a flat part takes its value, even beside a hole or with its ends left out', () => {
  assert.deepEqual(values('(x^2 - 2)/(x^2 - 2)', 0, 3), ['[1, 1]']);
  const open: Interval = { from: 0, to: 2, includesFrom: false, includesTo: false };
  assert.deepEqual(valuesOnStretch(typed('4'), {}, open), [{ from: 4, to: 4, includesFrom: true, includesTo: true }]);
});

test('a function that grows without limit at 0 has no value there, however the 0 is worked out', () => {
  for (const name of ['coth', 'cosech', 'cosech^-1', 'sech^-1']) {
    const pieces = piecesOf(`${name}(x^2 - 2)`, 1.2, 1.7).map(([piece]) => piece);
    assert.deepEqual(pieces, name === 'sech^-1' ? ['(1.41421, 1.7]'] : ['[1.2, 1.7]'], name);
    const heights = valuesOnStretch(typed(`${name}(x^2 - 2)`), {}, between(1.2, 1.7));
    assert.deepEqual([heights.at(-1)?.to, heights.at(-1)?.includesTo], [Infinity, false], name);
  }
});

test('a height close to an asymptote, or on a large scale, is still a height', () => {
  // Close to an asymptote, the height is 1 over the square root of 2 x 5e-13 x \u221a5, to the digits x itself has.
  const [tall] = valuesOnStretch(typed('1/\u221a(5 - x^2)'), {}, between(0, Math.sqrt(5) - 5e-13));
  assertClose((tall?.to ?? NaN) / 668740, 1, 1e-3, 'close to an asymptote');
  // A large scale is not an asymptote: these curves have a height at their edge.
  assert.deepEqual(piecesOf('10^20 (x^2 - 5) + \u221a(x^2 - 5)', 0, 3).map(([piece]) => piece), ['[2.23607, 3]']);
  assert.deepEqual(values('\u221a(10^20 (x^2 - 5))', 0, 3), ['[0, 20000000000]']);
  // So do multiplied-out ones with close roots far from 0, though each of their terms is rounded.
  assert.deepEqual(values('\u221a(x^2 - 200000x + 9999999997)', 100000, 100010), ['[0, 9.8488578]']);
  assert.deepEqual(values('|x^2 - 200000x + 9999999997|', 100000, 100010), ['[0, 97]']);
});

// Expected heights worked out to 60 figures at the number a computer holds for each typed end. So close to the asymptote
// a computer is itself a few parts in a hundred out, so they are compared to within 5 in a hundred.
test('a root of a fraction, on a range that ends almost on its asymptote, still goes up as far as it does', () => {
  const cases: readonly (readonly [string, number, number, number, number])[] = [
    // The text, the range, the lowest height and the highest.
    ['\u221a(1/(x^2 - 3))', 1.73205080756888, 2.732, 0.473310859131997, 10178793.0052357],
    ['\u221a(1/(12 - x^2))', 0, 3.46410161513775, 0.288675134594813, 5576428.34149194],
    ['\u221a(1/(x^2 - 12))', 3.46410161513776, 4.5, 0.348155311911396, 5089396.50261783],
    ['\u221a(1/(x^2 - 17))', 4.12310562561767, 5.5, 0.274721127897378, 3516669.24791169],
    ['\u221a(1/(20 - x^2))', 0, 4.47213595499957, 0.223606797749979, 3421093.41976778],
  ];
  for (const [text, from, to, lowest, highest] of cases) {
    const [part, ...others] = valuesOnStretch(typed(text), {}, between(from, to));
    assert.ok(part !== undefined && others.length === 0, text);
    assertClose(part.from, lowest, 1e-9, text);
    assertClose(part.to / highest, 1, 0.05, text);
    assert.deepEqual([part.includesFrom, part.includesTo], [true, true], text);
  }
});

test('a root of a fraction, on a range typed just past its asymptote, still goes up without limit', () => {
  const [part, ...others] = valuesOnStretch(typed('\u221a(1/(x^2 - 3))'), {}, between(1.73205080756887, 2.5));
  assert.ok(part !== undefined && others.length === 0);
  assertClose(part.from, 0.554700196225229, 1e-9, 'lowest');
  assert.deepEqual([part.to, part.includesFrom, part.includesTo], [Infinity, true, false]);
});

// Beside a repeated zero, multiplied out and large, the input of the root is all rounding noise, and smaller than its error.
test('a root of a repeated zero, multiplied out with a large coefficient, still starts at exactly 0', () => {
  const cases: readonly (readonly [string, number, number])[] = [
    // The text, the top of the range and the highest height, worked out to 60 figures.
    ['\u221a(10^14(x^3 - 3\u221a7x^2 + 21x - 7\u221a7))', 5.645751311064591, 51961524.227066],
    ['\u221a(10^8(x^6 - 3027x^4 + 3054243x^2 - 1027243729))', 34.76476034853718, 28197036.9897082],
  ];
  for (const [text, to, highest] of cases) {
    const [part, ...others] = valuesOnStretch(typed(text), {}, between(0, to));
    assert.ok(part !== undefined && others.length === 0, text);
    assert.deepEqual([part.from, part.includesFrom, part.includesTo], [0, true, true], text);
    assertClose(part.to / highest, 1, 1e-6, text);
  }
});
