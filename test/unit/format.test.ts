import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile } from '../../src/core/evaluate.ts';
import { recogniseExact, toMathNode, toPlainText, toSpokenText, type MathNode } from '../../src/core/format.ts';
import { constantValue } from '../../src/core/parse.ts';
import { mayBarsOpenAfterValue } from '../../src/core/parse-constant.ts';
import { emptyNotes, readExpression } from '../../src/core/parse-expression.ts';
import { tokenise } from '../../src/core/parse-tokens.ts';
import type { BinaryOperator, Expr, FunctionName, ParameterName, ParameterValues } from '../../src/core/types.ts';
import { assertClose, bodyOf } from '../support/helpers.ts';

/** Reads text as an expression in any letters, however long. */
function read(text: string): Expr {
  const tokens = tokenise(text);
  return readExpression({ tokens, endPosition: text.length, mayBarsOpenAfterValue: mayBarsOpenAfterValue(tokens), notes: emptyNotes() });
}

const number = (value: number): Expr => ({ kind: 'number', value });
const x: Expr = { kind: 'variable', name: 'x' };
const e: Expr = { kind: 'constant', name: 'e' };
const slider = (name: ParameterName): Expr => ({ kind: 'parameter', name });
const binary = (operator: BinaryOperator, left: Expr, right: Expr): Expr => ({ kind: 'binary', operator, left, right });
const times = (...factors: readonly Expr[]): Expr => factors.reduce((product, factor) => binary('multiply', product, factor));
const call = (name: FunctionName, argument: Expr): Expr => ({ kind: 'call', name, argument });

const WRITTEN: readonly (readonly [Expr, string])[] = [
  [times(slider('a'), call('sin', x)), 'a sin(x)'],
  [times(e, x, slider('p')), 'ex p'],
  [times({ kind: 'variable', name: 't' }, slider('a'), slider('n')), 'ta n'],
  [number(1e-7), '0.0000001'],
  [number(1.5e21), '1500000000000000000000'],
  [number(-3), '-3'],
  [number(NaN), '0/0'],
  [binary('add', x, number(-2)), 'x - 2'],
  [binary('subtract', x, number(-2)), 'x - (-2)'],
  [times(number(2), number(-3)), '2 \u00d7 (-3)'],
  [times(number(2), binary('divide', number(1), number(2))), '2 \u00d7 (1/2)'],
  [binary('power', call('sin', x), { kind: 'negate', operand: number(1) }), '(sin(x))^-1'],
  [binary('power', call('sin', x), number(3)), 'sin^3(x)'],
  [binary('power', call('ln', x), number(2)), '(ln(x))^2'],
  [{ kind: 'root', degree: 5, argument: x }, 'x^(1/5)'],
  [times({ kind: 'root', degree: 2, argument: number(2) }, x), '(\u221a2)x'],
  [times(binary('power', e, number(2)), x), '(e^2)x'],
  [times(binary('power', x, number(2)), call('sin', x)), 'x^2 sin(x)'],
  [times(call('sin', x), x), 'sin(x) x'],
  [{ kind: 'reference', name: 'f', derivativeOrder: 2, argument: binary('add', x, number(1)) }, "f''(x + 1)"],
  [{ kind: 'restrict', operand: x, argument: x, domain: { from: 0, to: 1, includesFrom: true, includesTo: true } }, 'x'],
];

test('writing: shapes a parsed line cannot show, or could be misread', () => {
  for (const [expr, written] of WRITTEN) assert.equal(toPlainText(expr), written);
});

const TYPED_AND_WRITTEN: readonly (readonly [string, string])[] = [
  ['||x| - 2|', '||x| - 2|'],
  ['|x||x + 1|', '|x||x + 1|'],
  ['|x(x + 1)| + |x * |x||', '|x(x + 1)| + |x \u00d7 |x||'],
  ['e^-x', 'e^-x'],
  ['ln(|x|) + sqrt(|x|)', 'ln|x| + \u221a|x|'],
  ['2^x^2', '2^(x^2)'],
  ['x + (x - 1)', 'x + x - 1'],
  ['-(x + 1)', '-(x + 1)'],
  ['(sin x)^x', '(sin(x))^x'],
  ['cot^-1 x', 'cot^-1(x)'],
  ['-(x - 3)/2', '-(x - 3)/2'],
  ['(-1/2)/x', '-(1/2)/x'],
  ['x (-2/3)', 'x \u00d7 (-2/3)'],
  ['(-1/2)^x', '(-1/2)^x'],
  ['pi pi^2', '\u03c0 \u00d7 \u03c0^2'],
];

test('writing: what is typed, set out', () => {
  for (const [typed, written] of TYPED_AND_WRITTEN) assert.equal(toPlainText(bodyOf(typed)), written);
});

test('speech says where each bracket, root and modulus ends', () => {
  const spoken = (text: string): string => toSpokenText(bodyOf(text));
  assert.equal(spoken('(x + 1)/(x - 2)'), 'open bracket x plus 1 close bracket over open bracket x minus 2 close bracket');
  assert.equal(spoken('sin x + 1'), 'sine of x plus 1');
  assert.equal(spoken('sin(x + 1)'), 'sine of open bracket x plus 1 close bracket');
  assert.equal(spoken('sin^2 x'), 'sine squared of x');
  assert.equal(spoken('sin(x^2)'), 'sine of open bracket x squared close bracket');
  assert.equal(spoken('|x|^2'), 'modulus of x end modulus squared');
  assert.equal(spoken('|x^2|'), 'modulus of x squared end modulus');
  assert.equal(spoken('e^(2x) + 1'), 'e to the power 2 x plus 1');
  assert.equal(spoken('arsinh x'), 'inverse hyperbolic sine of x');
  assert.equal(spoken('log_2 x'), 'log base 2 of x');
  assert.equal(spoken('ln 2x'), 'natural log of 2 x');
  assert.equal(spoken('-1/2x'), 'minus one half times x');
  assert.equal(spoken('(1/2)^x'), 'open bracket one half close bracket to the power x');
  assert.equal(spoken('x^(-3/2)'), 'x to the power minus three halves');
  assert.equal(spoken('x^(11/2)'), 'x to the power open bracket 11 over 2 close bracket');
});

// ---------- Random expressions, written, read back and compared by value ----------

let seed = 20261229;
const random = (): number => {
  seed = (seed * 48271) % 2147483647;
  return seed / 2147483647;
};
function pick<Item>(items: readonly Item[]): Item {
  const item = items[Math.floor(random() * items.length)];
  assert.ok(item !== undefined);
  return item;
}

const FUNCTIONS: readonly FunctionName[] = [
  'sin', 'cos', 'tan', 'sec', 'cosec', 'cot', 'asin', 'acos', 'atan', 'asec', 'acosec', 'acot',
  'sinh', 'cosh', 'tanh', 'sech', 'cosech', 'coth', 'asinh', 'acosh', 'atanh', 'asech', 'acosech', 'acoth', 'ln', 'abs',
];
// Whole numbers and halves only: with them, regrouping a sum or product does not move a value across a gap.
const LEAVES: readonly Expr[] = [x, x, x, number(1), number(2), number(3), number(0.5), e, { kind: 'constant', name: 'pi' }, slider('a'), slider('n'), slider('p')];
const OPERATORS: readonly BinaryOperator[] = ['add', 'subtract', 'multiply', 'divide', 'power'];

function randomExpression(depth: number): Expr {
  if (depth === 0 || random() < 0.2) return pick(LEAVES);
  const inner = (): Expr => randomExpression(depth - 1);
  switch (pick(['binary', 'binary', 'binary', 'negate', 'call', 'log', 'root'] as const)) {
    case 'binary': return binary(pick(OPERATORS), inner(), inner());
    case 'negate': return { kind: 'negate', operand: inner() };
    case 'call': return call(pick(FUNCTIONS), inner());
    case 'log': return { kind: 'log', base: pick([number(10), number(2), inner()]), argument: inner() };
    case 'root': return { kind: 'root', degree: pick([2, 3, 4, 5]), argument: inner() };
  }
}

test('writing: 3,000 random expressions read back as the same function, gaps included', () => {
  const sliders: ParameterValues = { a: 2, n: -3, p: 0.5 };
  const spokenFor = new Map<string, string>();
  for (let count = 0; count < 3_000; count += 1) {
    const expr = randomExpression(4);
    const text = toPlainText(expr);
    const original = compile(expr, 'x', sliders);
    const typedBack = compile(read(text), 'x', sliders);
    for (const input of [-3, -1.5, -1, -0.5, 0, 0.5, 1, 2, 3, 7]) assertClose(typedBack(input), original(input), 1e-7, `${text} at ${input}`);
    const spoken = toSpokenText(expr);
    const earlier = spokenFor.get(spoken) ?? text;
    assert.equal(earlier.replaceAll(' ', ''), text.replaceAll(' ', ''), `"${spoken}" is heard for both`);
    spokenFor.set(spoken, earlier);
  }
});

test('MathML has only the allowed elements, each with the children it needs', () => {
  const childCounts: Readonly<Record<string, number>> = { mfrac: 2, msup: 2, msub: 2, mroot: 2, msqrt: 1 };
  const check = (node: MathNode): void => {
    assert.ok(['mrow', 'mi', 'mn', 'mo', 'mfrac', 'msup', 'msub', 'msqrt', 'mroot'].includes(node.tag), node.tag);
    const isLeaf = node.tag === 'mi' || node.tag === 'mn' || node.tag === 'mo';
    assert.equal(node.text !== undefined, isLeaf, node.tag);
    assert.equal(node.children === undefined, isLeaf, node.tag);
    const expected = childCounts[node.tag];
    if (expected !== undefined) assert.equal(node.children?.length, expected, node.tag);
    node.children?.forEach(check);
  };
  for (let count = 0; count < 500; count += 1) check(toMathNode(randomExpression(4)));
});

test('MathML shows grouping by position, without the brackets a line needs', () => {
  const brackets = (node: MathNode): number => (node.text === '(' ? 1 : 0) + (node.children ?? []).reduce((total, child) => total + brackets(child), 0);
  assert.equal(brackets(toMathNode(bodyOf('(x + 1)/(x - 2)'))), 0);
  assert.equal(brackets(toMathNode(bodyOf('e^(2x)'))), 0);
  assert.equal(brackets(toMathNode(bodyOf('(x + 1)(x - 2)'))), 2);
  assert.equal(brackets(toMathNode(bodyOf('(x/2)^3'))), 1);
});

// ---------- Exact values ----------

test('every listed form is recognised, and its text and tree both give the value', () => {
  const bases: readonly number[] = [1, Math.sqrt(2), Math.sqrt(19), Math.PI, Math.E, Math.log(2), Math.log(20)];
  for (const base of bases) {
    for (let top = -24; top <= 24; top += 1) {
      for (let bottom = 1; bottom <= 12; bottom += 1) {
        const value = (top * base) / bottom;
        const exact = recogniseExact(value);
        assert.ok(exact !== null, String(value));
        assertClose(exact.value, value, 1e-10, exact.text);
        assertClose(constantValue(exact.text) ?? NaN, value, 1e-10, exact.text);
        assertClose(constantValue(toPlainText(exact.expr)) ?? NaN, value, 1e-10, exact.text);
      }
    }
  }
});

test('forms with e underneath or a root of e, and logs of fractions, give their value by text and tree', () => {
  const values: number[] = [];
  for (let top = 1; top <= 32; top += 1) {
    for (let bottom = 1; bottom <= 12; bottom += 1) {
      for (const unit of [Math.E ** -3, Math.E ** -1, Math.E ** 2, Math.E ** 5, Math.sqrt(Math.E), 1 / Math.sqrt(Math.E)]) values.push((top * unit) / bottom);
    }
  }
  for (let top = 1; top <= 12; top += 1) for (let bottom = 1; bottom <= 12; bottom += 1) values.push(Math.log(top / bottom));
  for (const value of values) {
    const exact = recogniseExact(value);
    assert.ok(exact !== null, String(value));
    assertClose(exact.value, value, 1e-12, exact.text);
    assertClose(constantValue(exact.text) ?? NaN, value, 1e-12, exact.text);
    assertClose(constantValue(toPlainText(exact.expr)) ?? NaN, value, 1e-12, exact.text);
  }
});

test('exact forms are written as the spec writes them', () => {
  const written = (value: number): string | undefined => recogniseExact(value)?.text;
  assert.equal(written(1 / Math.E ** 2), '1/e^2');
  assert.equal(written(-1 / Math.E), '-1/e');
  assert.equal(written((3 * Math.log(2)) / 4), '(3 ln 2)/4');
  assert.equal(written(Math.log(4)), '2 ln 2');
  assert.equal(written(1000 / 3), '1000/3');
  assert.equal(written(-0), '0');
});

test('numbers that are not of a listed form are not exact', () => {
  for (const value of [NaN, Infinity, -Infinity, 1000001, 1001 / 3, 1 / 101, 101 * Math.PI, Math.sqrt(22), Math.E ** 6, 0.333333333, 1.7320508, 1e-9]) {
    assert.equal(recogniseExact(value), null, String(value));
  }
  for (let count = 0; count < 5_000; count += 1) {
    const value = Math.round(random() * 1e6) / 1e6 + 0.0000003;
    assert.equal(recogniseExact(value), null, String(value));
  }
});
