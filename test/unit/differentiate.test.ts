import assert from 'node:assert/strict';
import { test } from 'node:test';
import fixtures from '../../fixtures/functions.json' with { type: 'json' };
import { countParts, differentiate, isGivenUp, simplify } from '../../src/core/differentiate.ts';
import { compile, normaliseAngles } from '../../src/core/evaluate.ts';
import type { Expr, FunctionName, ParameterValues, RealFunction } from '../../src/core/types.ts';
import { substituteParameters } from '../../src/core/references.ts';
import { assertClose, bodyOf } from '../support/helpers.ts';

const SAMPLE_POINTS = [-8, -3.3, -2, -1.5, -0.7, -0.45, -0.2, 0.2, 0.45, 0.7, 1.3, 1.5, 2.7, 3.3];
const STEP = 1e-5;

/** The gradient found without differentiating anything, or null where the neighbourhood is too rough to trust. */
function measuredGradient(f: RealFunction, x: number): number | null {
  const central = (step: number): number => (f(x + step) - f(x - step)) / (2 * step);
  const coarse = central(STEP);
  const fine = central(STEP / 2);
  if (!(Math.abs(coarse) < 1e4) || !(Math.abs(coarse - fine) <= 1e-6 * Math.max(1, Math.abs(coarse)))) return null;
  return fine;
}

/** The derivative agrees with the measured gradient, and has a value wherever a gradient can be measured. */
function assertGradientMatches(expr: Expr, label: string, parameters: ParameterValues = {}): number {
  const original = compile(expr, 'x', parameters);
  const gradient = compile(differentiate(expr, 'x'), 'x', parameters);
  let pointsChecked = 0;
  for (const x of SAMPLE_POINTS) {
    const measured = measuredGradient(original, x);
    if (measured === null || !(Math.abs(original(x)) < 1e4)) continue;
    assertClose(gradient(x), measured, 1e-5, `gradient of ${label} at ${x}`);
    pointsChecked += 1;
  }
  return pointsChecked;
}

const FUNCTION_NAMES: readonly FunctionName[] = [
  'sin', 'cos', 'tan', 'sec', 'cosec', 'cot', 'asin', 'acos', 'atan', 'asec', 'acosec', 'acot',
  'sinh', 'cosh', 'tanh', 'sech', 'cosech', 'coth', 'asinh', 'acosh', 'atanh', 'asech', 'acosech', 'acoth', 'ln', 'abs',
];

for (const name of FUNCTION_NAMES) {
  test(`chain rule through ${name} matches a measured gradient`, () => {
    let pointsChecked = 0;
    for (const inside of ['x', '0.3x + 0.1', 'x^2 - 0.5', '2 - x/3']) {
      pointsChecked += assertGradientMatches({ kind: 'call', name, argument: bodyOf(inside) }, `${name}(${inside})`);
    }
    assert.ok(pointsChecked >= 8, `${name}: only ${pointsChecked} points checked`);
  });
}

const AWKWARD = [
  'x^x', '(x^2 + 1)^x', '2^(x^2)', 'x^(sin x)', '(sin x)^(cos x)', '|x|^x', '|x|^3', '|x^2 - 4|', '|sin x|', 'ln|x|', 'ln(x^2)',
  'x^(1/3)', 'x^(2/3)', 'x^(-2/3)', 'x^(4/6)', 'x^(3/2)', 'x^1.5', 'x^\u03c0', 'x^(1+1)', '\u221bx', '\u221b(x^2 - 1)', '\u221a(1 + \u221ax)',
  'sinh^-1(x^2)', 'cosh^-1(x^2)', 'tanh^-1(x/4)', 'log_2(x^2 + 1)', 'log_x 2', 'log x', '1/(1 + e^-x)', 'x/(x^2 - 1)',
  'sin x/x', '(x + 1)(x - 2)(x - 3)', 'x e^-x', 'sin^2 x', 'sin(cos(tan x))', 'sin(x^2)/(1 + cos x)', 'x|x - 1|',
] as const;

for (const text of AWKWARD) {
  test(`gradient and second gradient of ${text} match measured ones`, () => {
    assert.ok(assertGradientMatches(bodyOf(text), text) > 0);
    assertGradientMatches(differentiate(bodyOf(text), 'x'), `the gradient of ${text}`);
  });
}

test('every fixture function: second derivative matches a measured one', () => {
  for (const { text, unit } of fixtures) {
    assertGradientMatches(differentiate(normaliseAngles(bodyOf(text), unit === 'degrees' ? 'degrees' : 'radians'), 'x'), `the gradient of ${text}`);
  }
});

test('sliders as exponents and coefficients', () => {
  for (const sliderValue of [-2, 0.5, 1, 2, 3, 1 / 3]) {
    for (const text of ['x^a', 'a^x', 'x^(a - 1)', 'a x^2 + a', 'e^(a x)']) assertGradientMatches(bodyOf(text), `${text}, a = ${sliderValue}`, { a: sliderValue });
  }
});

const gradientAt = (text: string, x: number): number => compile(differentiate(bodyOf(text), 'x'), 'x', {})(x);

test('no gradient where there really is none', () => {
  const none: readonly (readonly [string, number])[] = [
    ['|x|', 0], ['|x - 2|', 2], ['|x^2 - 4|', -2], ['\u221ax', 0], ['\u221bx', 0], ['x^(1/3)', 0], ['x^(2/3)', 0], ['1/x', 0], ['sin^-1 x', 1],
    ['cos^-1 x', -1], ['cosh^-1 x', 1], ['tan x', Math.PI / 2], ['x^x', -2],
  ];
  for (const [text, x] of none) assertClose(gradientAt(text, x), NaN, 0, `${text} at ${x}`);
});

test('a gradient that exists is not lost', () => {
  const some: readonly (readonly [string, number, number])[] = [
    ['\u221bx', -8, 1 / 12], ['x^(2/3)', -8, -1 / 3], ['x^(1/3)', -8, 1 / 12], ['x^1', 0, 1], ['x^0', 0, 0], ['x^2', 0, 0], ['|x^2|', 0, 0],
    ['|x|^2', 0, 0], ['|e^x - 1|', 1, Math.E], ['cosh^-1(|x| + 2)', 1, 1 / Math.sqrt(8)],
  ];
  for (const [text, x, expected] of some) assertClose(gradientAt(text, x), expected, 1e-12, `${text} at ${x}`);
});

test('differentiating with respect to another letter', () => {
  assertClose(compile(differentiate({ kind: 'variable', name: 'theta' }, 'theta'), 'theta', {})(5), 1, 0, 'theta');
  assertClose(compile(differentiate(bodyOf('x^2'), 't'), 'x', {})(5), 0, 0, 'no t in x^2');
});

test('simplify never fills a gap, never loses a point and never changes a value', () => {
  const texts = [
    'x/x', '0/x', '0x/x', '0 ln x', 'ln x - ln x', '\u221ax - \u221ax', '0 \u00d7 1/x', '(ln x)^0', '1/(1/x)', '1/(x/(x - 1))', 'x/(x/2)', '(x/x)/x',
    'x^((1+1)/3)', 'x^(2/6)', 'x^(-2/6)', 'x^(x - x)', 'x^(x/x)', '(x - 3)^(2\u00d71/3)', '2^-2 x', 'x \u00d7 3 \u00d7 2/6', '-(-x)', 'x - (x - 1)', 'ln e \u00d7 x',
    '-x \u00d7 -x', '0.1x + 0.2x', '(1/2)x^2 + x^2/2', '2x/4', 'x/2x', '1/0 + x', '0^0 + x',
  ];
  for (const text of texts) {
    const typed = compile(bodyOf(text), 'x', {});
    const tidied = compile(simplify(bodyOf(text)), 'x', {});
    for (const x of [...SAMPLE_POINTS, -1, 0, 1, 3, 8]) assertClose(tidied(x), typed(x), 1e-12, `${text} at ${x}`);
  }
});

test('simplify gathers numbers and like terms', () => {
  const partsAfterTidying = (text: string): number => countParts(simplify(bodyOf(text)));
  for (const [typed, written] of [['x \u00d7 3', '3x'], ['4x^3/4', 'x^3'], ['2x + 3x', '5x'], ['x - x', '0'], ['ln e', '1'], ['x^1 + 0', 'x'], ['-(-x)', 'x']] as const) {
    assert.equal(partsAfterTidying(typed), countParts(bodyOf(written)), `${typed} gives ${written}`);
  }
});

/** sin sin ... sin x, which grows very fast when differentiated. */
function sinesOfSines(depth: number): Expr {
  let expr: Expr = { kind: 'variable', name: 'x' };
  for (let level = 0; level < depth; level += 1) expr = { kind: 'call', name: 'sin', argument: expr };
  return expr;
}

test('a derivative too long to work with is given up, quickly, and has no value', () => {
  const second = differentiate(differentiate(sinesOfSines(500), 'x'), 'x');
  assert.ok(isGivenUp(second));
  assert.ok(isGivenUp(differentiate(second, 'x')), 'and so is anything worked out from it');
  assertClose(compile(second, 'x', {})(1), NaN, 0, 'given up');
});

test('second derivatives of ordinary nested functions stay a manageable size', () => {
  const second = differentiate(differentiate(bodyOf('sin(x^2 e^(x/(x+1)))'), 'x'), 'x');
  assert.ok(!isGivenUp(second));
  assert.ok(countParts(second) < 1000, `${countParts(second)} parts`);
});

const tidiedValue = (text: string, x: number): number => compile(simplify(bodyOf(text)), 'x', { a: 0 })(x);

test('a common factor is cancelled only where the gap stays anyway', () => {
  const kept: readonly (readonly [string, number])[] = [
    ['x/x + x/x', 0], ['x^3/x^2', 0], ['(x/x) x', 0], ['ln(x + 1)/ln(x + 1)', -2], ['(1/x)/(1/x)', 0], ['a/a', 0], ['sin(x)^2/sin(x)', 0],
    ['x/x - x/x', 0], ['0/x + 0/x', 0], ['(x/x + 1/x^0) x/x', 0], ['|x|/|x|', 0], ['(x - 1)^2/(x - 1) + ln x', 1], ['x/x + \u221ax', 0],
  ];
  for (const [text, x] of kept) assertClose(tidiedValue(text, x), NaN, 0, text);
});

test('cancelled and gathered expressions keep every value and every gap', () => {
  const texts = [
    'ln x + x/x', 'x/x + ln x', 'x^2/x^3', '(x - 1)/(x - 1)^2', 'x \u00d7 x \u00d7 x', '(x^2)^2/x', 'x/x + 2x/x^2', 'x/x + 1/x', '1/x - 1/x', '0/x + 1/x',
    '2a x/a^2', 'ln(x) x/x', 'sin(x)/sin(x) + cot x', '(x + 1)^2/(x + 1)^3', 'cos(x) cos(x)',
  ];
  for (const text of texts) {
    const typed = compile(bodyOf(text), 'x', { a: 0 });
    for (const x of [...SAMPLE_POINTS, -1, 0, 1, 3, Math.PI]) assertClose(tidiedValue(text, x), typed(x), 1e-12, `${text} at ${x}`);
  }
});

test('rounding is for the results of arithmetic only', () => {
  const exponent = 0.1 * 3 * 10;
  assert.ok(!Number.isInteger(exponent));
  assertClose(tidiedValue('(-2)^(0.1 \u00d7 3 \u00d7 10)', 0), NaN, 0, 'not quite a whole power');
  assert.deepEqual(simplify(bodyOf('1.0000000000000002 x')), bodyOf('1.0000000000000002 x'));
});

test('u times |u| keeps its gradient where u is 0, in any order and with numbers or sliders in the product', () => {
  const cases: readonly (readonly [string, number])[] = [
    ['x|x|', 0], ['|x| x', 0], ['3x|x|', 0], ['a x|x|', 0], ['-x|x|', 0], ['x|-x|', 0], ['(x - 2)|x - 2|', 2], ['2x|2x|/5', 0], ['|x| \u00d7 4 \u00d7 x', 0],
  ];
  for (const [text, at] of cases) {
    assertClose(gradientAt(text, at), 0, 0, text);
    assertGradientMatches(bodyOf(text), text, { a: 3 });
  }
});

test('a modulus of something never negative keeps its gradient', () => {
  for (const text of ['|x^2/4|', '|x^2/(x^2 + 1)|', '|x^4/(\u03c0 - 1)|']) assertClose(gradientAt(text, 0), 0, 0, text);
  for (const text of ['|x^2/(x - 1)|', '|x^2/(-4)|']) assertGradientMatches(bodyOf(text), text);
});

test('second derivatives a student would meet are well inside the size limit', () => {
  for (const text of ['(x^2 + 1)/(x - 1)', 'x^2 e^x sin x', '\u221a((x + 1)/(x - 1))', 'ln(sec x + tan x)', 'x^x', 'sin^-1(x/\u221a(1 + x^2))', 'e^(-x^2/2)/\u221a(2\u03c0)']) {
    const second = differentiate(differentiate(bodyOf(text), 'x'), 'x');
    assert.ok(!isGivenUp(second), text);
    assert.ok(countParts(second) < 500, `${text}: ${countParts(second)} parts`);
  }
});

test('a decimal exponent that comes to a whole number keeps the gradient for negative x', () => {
  const lost: string[] = [];
  for (let top = 1; top <= 50; top += 1) {
    for (let bottom = 1; bottom <= 50; bottom += 1) {
      const text = `x^(${top / 10}/${bottom / 10})`;
      const expr = bodyOf(text);
      if (Number.isNaN(compile(expr, 'x', {})(-2))) continue;
      if (Number.isNaN(compile(differentiate(expr, 'x'), 'x', {})(-2))) lost.push(text);
    }
  }
  assert.deepEqual(lost, []);
  assertClose(gradientAt('x^(0.8/0.2)', -2), -32, 1e-12, '4x^3');
  assertClose(gradientAt('x^(1.5/0.1)', -2), 15 * 2 ** 14, 1e-12, '15x^14');
});

test('tidying an exponent gives exactly the same number', () => {
  const typed = compile(bodyOf('x^(1.5/0.1 - 1)'), 'x', {});
  assertClose(compile(simplify(bodyOf('x^(1.5/0.1 - 1)')), 'x', {})(-2), typed(-2), 0, 'x^(1.5/0.1 - 1)');
});

test('a slider at 0 that flattens part of a curve leaves a gradient of 0 there', () => {
  const flat: readonly (readonly [string, number])[] = [
    ['|a x|', 0], ['|a sin x|', 0], ['\u221b(a x)', 0], ['\u221a(a x)', 0], ['(a x)^(1/3)', 0], ['|a(x - 1)| + 2', 0], ['|a x| + x', 1],
    ['x^(a/3)', 0], ['x^(a^2)', 0],
  ];
  for (const [text, slope] of flat) {
    const gradient = compile(differentiate(substituteParameters(bodyOf(text), { a: 0 }), 'x'), 'x', {});
    for (const x of text.startsWith('x^') ? [0, 1, 3] : [-2, 0, 1, 3]) assertClose(gradient(x), slope, 0, `${text} at ${x}`);
  }
});

test('a number underneath is taken out before the quotient rule, and stays a fraction as written', () => {
  for (const text of ['1/(2x)', '1/(3x^2)', 'x/(3(x + 1))', '(x + 1)/(-2x)', 'sin x/(0.5x)', '7/(3 ln x)']) assertGradientMatches(bodyOf(text), text);
  const third = differentiate(bodyOf('1/(3x)'), 'x');
  assert.deepEqual(third, simplify(bodyOf('-1/(3x^2)')));
});

test('0 times something with a value everywhere is 0, and otherwise is kept', () => {
  for (const text of ['cosh x - cosh x', '0 tanh x', '0 \u221bx', '0 |x|', '0 atan x', 'sinh x cosh x - cosh x sinh x']) assert.equal(countParts(simplify(bodyOf(text))), 1, text);
  for (const text of ['0 coth x', '0 \u221ax', '0 cosech x', 'tanh^-1 x - tanh^-1 x']) assert.ok(countParts(simplify(bodyOf(text))) > 1, text);
});
