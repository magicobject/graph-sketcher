// The maths keypad: what each key does to the text in the box, and that the keys can type all of spec 1.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXAMPLES, FIRST_GRAPH } from '../../src/app/levels.ts';
import { parseStatement } from '../../src/core/parse.ts';
import { LEVELS } from '../../src/core/link.ts';
import { keypadRows, labelOf, pressKey, type KeyEdit, type KeypadView, type TextState } from '../../src/ui/keypad.ts';

/** "sin(|)" is the text "sin()" with the cursor between the brackets; "[x]" is a selection. */
function stateOf(marked: string): TextState {
  if (marked.includes('|^')) throw new Error('mark the cursor with _');
  if (marked.includes('[')) return { text: marked.replace('[', '').replace(']', ''), start: marked.indexOf('['), end: marked.indexOf(']') - 1 };
  const at = marked.indexOf('_^');
  return at < 0 ? { text: marked, start: marked.length, end: marked.length } : { text: marked.replace('_^', ''), start: at, end: at };
}
const markedOf = ({ text, start, end }: TextState): string =>
  (start === end ? `${text.slice(0, start)}_^${text.slice(start)}` : `${text.slice(0, start)}[${text.slice(start, end)}]${text.slice(end)}`);

const VIEWS: readonly KeypadView[] = LEVELS.flatMap((level) => [
  { page: 'numbers', level, isHyperbolic: false }, { page: 'functions', level, isHyperbolic: false },
  { page: 'functions', level, isHyperbolic: true }, { page: 'letters', level, isHyperbolic: false },
] as const);
const ALL_KEYS = VIEWS.flatMap((view) => keypadRows(view).flat());
function editOf(name: string): KeyEdit {
  const key = ALL_KEYS.find((found) => found.name === name);
  if (key === undefined || key.does.kind === 'command') throw new Error(`no key that edits is called ${name}`);
  return key.does;
}
const press = (marked: string, ...names: readonly string[]): string => markedOf(names.reduce((state, name) => pressKey(state, editOf(name)), stateOf(marked)));

const CASES: readonly (readonly [string, readonly string[], string])[] = [
  ['', ['sine'], 'sin(_^)'],
  ['[x]', ['sine'], 'sin(x)_^'],
  ['y=[x]+1', ['square root'], 'y=\u221a(x)_^+1'],
  ['', ['modulus of x'], '|_^|'],
  ['[x-1]', ['modulus of x'], '|x-1|_^'],
  ['', ['inverse sine'], 'sin^-1(_^)'],
  // "asin" would be the inverse.
  ['a', ['sine'], 'a sin(_^)'],
  ['', ['log to a base you choose'], 'log_(_^)()'],
  ['[x]', ['log to a base you choose'], 'log_(_^)(x)'],
  // A selection with an equals sign in it cannot go inside a function: it is replaced.
  ['[y=x^2]', ['sine'], 'sin(_^)'],
  ['', ['x squared'], 'x^2_^'],
  ['y=', ['x squared'], 'y=x^2_^'],
  ['y=(', ['x squared'], 'y=(x^2_^'],
  ['y=x', ['x squared'], 'y=x^2_^'],
  ['(x+1)_^', ['x squared'], '(x+1)^2_^'],
  ['|x|_^', ['x squared'], '|x|^2_^'],
  ['|_^', ['x squared'], '|x^2_^'],
  ['x^2 for _^', ['x squared'], 'x^2 for x^2_^'],
  ['[x+1]', ['x squared'], '(x+1)^2_^'],
  ['[x]', ['x squared'], 'x^2_^'],
  ['', ['to the power of'], 'x^_^'],
  ['y=2', ['to the power of'], 'y=2^_^'],
  ['[x+1]', ['to the power of'], '(x+1)^_^'],
  ['', ['1 over x'], '1/x_^'],
  ['y=2', ['1 over x'], 'y=2\u00d71/x_^'],
  ['[x+1]', ['1 over x'], '1/(x+1)_^'],
  ['sin(_^)', ['delete'], '_^'],
  ['y=sin^-1(_^)+1', ['delete'], 'y=_^+1'],
  ['y=log_(_^)()', ['delete'], 'y=_^'],
  ['y=|_^|', ['delete'], 'y=_^'],
  ['y=\u221a(_^)', ['delete'], 'y=_^'],
  // Only the brackets of a function go together, and only when empty.
  ['x(_^)', ['delete'], 'x_^)'],
  ['sin(x_^)', ['delete'], 'sin(_^)'],
  ['|x|_^|', ['delete'], '|x_^|'],
  ['x+[12]+3', ['delete'], 'x+_^+3'],
  ['_^x', ['delete'], '_^x'],
  ['ab_^', ['left'], 'a_^b'],
  ['a_^b', ['right'], 'ab_^'],
  ['a[bc]d', ['left'], 'a_^bcd'],
  ['a[bc]d', ['right'], 'abc_^d'],
  ['_^ab', ['left'], '_^ab'],
  ['ab_^', ['right'], 'ab_^'],
  ['x_^y', ['1'], 'x1_^y'],
  ['x[yz]', ['plus'], 'x+_^'],
  // The f( key then the prime key gives a derivative.
  ['', ['f of', 'prime'], "f'(_^)"],
  ['', ['g of', 'prime', 'prime'], "g''(_^)"],
  ['x', ['prime'], "x'_^"],
  ["y=f'(_^)", ['delete'], 'y=_^'],
  // Closing a bracket that a function key put in steps over it.
  ['', ['sine', '2', 'x', 'close bracket', 'plus', '1'], 'sin(2x)+1_^'],
  ['sin(sin(x_^))', ['close bracket', 'close bracket'], 'sin(sin(x))_^'],
  ['sin((x_^)', ['close bracket'], 'sin((x)_^)'],
  ['sin(x_^)+cos(y)', ['close bracket'], 'sin(x)_^+cos(y)'],
  ['sin(x_^)+(', ['close bracket'], 'sin(x)_^+('],
  // Brackets typed by hand.
  ['', ['open bracket', 'x', 'close bracket'], '(x)_^'],
  ['(x_^)', ['close bracket'], '(x)_^'],
  ['x_^', ['close bracket'], 'x)_^'],
  ['', ['modulus of x', 'x', 'modulus of x', 'plus', '1'], '|x|+1_^'],
  ['|_^|', ['modulus of x'], '||_^||'],
  ['||x|_^|', ['modulus of x'], '||x||_^'],
  ['|2\u00d7_^|', ['modulus of x'], '|2\u00d7|_^||'],
  // Times.
  ['3', ['times', '2', 'to the power of', 'x'], '3\u00d72^x_^'],
  // One over x never changes what was there.
  ['2[x]', ['1 over x'], '2\u00d71/x_^'],
  ['x^2-4[x]+3', ['1 over x'], 'x^2-4\u00d71/x_^+3'],
  ['x/_^', ['1 over x'], 'x/(1/x)_^'],
  ['x^_^', ['1 over x'], 'x^(1/x)_^'],
  ['[x]^2', ['1 over x'], '(1/x)_^^2'],
  // A power of what a power already follows is bracketed.
  ['[2]^x', ['x squared'], '(2^2)_^^x'],
  ['2[x]^3', ['x squared'], '2(x^2)_^^3'],
  ['2_^^x', ['x squared'], '(2^2)_^^x'],
  ['x_^^3', ['to the power of'], '(x^_^)^3'],
  ['x_^5', ['x squared'], '(x^2)_^5'],
  ['[x)]', ['sine'], '[x)]'],
  // The mark of a derivative goes back before the bracket.
  ['f(x)_^', ['prime'], "f'(x)_^"],
  ["y=g'(f(x))_^", ['prime'], "y=g''(f(x))_^"],
  // A function is deleted whole, however it was spelled.
  ['y=arcsin(_^)', ['delete'], 'y=_^'],
  ['y=csc(_^)', ['delete'], 'y=_^'],
  ['y=log_3(_^)', ['delete'], 'y=_^'],
  ['y=arsinh(_^)', ['delete'], 'y=_^'],
  ['y=exp(_^)', ['delete'], 'y=_^'],
  ['y=e^(_^)', ['delete'], 'y=_^'],
  ['y=log_(3)(_^)', ['delete'], 'y=_^'],
  ['x^2 for _^', ['delete'], 'x^2_^'],
  ['x^2for_^', ['delete'], 'x^2_^'],
  // A power after a power: what already has one is bracketed, or it would be the power that was raised.
  ['', ['e to the power of', 'x', 'close bracket', 'x squared'], '(e^(x))^2_^'],
  ['', ['x', 'to the power of', '3', 'x squared'], '(x^3)^2_^'],
  ['x^-1_^', ['x squared'], '(x^-1)^2_^'],
  ['x^2_^', ['x squared'], '(x^2)^2_^'],
  ['x\u00b2_^', ['x squared'], '(x\u00b2)^2_^'],
  ['2^x^3_^', ['to the power of'], '(2^x^3)^_^'],
  ['sin(x)^2_^', ['x squared'], '(sin(x)^2)^2_^'],
  ['x^(2)_^+1', ['x squared'], '(x^(2))^2_^+1'],
  ['y=3x^2 _^for x>1', ['x squared'], 'y=3(x^2)^2_^ for x>1'],
  // A bracket typed by hand round a modulus: the key's brackets inside it are still stepped over.
  ['', ['1', 'divide', 'open bracket', 'modulus of x', 'sine', 'x', 'close bracket', 'modulus of x', 'plus', '1', 'close bracket'], '1/(|sin(x)|+1)_^'],
  ['(|sin(x_^)|', ['close bracket'], '(|sin(x)_^|'],
  // A power straight after a trig name goes on the name.
  ['', ['sine', 'x squared', 'x'], 'sin^2(x_^)'],
  ['', ['hyperbolic cosine', 'x squared'], 'cosh^2(_^)'],
  ['', ['tangent', 'to the power of'], 'tan^_^()'],
  ['', ['sine', 'to the power of', '3', 'x'], 'sin^3(x_^)'],
  ['', ['sine', 'to the power of', '3', 'right', 'x'], 'sin^3(x_^)'],
  ['', ['sine', 'to the power of', 'delete'], 'sin(_^)'],
  ['sin_^(x)', ['x squared'], 'sin^2_^(x)'],
  ['sin_^ x', ['x squared'], 'sin^2_^ x'],
  ['y=a sin_^', ['x squared'], 'y=a sin^2_^'],
  ['', ['inverse sine', 'x squared'], 'sin^-1(x^2_^)'],
  ['sin^2(_^)', ['x squared'], 'sin^2(x^2_^)'],
  ['', ['natural log', 'x squared'], 'ln(x^2_^)'],
  // A closing bar that was deleted can be put back.
  ['|x_^', ['modulus of x'], '|x|_^'],
  ['', ['modulus of x', 'x', 'right', 'delete', 'modulus of x'], '|x|_^'],
  // A power straight after a power on a name goes into the brackets still waiting, never into the name.
  ['', ['sine', 'to the power of', '2', 'x squared'], 'sin^2(x^2_^)'],
  ['', ['sine', 'x squared', 'left', 'x squared'], 'sin^2(x^2_^)'],
  ['', ['inverse sine', 'left', 'x squared'], 'sin^-1(x^2_^)'],
  // With nowhere to put it, a key that would break up a name does nothing.
  ['sin_^(x)', ['x squared', 'x squared'], 'sin^2_^(x)'],
  ['sin_^(x)', ['x squared', '1 over x'], 'sin^2_^(x)'],
  ['sin_^(x)', ['x squared', 'modulus of x', 'delete'], 'sin^_^(x)'],
  ['sin^(2)_^(x)', ['x squared'], 'sin^(2)_^(x)'],
  ['sin^2_^', ['x squared'], 'sin^2_^'],
  ['log_2_^(x)', ['x squared'], 'log_2_^(x)'],
  ['log_(3)_^(x)', ['1 over x'], 'log_(3)_^(x)'],
  ['tan_^h(x)', ['x squared'], 'tan_^h(x)'],
  ['cos_^ec(x)', ['x squared'], 'cos_^ec(x)'],
  ['f_^(x)', ['sine'], 'f_^(x)'],
  // A signed number, one letter or a closed bracket finishes the exponent: what follows goes into the brackets.
  ['', ['sine', 'to the power of', 'minus', '1', 'x'], 'sin^-1(x_^)'],
  ['', ['sine', 'to the power of', 'a', 'x'], 'sin^a(x_^)'],
  ['', ['sine', 'to the power of', 'open bracket', '1', 'divide', '2', 'close bracket', 'x'], 'sin^(1/2)(x_^)'],
  ['', ['sine', 'to the power of', '1', '2', 'x'], 'sin^12(x_^)'],
  ['', ['sine', 'x squared', 'right', 'left', 'left', '1 over x'], 'sin^2(1/x_^)'],
  ['', ['sine', 'to the power of', '2', '1 over x'], 'sin^2(1/x_^)'],
  ['', ['sine', 'to the power of', '2', 'to the power of'], 'sin^2(x^_^)'],
  // A power typed without brackets stays inside what the function is of.
  ['sin x^2_^', ['x squared'], 'sin ((x^2)^2)_^'],
  ['ln x^3_^', ['x squared'], 'ln ((x^3)^2)_^'],
  ['\u221ax^2_^', ['x squared'], '\u221a((x^2)^2)_^'],
  ['sin x^2_^', ['to the power of'], 'sin ((x^2)^_^)'],
  ['sin 2^2_^', ['x squared'], 'sin ((2^2)^2)_^'],
  // A deleted closing bar is put back where another modulus follows.
  ['|x_^+|y|', ['modulus of x'], '|x|_^+|y|'],
  // Delete takes the power off a name before it takes the name.
  ['', ['sine', 'x squared', 'delete'], 'sin(_^)'],
  ['', ['sine', 'x squared', 'delete', 'delete'], '_^'],
  ['y=sin^n(_^)', ['delete'], 'y=sin(_^)'],
  // An inverse is left alone: a power goes inside it.
  ['arcsin(_^)', ['x squared'], 'arcsin(x^2_^)'],
  ['arsinh(_^)', ['x squared'], 'arsinh(x^2_^)'],
  // A letter beside a name is times it, never part of it.
  ['_^sin(x)', ['a'], 'a_^ sin(x)'],
  ['sin_^', ['h'], 'sin h_^'],
  ['sin_^(x)', ['h'], 'sin_^(x)'],
  ['cos_^', ['e', 'c'], 'cose c_^'],
  ['e_^', ['x', 'p'], 'exp_^'],
  // The keys spell exp( and the other names that only have their letters.
  ['', ['e', 'x', 'p', 'open bracket', 'x', 'close bracket'], 'exp(x)_^'],
  ['', ['2', 'e', 'x', 'p', 'open bracket', 'minus', 'x', 'close bracket'], '2exp(-x)_^'],
  // Letters already after the cursor are not spelled into a name.
  ['_^p', ['e', 'x'], 'ex_^ p'],
  ['_^exp(x)', ['a'], 'a_^ exp(x)'],
  // In front of what a bare function is of, a letter goes into it.
  ['sin _^x', ['a'], 'sin a_^x'],
  ['sin _^x', ['h'], 'sin h_^x'],
  ['sin_^ x', ['a'], 'sin a_^x'],
  ['sin_^ x', ['h'], 'sin h_^x'],
  ['sin_^x', ['a'], 'sin a_^x'],
  ['tan_^x', ['h'], 'tan h_^x'],
  ['ln _^x', ['a'], 'ln a_^x'],
  ['sin^2 _^x', ['a'], 'sin^2 a_^x'],
  // Nothing comes between a name and its bracket, and where the letter would not go in, nothing is typed.
  ['sin _^(x)', ['a'], 'sin _^(x)'],
  ['sin_^ (x)', ['a'], 'sin_^ (x)'],
  ['\u221a _^x', ['a'], '\u221a _^x'],
  ['sin _^-x', ['a'], 'sin _^-x'],
  ['sin _^|x|', ['a'], 'sin _^|x|'],
  ['ln _^sin x', ['a'], 'ln _^sin x'],
  ['sin^2_^(x)', ['a'], 'sin^2_^(x)'],
  ['sin [x]', ['t'], 'sin t_^'],
  // A bare root takes one thing only.
  ['\u221ax^2_^x', ['x squared'], '\u221a((x^2)^2)_^x'],
  ['\u221bx^2_^x', ['x squared'], '\u221b((x^2)^2)_^x'],
  ['sqrt x^2_^x', ['x squared'], 'sqrt ((x^2)^2)_^x'],
  ['cbrt x^2_^x', ['x squared'], 'cbrt ((x^2)^2)_^x'],
  ['\u221ax_^^3', ['x squared'], '\u221a((x^2)_^^3)'],
  // A bracketed power or a root is part of what a bare sine is of.
  ['sin ax^(1/2)_^', ['x squared'], 'sin (a(x^(1/2))^2)_^'],
  ['sin ax^2_^\u221ax', ['x squared'], 'sin (a(x^2)^2_^\u221ax)'],
  ['sin ax^2_^\u221a((x))', ['x squared'], 'sin ax^2_^\u221a((x))'],
  // A figure after an inverse's 1 would make a power of it.
  ['sin^-1_^ x', ['3'], 'sin^-1_^ x'],
  ['_^ln(x)', ['e'], 'e_^ln(x)'],
  ['_^sec(x)', ['a'], 'a_^ sec(x)'],
  ['ar_^sinh(x)', ['c'], 'ar_^sinh(x)'],
  ['ar_^ sin(x)', ['c'], 'arc_^ sin(x)'],
  ['ar_^sin(x)', ['c'], 'arc_^ sin(x)'],
  ['si_^n(x)', ['a'], 'si_^n(x)'],
  ['f_^(x)', ['a'], 'f_^(x)'],
  ['sin_^^2(x)', ['h'], 'sin_^^2(x)'],
  ['log_^_2(x)', ['a'], 'log_^_2(x)'],
  ['sin^-1_^(x)', ['2'], 'sin^-1_^(x)'],
  ['s[in](x)', ['a'], 's[in](x)'],
  ['[y]sin(x)', ['a'], 'a_^ sin(x)'],
  // Delete brings no letter up against a name.
  ['a\u00d7_^sin(x)', ['delete'], 'a_^ sin(x)'],
  ['a _^sin(x)', ['delete'], 'a_^ sin(x)'],
  ['sin\u00d7_^h', ['delete'], 'sin_^ h'],
  ['ar_^sinh(x)', ['delete'], 'a_^sinh(x)'],
  // A second power inside a bare function stays inside it.
  ['sin ax^2_^', ['x squared'], 'sin (a(x^2)^2)_^'],
  ['sin ax^2_^', ['x cubed'], 'sin (a(x^2)^3)_^'],
  ['sin x^2_^x', ['x squared'], 'sin ((x^2)^2_^x)'],
  ['sin ax^2_^ + 1', ['to the power of'], 'sin (a(x^2)^_^) + 1'],
  ['sin 2^2_^(x+1)', ['x squared'], 'sin 2^2_^(x+1)'],
  // A power after x to the n, with nothing typed for n, is the power on the name.
  ['', ['sine', 'to the power of', 'x squared'], 'sin^2(_^)'],
  ['', ['cosine', 'to the power of', 'x squared', 'x'], 'cos^2(x_^)'],
];
for (const [before, names, after] of CASES) {
  test(`keypad: ${names.join(', ')} on "${before}" gives "${after}"`, () => assert.equal(press(before, ...names), after));
}

test('every page has delete, left, right and Done, at most five rows, and keys named aloud', () => {
  for (const view of VIEWS) {
    const rows = keypadRows(view);
    assert.ok(rows.length <= 5, `${view.page} has ${rows.length} rows`);
    const names = rows.flat().map((key) => key.name);
    for (const wanted of ['delete', 'left', 'right', 'Done']) assert.ok(names.includes(wanted), `${view.page} has no ${wanted}`);
    assert.equal(new Set(names).size, names.length, `two keys with one name on ${view.page}`);
    const columns = rows.map((row) => row.reduce((total, key) => total + (key.span ?? 1), 0));
    assert.equal(new Set(columns).size, 1, `ragged rows on ${view.page}: ${columns.join(' ')}`);
    assert.ok((columns[0] ?? 8) <= 7, 'seven keys of 40 pixels are the most that fit at 320');
  }
});

test('the row of the 123 page follows the level', () => {
  const firstRow = (level: 'gcse' | 'a-level' | 'further'): readonly string[] => (keypadRows({ page: 'numbers', level, isHyperbolic: false })[0] ?? []).map((key) => key.name);
  assert.deepEqual(firstRow('gcse'), ['sine', 'cosine', 'tangent', 'x cubed', '1 over x', 'times', 'delete']);
  assert.deepEqual(firstRow('a-level'), ['sine', 'cosine', 'tangent', 'e', 'natural log', 'times', 'delete']);
  assert.deepEqual(firstRow('further'), ['sine', 'cosine', 'tangent', 'r', 'theta', 'times', 'delete']);
});

test('what every key puts in is read by the parser in a sensible line', () => {
  for (const key of ALL_KEYS) {
    if (key.does.kind === 'command' || ['delete', 'left', 'right'].includes(key.does.kind)) continue;
    const does = key.does;
    // The key in front of x, after x, and on its own: at least one is a line the parser reads.
    const tries = [
      pressKey(stateOf(''), does).text, pressKey(pressKey(stateOf(''), does), editOf('x')).text,
      pressKey(stateOf('x'), does).text, pressKey(pressKey(stateOf('x'), does), editOf('1')).text,
      `${pressKey(stateOf('y'), does).text}x`, `x^2 ${pressKey(stateOf(''), does).text} x>1`, `${pressKey(stateOf(''), does).text}=x`,
      `(1${pressKey(stateOf(''), does).text}2)`, `(${pressKey(stateOf(''), does).text},1)`, `${pressKey(stateOf(''), does).text}=1`, `${pressKey(stateOf('f'), does).text}(x)`, pressKey(stateOf('(x'), does).text,
      // The base first, then on to what the log is of.
      pressKey(pressKey(pressKey(pressKey(stateOf(''), does), editOf('2')), editOf('right')), editOf('right')).text.replace(/\(\)$/, '(x)'),
    ];
    assert.ok(tries.some((line) => parseStatement(line).ok), `${key.name}: ${tries.join(' | ')}`);
  }
});

/** Spec 1's accepted lines: the tables of 1.1 to 1.5, and the examples in the app. */
const SPEC_EXAMPLES: readonly string[] = [
  ...Object.values(FIRST_GRAPH), ...Object.values(EXAMPLES).flat(),
  'x^2 - 4', 'f(x) = x^2 - 4', 'g(x) = x', 'y = f(x + 2)', "y = f'(x)", "y = f''(x)", 'x = 3', 'x = y^2', 'r = 1 + cos theta', '\u03b8 = \u03c0/3',
  '(cos t, sin t)', '(2, 3)', 'x^2 + y^2 = 25', 'x + y = 4', 'y > 2x + 1', 'x + y <= 4', 'x \u2265 2', 'y < 2', 'y >= x',
  'y = x^2 for 0 <= x < 3', 'y = x^2 for x > 1', 'r = \u03b8 for 0 <= \u03b8 <= 4\u03c0', '3', '3.5', '.5', 'pi', 'e', 'y = ax^2 + bx + c', 'y = mx + c',
  'y = d + h + k + n + p + q', 'xsin x', 'sec x + cosec x + cot x', 'sinh x + cosh x + tanh x', 'sech x + cosech x + coth x',
  'sin^-1 x + cos^-1 x + tan^-1 x', 'sec^-1 x + cosec^-1 x + cot^-1 x', 'sinh^-1 x + cosh^-1 x + tanh^-1 x', 'sech^-1 x + cosech^-1 x + coth^-1 x',
  'ln x', 'log x', 'log_2 x', 'log_a x', '\u221ax', '\u221bx', '|x|', 'e^x', 'sin^2 x', 'sin^-2 x', '2^3^x', 'e^-x', 'sin 2x + 1', 'sin x(x + 1)',
  'sin 2(x + 30)', 'sin x/2', '\u221a-x', '|x||x + 1|', '|3|x', '|2|x| - 3|', '|a|x| - b|', 'ln sin x', 'ln|x|', '1/2x', 'e^2x', 'e^kx', 'x^1/2', 'x^-1/2',
  'ln 1/x', 'ln 2sin x', 'a sin(bx + c)', 'sqrt 2x', 'f(f(x))', 'r = sqrt(cos 2\u03b8)', '(t^2, 2t)',
  '3 \u00d7 2^x', '6 \u00f7 x', 'exp(x)', 'exp(2x) + 1',
];

/** A function key puts both brackets in, so a line written without them is typed with them. It must mean the same. */
const BRACKETED: Readonly<Record<string, string>> = {
  'r = 1 + cos theta': 'r = 1 + cos(theta)', 'r = 1 + cos \u03b8': 'r = 1 + cos(\u03b8)', 'r = 1 + 2cos \u03b8': 'r = 1 + 2cos(\u03b8)', 'r = sin 3\u03b8': 'r = sin(3\u03b8)',
  'y = sin x': 'y = sin(x)', 'y = sin 2x': 'y = sin(2x)', 'y = cosh x': 'y = cosh(x)', '(3cos t, 2sin t)': '(3cos(t), 2sin(t))',
  '(cos t, sin t)': '(cos(t), sin(t))', 'xsin x': 'xsin(x)', 'sec x + cosec x + cot x': 'sec(x) + cosec(x) + cot(x)', 'sinh x + cosh x + tanh x': 'sinh(x) + cosh(x) + tanh(x)',
  'sech x + cosech x + coth x': 'sech(x) + cosech(x) + coth(x)', 'sin^-1 x + cos^-1 x + tan^-1 x': 'sin^-1(x) + cos^-1(x) + tan^-1(x)',
  'sec^-1 x + cosec^-1 x + cot^-1 x': 'sec^-1(x) + cosec^-1(x) + cot^-1(x)', 'sinh^-1 x + cosh^-1 x + tanh^-1 x': 'sinh^-1(x) + cosh^-1(x) + tanh^-1(x)',
  'sech^-1 x + cosech^-1 x + coth^-1 x': 'sech^-1(x) + cosech^-1(x) + coth^-1(x)', 'r = sqrt(cos 2\u03b8)': 'r = sqrt(cos(2\u03b8))', 'ln|x|': 'ln(|x|)', 'ln x': 'ln(x)', 'log x': 'log(x)', 'log_2 x': 'log_2(x)', 'log_a x': 'log_(a)(x)',
  '\u221ax': '\u221a(x)', '\u221bx': '\u221b(x)', '\u221a-x': '\u221a(-x)', 'sin^2 x': 'sin(x)^2', 'sin^-2 x': 'sin(x)^-2', 'sin 2x + 1': 'sin(2x) + 1', 'sin x(x + 1)': 'sin(x)(x + 1)',
  'sin 2(x + 30)': 'sin(2(x + 30))', '2^3^x': '2^(3^x)', 'sin x/2': 'sin(x)/2', 'ln sin x': 'ln(sin(x))', 'ln 1/x': 'ln(1)/x', 'ln 2sin x': 'ln(2)sin(x)', 'sqrt 2x': '\u221a(2)x',
};

/** The other spellings the parser takes, written the way the keys write them. */
const asKeyed = (line: string): string => line.replaceAll(' ', '').replaceAll('theta', '\u03b8').replaceAll('pi', '\u03c0').replaceAll('<=', '\u2264').replaceAll('>=', '\u2265')
  .replaceAll('sqrt', '\u221a').replaceAll('for', ' for ')
  .replaceAll('\u00f7', '/');

/** Presses keys until the box holds this, the way a student would: a function key, what goes in it, then past the bracket. */
function keysFor(wanted: string): TextState {
  const edits: readonly KeyEdit[] = [...ALL_KEYS.flatMap((key) => (key.does.kind === 'insert' || key.does.kind === 'function' ? [key.does] : [])), editOf('to the power of')];
  // The first of each opening wins: the keys as they are on the first page.
  const openingOf = (edit: KeyEdit): string => (edit.kind === 'insert' ? edit.text : edit.kind === 'function' ? edit.before : edit.kind === 'power' ? '^' : '');
  const byLength = [...edits].sort((a, b) => openingOf(b).length - openingOf(a).length);
  let state = stateOf('');
  let at = 0;
  while (at < wanted.length) {
    // Already there, put in by a function key: step over it.
    if (state.start < state.text.length && state.text[state.start] === wanted[at]) {
      state = pressKey(state, editOf('right'));
      at += 1;
      continue;
    }
    // A derivative: the f( key, then the prime.
    const primed = /^([fg])('+)\(/.exec(wanted.slice(at));
    if (primed !== null) {
      const [all, name = '', primes = ''] = primed;
      state = pressKey(state, editOf(`${name} of`));
      for (let count = 0; count < primes.length; count += 1) state = pressKey(state, editOf('prime'));
      at += all.length;
      continue;
    }
    const found = byLength.find((edit) => wanted.startsWith(openingOf(edit), at));
    assert.ok(found !== undefined, 'no key types "' + wanted.slice(at) + '" of "' + wanted + '"');
    state = pressKey(state, found);
    at += openingOf(found).length;
  }
  return state;
}

test('every accepted line of spec 1 can be typed with the keys, and means the same', () => {
  for (const example of SPEC_EXAMPLES) {
    const meant = parseStatement(example);
    assert.ok(meant.ok, 'the spec\'s own line: ' + example);
    const line = keysFor(asKeyed(BRACKETED[example] ?? example)).text;
    const read = parseStatement(line);
    assert.ok(read.ok, 'typed for ' + example + ': ' + line);
    assert.deepEqual(read.statement, meant.statement, example + ' typed as ' + line);
  }
});

test('3 times 2 to the x reads as that, not as 32 to the x', () => {
  const line = press('', '3', 'times', '2', 'to the power of', 'x').replace('_^', '');
  const [typed, meant] = [parseStatement(line), parseStatement('y = 3*(2^x)')];
  assert.ok(typed.ok && meant.ok);
  assert.deepEqual(typed.statement, meant.statement);
});

test('a key is named by what it shows, where that is letters or figures, and then by what it is', () => {
  const labels = new Map(ALL_KEYS.map((key) => [key.name, labelOf(key)]));
  for (const [name, label] of [['sine', 'sin, sine'], ['natural log', 'ln, natural log'], ['letters', 'abc, letters'], ['numbers', '123, numbers'], ['inverse sine', 'sin\u22121, inverse sine'], ['x', 'x'], ['plus', 'plus'], ['delete', 'delete'], ['Done', 'Done'], ['prime', 'f\u2032, prime']] as const) assert.equal(labels.get(name), label);
});

/** Lines a student might have, to try every key against. */
const LINES: readonly string[] = [
  'x^2-4', 'y=sin(x)+2', '2x^3', '|x-1|+2', 'e^x', 'ln(x)/2', 'x/2+1', '\u221a(x)+1', '(x+1)(x-2)', 'y=f(x)+12',
  'r=1+2cos(\u03b8)', 'y=3x^2 for x>1', '12.5x', '2^3^x', 'sin x+1', 'x^-1', 'log_2(x)', "y=f'(x)",
];

/** A function written without brackets, with a slider or more inside, and the same with brackets. */
const BARE_LINES: readonly (readonly [string, string])[] = [
  ['sin ax', 'sin(ax)'], ['sin ax^2', 'sin(ax^2)'], ['sin ax^3', 'sin(ax^3)'], ['sin x^2x', 'sin(x^2x)'], ['sin x^2', 'sin(x^2)'],
  ['cos ax^2+1', 'cos(ax^2)+1'], ['cos 2a x^2', 'cos(2a x^2)'], ['sin -ax^2', 'sin(-ax^2)'], ['sin ax^2 cos x', 'sin(ax^2) cos x'],
  ['sin x^2(x+1)', 'sin(x^2)(x+1)'], ['sin 2^2(x+1)', 'sin(2^2(x+1))'], ['sin 2(x+1)^2', 'sin(2(x+1)^2)'], ['sin x(x+1)^2', 'sin(x)(x+1)^2'],
  ['ln ax^2 for x>1', 'ln(ax^2) for x>1'], ['sin a|x|^2', 'sin(a)|x|^2'],
  ['\u221a x^2x', '\u221a(x^2)x'], ['\u221b x^2x', '\u221b(x^2)x'], ['sqrt x^2x', 'sqrt(x^2)x'], ['cbrt x^2x', 'cbrt(x^2)x'],
  ['sin ax^(1/2)', 'sin(ax^(1/2))'], ['sin a^(1/2)x^2', 'sin(a^(1/2)x^2)'], ['sin ax^2\u221ax', 'sin(ax^2\u221ax)'],
  ['sin ax^2\u221a(x)', 'sin(ax^2\u221a(x))'], ['sin ax^2 sqrt x', 'sin(ax^2 sqrt x)'], ['sin \u221a(x)x^2', 'sin(\u221a(x)x^2)'],
  ['sin \u221ax^2x', 'sin(\u221ax^2x)'],
];

test('a power pressed in a bare function means what it does with the brackets written, or does nothing', () => {
  const wrong: string[] = [];
  const still: string[] = [];
  let tried = 0;
  for (const [bare, bracketed] of BARE_LINES) {
    assert.deepEqual(meaningOf(bare), meaningOf(bracketed), bare);
    // The two are the same length up to the end of what the function is of, so a place in one is the same in the other.
    const opening = bracketed.indexOf('(') + 1;
    let closing = opening;
    for (let open = 1; closing < bracketed.length && open > 0; closing += open > 0 ? 1 : 0) open += bracketed[closing] === '(' ? 1 : bracketed[closing] === ')' ? -1 : 0;
    for (let start = opening; start <= closing; start += 1) {
      for (let end = start; end <= closing; end += 1) {
        // A power typed in the middle of an exponent is not one of these.
        if (bare[start - 1] === '^') continue;
        // Straight after the name, a power is the name's own, and nothing is taken in from there.
        if (start === opening) continue;
        // Nor from within a name further on, such as a root inside the argument, or straight after it.
        if (foundNames(bare).some((name) => [start, end].some((at) => at > name.index && at <= name.index + name[0].length + (bare[name.index + name[0].length] === ' ' ? 1 : 0)))) continue;
        // Only a selection that is a value on its own is raised as one.
        if (!/^[\da-z]*$/i.test(bare.slice(start, end))) continue;
        for (const name of ['x squared', 'x cubed', 'to the power of']) {
          const typed = (line: string): string => {
            const first = pressKey({ text: line, start, end }, editOf(name));
            if (first.text === line) return line;
            return name === 'to the power of' ? pressKey(first, editOf('7')).text : first.text;
          };
          const [got, meant] = [typed(bare), typed(bracketed)];
          tried += 1;
          if (got === bare) still.push(name + ' on ' + markedOf({ text: bare, start, end }));
          else if (meaningOf(meant) !== null && JSON.stringify(meaningOf(got)) !== JSON.stringify(meaningOf(meant))) wrong.push(name + ' on ' + markedOf({ text: bare, start, end }) + ' gives ' + got + ', not ' + meant);
        }
      }
    }
  }
  assert.ok(tried > 150, 'only ' + tried);
  assert.deepEqual(wrong.slice(0, 20), [], wrong.length + ' of ' + tried + ' presses');
  // Where the end of what the function is of cannot be told.
  assert.ok(still.every((found) => /2.*\(x\+1\)$/.test(found) && !found.includes('x_^^2') && !found.includes('x^2_^')), still.join('; '));
});
const meaningOf = (line: string): unknown => {
  const read = parseStatement(line);
  return read.ok ? read.statement : null;
};

// ---------- No key breaks up the name of a function ----------

/** The names of functions in a line, in order. An inverse's "^-1" is part of its name. */
const namesIn = (line: string): readonly string[] => foundNames(line).map(([name]) => name);
const foundNames = (line: string) =>
  [...line.matchAll(/(?:arc|a|ar(?=(?:cosec|sin|cos|tan|sec|csc|cot)h))?(?:cosec|sin|cos|tan|sec|csc|cot)h?(?:\^[-\u2212]1(?!\d))?|ln|log(?:_\d+|_[a-z](?![a-z]))?|sqrt|cbrt|abs|exp|\u221a|\u221b|[fg]['\u2032]*(?=\()/g)];

/** Whether every name of the first line is in the second, whole and in order. */
function hasKept(before: readonly string[], after: string, edit: KeyEdit): boolean {
  // The prime key adds its mark to an f or a g.
  const plain = (name: string): string => (edit.kind === 'prime' ? name.replace(/'+$/, '') : name);
  const found = namesIn(after).map(plain);
  let from = 0;
  return before.map(plain).every((name) => {
    from = found.indexOf(name, from) + 1;
    return from > 0;
  });
}

/** The keys that build something round or beside what is there. */
const BUILDS = (edit: KeyEdit): boolean => ['function', 'power', 'reciprocal', 'prime'].includes(edit.kind);
const BUILDING_KEYS = ALL_KEYS.filter((key, index) => key.does.kind !== 'command' && BUILDS(key.does) && ALL_KEYS.findIndex((other) => other.name === key.name) === index);

const NAMED_LINES: readonly string[] = [
  'sin(x)', 'sin()', 'sin x', 'sin^2(x)', 'sin^2()', 'sin^2 x', 'sin^2', 'sin^()', 'sin^', 'sin^-', 'sin^-1(x)', 'sin^-1()', 'sin^-2 x', 'sin^12()', 'sin^a()',
  'sin^(1/2)(x)', 'sin\u00b2x', 'arcsin(x)', 'arsinh x', 'cosec(x)+cot^2 x', 'sech^-1(x)', 'tanh(x)', 'a sin(x)', 'xsin x', 'sin(cos(x))', 'sin x^2', 'ln x^3',
  'ln(x)', 'ln|x|', 'ln', 'log_2(x)', 'log_(3)(x)', 'log_()()', 'log_a x', 'log_(', 'log(', '\u221a(x)', '\u221ax^2', 'sqrt(x)', 'cbrt 8', 'abs(x)', 'exp(x)',
  "f'(x)", "g''(f(x))", '|sin x|', '2sin(', 'y=cos(t)+1 for t>0',
];

/**
 * The only presses that may take a name away, both because the key types over what is selected:
 * 1. a selection with an equals or an inequality sign in it cannot go inside anything, so it is replaced;
 * 2. the prime key is a mark like any other, and types over a selection.
 * What is outside the selection keeps its names even then.
 */
const typesOver = (selected: string, edit: KeyEdit): boolean => selected !== '' && (/[=<>\u2264\u2265]/.test(selected) || edit.kind === 'prime');

test('no key that builds something breaks up the name of a function, at any place or on any selection', () => {
  const wrong: string[] = [];
  let tried = 0;
  for (const line of NAMED_LINES) {
    for (let start = 0; start <= line.length; start += 1) {
      for (let end = start; end <= line.length; end += 1) {
        for (const key of BUILDING_KEYS) {
          const edit = key.does;
          if (edit.kind === 'command') continue;
          tried += 1;
          const got = pressKey({ text: line, start, end }, edit).text;
          const isTypedOver = typesOver(line.slice(start, end), edit);
          // An f or a g is a function only with its bracket, so typing over the bracket ends it too.
          const reachOf = (name: RegExpExecArray): number => name.index + name[0].length + (/^[fg]/.test(name[0]) ? 1 : 0);
          const had = foundNames(line).filter((name) => !isTypedOver || reachOf(name) <= start || name.index >= end).map(([name]) => name);
          if (!hasKept(had, got, edit)) wrong.push(key.name + ' on ' + markedOf({ text: line, start, end }) + ' gives ' + got);
        }
      }
    }
  }
  assert.ok(tried > 50_000, 'only ' + tried);
  wrong.sort((a, b) => a.length - b.length);
  assert.deepEqual(wrong.slice(0, 12), [], wrong.length + ' of ' + tried + ' presses');
});

/** A value in the lines above that already has a power: a power key must take all of it. */
const POWERED = /(2\^3\^x|2\^3|x\^-?\d|e\^x)$/;

/** The thing before the cursor that a power would go on: a number, a letter, or a bracket with its function. */
const BASE = /(\d*\.?\d+|(?:sin|cos|ln|log_2|f'?|\u221a)?\((?:[^()]|\([^()]*\))*\)|\|[^|]*\||[a-z\u03b8])$/;

/** The presses that may leave a line that cannot be read, one by one. */
const UNREADABLE: readonly ((edit: KeyEdit, line: string, selected: string, got: string) => boolean)[] = [
  // f( or g( round what stands before "=" is read as the start of a definition, which y is no letter for.
  (edit, _line, selected, got) => edit.kind === 'function' && /^[fg]\($/.test(edit.before) && selected === 'y' && /^[fg]\(y\)=/.test(got),
  // A selection that takes "or x>" out of "for x>1" leaves an f on its own, which means nothing without a bracket.
  (_edit, line, selected) => selected.startsWith('or ') && line.includes(`f${selected}`),
];

test('every key that builds something, at every place and on every selection, means the plain thing or cannot be read', () => {
  const keys = ALL_KEYS.filter((key, index) => ['function', 'power', 'reciprocal', 'prime'].includes(key.does.kind) && ALL_KEYS.findIndex((other) => other.name === key.name) === index);
  const wrong: string[] = [];
  let tried = 0;
  for (const line of LINES) {
    for (let start = 0; start <= line.length; start += 1) {
      for (let end = start; end <= line.length; end += 1) {
        const [before, selected, after] = [line.slice(0, start), line.slice(start, end), line.slice(end)];
        for (const key of keys) {
          const edit = key.does;
          if (edit.kind === 'command') continue;
          let state = pressKey({ text: line, start, end }, edit);
          if (state.text === line) continue;
          tried += 1;
          // With a relation selected the key replaces the line, as if nothing had been selected.
          const inside = /[=<>\u2264\u2265]/.test(selected) ? '' : selected;
          const value = before.trimEnd();
          const isAfterValue = /[0-9a-z)\u03b8']$/i.test(value) && !/for$/.test(value) || (/\|$/.test(value) && value.split('|').length % 2 === 1);
          let plain: string | null = null;
          // After a value it is times one over: "x^2*1/x" is what a student would write.
          if (edit.kind === 'reciprocal') plain = isAfterValue ? `${before}*${/^\s*($|[+\-=),<>*\/|]|for)/.test(after) ? `1/(${inside || 'x'})` : `(1/(${inside || 'x'}))`}${after}` : `${before}(1/(${inside || 'x'}))${after}`;
          // A function written without brackets takes all that follows it, so nothing put there can be bracketed off.
          if (edit.kind === 'function' && /sin ?x?$/.test(before) && line.startsWith('sin x')) continue;
          if (edit.kind === 'function') {
            if (inside === '') {
              const more = edit.between === undefined ? ['x'] : ['2', 'right', 'right', 'x'];
              state = more.reduce((now, name) => pressKey(now, editOf(name)), state);
              if (/^[\d.(]|^\^/.test(after) && edit.between === undefined) state = pressKey(state, editOf(edit.before === '|' ? 'modulus of x' : 'close bracket'));
              else if (edit.before !== '|') state = pressKey(state, editOf('close bracket'));
              else state = pressKey(state, editOf('modulus of x'));
            }
            const call = edit.between === undefined ? `${edit.before}${inside || 'x'}${edit.after}` : `${edit.before}2${edit.between}${inside || 'x'}${edit.after}`;
            // A space keeps a letter before the name from joining it, as the key does.
            plain = `${before}(${call})${after}`;
            // With a selection taken in, a log's base is still to be typed, and the cursor is in it.
            if (edit.between !== undefined && inside !== '') state = pressKey(state, editOf('2'));
          }
          const named = edit.kind === 'power' && selected === '' ? /(sin|cos) ?$/.exec(before) : null;
          if (named !== null) {
            const argument = /^\s*(?:\((x|\u03b8)\)|(x))/.exec(after);
            // Only where the whole of what the sine is of is plain to see.
            if (edit.kind !== 'power' || argument === null) continue;
            if (edit.exponent === '') state = pressKey(state, editOf('7'));
            const meant = meaningOf(`${before.slice(0, named.index)}(${named[1] ?? ''}(${argument[1] ?? argument[2] ?? ''}))^${edit.exponent || '7'}${after.slice(argument[0].length)}`);
            if (JSON.stringify(meaningOf(state.text)) !== JSON.stringify(meant)) wrong.push(`${key.name} on ${before}[]${after} gives ${state.text}`);
            continue;
          }
          if (edit.kind === 'power') {
            let exponent: string = edit.exponent;
            if (exponent === '') {
              if (/^[\d.]/.test(after)) continue;
              state = pressKey(state, editOf('7'));
              exponent = '7';
            }
            // Where a power follows the cursor, the key works on the last thing only, as it would between the two.
            const powered = selected === '' && !/^\s*\^/.test(after) ? POWERED.exec(value)?.[0] : undefined;
            const base = inside === '' && isAfterValue && selected === '' ? powered ?? BASE.exec(value)?.[0] : undefined;
            if (base !== undefined) plain = `${value.slice(0, -base.length)}((${base})^${exponent})${after}`;
            else plain = `${before}((${inside || 'x'})^${exponent})${after}`;
          }
          if (edit.kind === 'prime') continue;
          const got = meaningOf(state.text);
          if (plain === null) continue;
          const meant = meaningOf(plain);
          // Where the plain thing cannot be read there is nothing to compare: the names are checked above.
          if (meant === null) continue;
          if (got !== null && JSON.stringify(got) === JSON.stringify(meant)) continue;
          if (got === null && UNREADABLE.some((allowed) => allowed(edit, line, selected, state.text))) continue;
          wrong.push(`${key.name} on ${before}[${selected}]${after} gives ${state.text}, not ${plain}`);
        }
      }
    }
  }
  assert.ok(tried > 10_000);
  assert.deepEqual(wrong.slice(0, 25), [], `${wrong.length} of ${tried} presses`);
});

// ---------- Whole expressions, typed key by key ----------

/** The same numbers every run, from a fixed seed (mulberry32). */
function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296) * below);
  };
}

/** The keys a student would press, and the same thing written with every bracket, so that it can mean only one thing. */
interface Typed { readonly keys: readonly string[]; readonly meaning: string }

function typedExpression(random: (below: number) => number): Typed {
  const pick = <Item>(items: readonly Item[]): Item => {
    const item = items[random(items.length)];
    assert.ok(item !== undefined);
    return item;
  };
  const leaf = (): Typed => pick<Typed>([
    { keys: ['x'], meaning: 'x' }, { keys: ['2'], meaning: '2' }, { keys: ['3'], meaning: '3' }, { keys: ['1', '2'], meaning: '12' },
    { keys: ['a'], meaning: 'a' }, { keys: ['pi'], meaning: '\u03c0' }, { keys: ['e'], meaning: 'e' },
  ]);
  const call = (opening: readonly string[], closing: string, name: (inside: string) => string, depth: number): Typed => {
    const inside = sum(depth);
    return { keys: [...opening, ...inside.keys, closing], meaning: name(inside.meaning) };
  };
  /** Something that needs no brackets: a letter or number, a function, a modulus or a bracketed sum. */
  const atom = (depth: number): Typed => {
    if (depth <= 0) return leaf();
    const below = depth - 1;
    switch (random(10)) {
      case 0: return call(['open bracket'], 'close bracket', (inside) => `(${inside})`, below);
      case 1: {
        const [name, written] = pick([['sine', 'sin'], ['cosine', 'cos'], ['tangent', 'tan'], ['natural log', 'ln'], ['square root', '\u221a'], ['log to base 10', 'log'], ['f of', 'f']] as const);
        return call([name], 'close bracket', (inside) => `${written}(${inside})`, below);
      }
      case 2: return call(['modulus of x'], 'modulus of x', (inside) => `|(${inside})|`, below);
      case 3: return call(['e to the power of'], 'close bracket', (inside) => `(e^(${inside}))`, below);
      case 4: {
        // sin squared x, as it is written: the power straight after the name.
        const [name, written] = pick([['sine', 'sin'], ['cosine', 'cos'], ['hyperbolic sine', 'sinh']] as const);
        const power = pick([
          { keys: ['x squared'], written: '2' }, { keys: ['to the power of', '3'], written: '3' }, { keys: ['to the power of', '1', '2'], written: '12' },
          { keys: ['to the power of', 'minus', '2'], written: '-2' }, { keys: ['to the power of', '2'], written: '2' },
        ]);
        // A power key straight after that power is already for what the function is of, and brings its x.
        if (random(4) === 0) return { keys: [name, ...power.keys, 'x squared', 'close bracket'], meaning: `((${written}(x^2))^(${power.written}))` };
        const made = call([name, ...power.keys], 'close bracket', (inside) => `((${written}(${inside}))^(${power.written}))`, below);
        // A figure typed straight after a figure is more of the exponent: a student steps into the brackets first.
        const firstInside = made.keys[power.keys.length + 1] ?? '';
        const isStepNeeded = power.keys[0] === 'to the power of' && /^\d$/.test(firstInside);
        return isStepNeeded ? { ...made, keys: [name, ...power.keys, 'right', ...made.keys.slice(power.keys.length + 1)] } : made;
      }
      case 5: return call(['log to base 2'], 'close bracket', (inside) => `log_2(${inside})`, below);
      default: return leaf();
    }
  };
  /** An atom with no power, one, or two on top of each other. */
  const factor = (depth: number): Typed => {
    let made = atom(depth);
    for (let powers = [0, 0, 0, 1, 1, 2][random(6)] ?? 0; powers > 0; powers -= 1) {
      const base = made;
      const exponent = pick([leaf().meaning === 'a' ? { keys: ['a'], meaning: 'a' } : { keys: ['3'], meaning: '3' }, { keys: ['x'], meaning: 'x' }]);
      made = random(2) === 0
        ? { keys: [...base.keys, 'x squared'], meaning: `((${base.meaning})^2)` }
        : depth > 0 && random(3) === 0
          ? call([...base.keys, 'to the power of', 'open bracket'], 'close bracket', (inside) => `((${base.meaning})^(${inside}))`, depth - 1)
          : { keys: [...base.keys, 'to the power of', ...exponent.keys], meaning: `((${base.meaning})^${exponent.meaning})` };
    }
    return made;
  };
  const product = (depth: number): Typed => {
    let made = factor(depth);
    while (random(3) === 0) {
      const next = factor(depth - 1);
      // Side by side, as in 2x: only where a figure is followed by something that does not begin with one.
      const canJoin = /^\d$/.test(made.keys.at(-1) ?? '') && !/^\d$/.test(next.keys[0] ?? '');
      const sign = canJoin && random(2) === 0 ? null : pick(['times', 'divide'] as const);
      made = { keys: [...made.keys, ...(sign === null ? [] : [sign]), ...next.keys], meaning: `(${made.meaning}${sign === 'divide' ? '/' : '\u00d7'}${next.meaning})` };
    }
    return made;
  };
  const sum = (depth: number): Typed => {
    let made = product(depth);
    while (depth >= 0 && random(4) === 0) {
      const next = product(depth - 1);
      const [name, sign] = random(2) === 0 ? ['plus', '+'] : ['minus', '-'];
      made = { keys: [...made.keys, name ?? '', ...next.keys], meaning: `(${made.meaning}${sign}${next.meaning})` };
    }
    return made;
  };
  return sum(3);
}

test('thousands of expressions, typed key by key as a student would, mean what was meant', () => {
  const random = randomFrom(20261231);
  const edits = new Map<string, KeyEdit>(ALL_KEYS.flatMap((key) => (key.does.kind === 'command' ? [] : [[key.name, key.does] as const])));
  const wrong: string[] = [];
  let checked = 0;
  let keysPressed = 0;
  while (checked < 4000) {
    const { keys, meaning } = typedExpression(random);
    const meant = parseStatement(meaning);
    // Longer than the box takes, or too deep for the parser: nobody types it.
    if (!meant.ok) continue;
    checked += 1;
    keysPressed += keys.length;
    let state = stateOf('');
    for (const name of keys) {
      const edit = edits.get(name);
      assert.ok(edit !== undefined, `no key called ${name}`);
      state = pressKey(state, edit);
    }
    const read = parseStatement(state.text);
    if (read.ok && state.start === state.text.length && JSON.stringify(read.statement) === JSON.stringify(meant.statement)) continue;
    wrong.push(`${keys.join(' ')} gives ${markedOf(state)}, not ${meaning}`);
  }
  assert.ok(keysPressed > 40_000, `only ${keysPressed} keys`);
  wrong.sort((a, b) => a.length - b.length);
  assert.deepEqual(wrong.slice(0, 8), [], `${wrong.length} of ${checked} expressions`);
});

test('with the arrows and delete pressed at random among the others, no key breaks up a name', () => {
  const random = randomFrom(20270101);
  const wrong: string[] = [];
  let checked = 0;
  for (let expression = 0; expression < 1500; expression += 1) {
    let state = stateOf('');
    const pressed: string[] = [];
    for (const wanted of typedExpression(random).keys) {
      const strays = random(5) === 0 ? Array.from({ length: 1 + random(4) }, () => ['left', 'right', 'delete'][random(3)] ?? 'left') : [];
      for (const name of [...strays, wanted]) {
        const edit = editOf(name);
        const next = pressKey(state, edit);
        pressed.push(name);
        if (BUILDS(edit)) {
          checked += 1;
          if (!hasKept(namesIn(state.text), next.text, edit)) wrong.push(pressed.join(', ') + ' gives ' + next.text + ' from ' + markedOf(state));
        }
        state = next;
      }
    }
  }
  assert.ok(checked > 5_000, 'only ' + checked);
  wrong.sort((a, b) => a.length - b.length);
  assert.deepEqual(wrong.slice(0, 8), [], wrong.length + ' of ' + checked + ' presses');
});

// ---------- Letters, figures and signs beside a name ----------

const TYPING_KEYS = ALL_KEYS.filter((key, index) => key.does.kind === 'insert' && ALL_KEYS.findIndex((other) => other.name === key.name) === index);
const LETTER_KEYS = TYPING_KEYS.filter((key) => key.does.kind === 'insert' && /^[a-z]$/.test(key.does.text));

const JOINING_LINES: readonly string[] = [
  ...NAMED_LINES, 'a*sin(x)', 'sin(x)h', 'sin*h', 'cos ec', 'ex(x)', 'ar sinh(x)', 'a r sinh x', 'c*sin x', 'sin', 'cos', 'sec x', 'e^x',
];

/** The only presses that may change the names, each because the student is typing one out sign by sign. */
const TYPED_OUT: readonly ((put: string, before: string, after: string) => boolean)[] = [
  // A figure after "^-1", before the inverse has its brackets filled, is a power.
  (put, before, after) => /^[\d.]$/.test(put) && /\^[-\u2212]1$/.test(before) && /^(\(\)|\)|$)/.test(after.trim()),
  // The minus or the 1 that completes "^-1".
  (put, before, after) => (put === '1' && /\^[-\u2212]$/.test(before)) || (/^[-\u2212]$/.test(put) && before.endsWith('^') && after.startsWith('1')),
  // The last letter of a name that only the letter keys can type.
  (put, before) => put === 'p' && /ex$/.test(before),
  // The bracket that makes an f or a g a function.
  (put, before) => put === '(' && /[fg]['\u2032]*$/.test(before),
];

/** A log's base is typed as anything else is. */
const unbased = (names: readonly string[]): string => names.map((name) => name.replace(/_.*$/, '')).join(' ');

test('no letter, figure or sign turns one function into another or joins to a name, at any place or selection', () => {
  const wrong: string[] = [];
  let tried = 0;
  for (const line of JOINING_LINES) {
    for (let start = 0; start <= line.length; start += 1) {
      for (let end = start; end <= line.length; end += 1) {
        const found = foundNames(line);
        // What is selected is typed over, and takes its names with it: an f or a g goes with its bracket.
        const kept = found.flatMap((name) => {
          const [whole] = name;
          const [letters = ''] = whole.split(/[_^]/);
          const isOver = (from: number, to: number): boolean => start !== end && start < to && end > from;
          if (isOver(name.index, name.index + letters.length + (/^[fg]/.test(whole) ? 1 : 0))) return [];
          // Only its base or its "^-1" typed over: the name itself stays.
          return [isOver(name.index, name.index + whole.length) ? letters : whole];
        });
        for (const key of TYPING_KEYS) {
          if (key.does.kind !== 'insert') continue;
          tried += 1;
          const got = pressKey({ text: line, start, end }, key.does).text;
          if (got === line) continue;
          if (TYPED_OUT.some((allowed) => allowed(key.does.kind === 'insert' ? key.does.text : '', line.slice(0, start), line.slice(end)))) continue;
          if (unbased(namesIn(got)) !== unbased(kept)) wrong.push(key.name + ' on ' + markedOf({ text: line, start, end }) + ' gives ' + got);
        }
      }
    }
  }
  assert.ok(tried > 90_000, 'only ' + tried);
  wrong.sort((a, b) => a.length - b.length);
  assert.deepEqual(wrong.slice(0, 12), [], wrong.length + ' of ' + tried + ' presses');
});

/** The names the letter keys can spell. */
const SPELLED_NAMES: readonly string[] = ['exp', 'theta', 'tan', 'tanh', 'atan', 'atanh', 'arctan', 'arctanh', 'artanh', 'cbrt'];

test('every name the letter keys can spell is typed as one, alone, after a figure and before a bracket', () => {
  for (const word of SPELLED_NAMES) {
    for (const [line, at] of [['', 0], ['2', 1], ['(x)', 0], ['y=', 2]] as const) {
      let state: TextState = { text: line, start: at, end: at };
      for (const letter of word) state = pressKey(state, editOf(letter));
      // Before a bracket that is there already, "tan" is complete, and nothing comes between it and the bracket: so an
      // h there is not typed.
      const typed = line === '(x)' && word.endsWith('tanh') ? word.slice(0, -1) : word;
      assert.equal(state.text, line.slice(0, at) + typed + line.slice(at), word + ' in "' + line + '"');
    }
  }
});

test('three letters typed one after another make no name they do not spell, before a name, after one or alone', () => {
  const wrong: string[] = [];
  for (const [line, at] of [['sin x', 3], ['sin x', 4], ['ln x', 3], ['', 0], ['sin(x)', 0], ['sin', 3], ['cos(x)', 0], ['ln x', 0], ['sinh x', 0], ['f(x)', 0], ['p', 0], ['exp(x)', 0]] as const) {
    for (const first of LETTER_KEYS) {
      for (const second of LETTER_KEYS) {
        for (const third of LETTER_KEYS) {
          let state: TextState = { text: line, start: at, end: at };
          for (const key of [first, second, third]) state = pressKey(state, editOf(key.name));
          const word = first.name + second.name + third.name;
          const wanted = [...namesIn(line)];
          // Typed before the line's own names, or after them.
          if (SPELLED_NAMES.includes(word)) wanted.splice(at === 0 ? 0 : wanted.length, 0, word);
          if (namesIn(state.text).join(' ') !== wanted.join(' ')) wrong.push(word + ' in "' + line + '" gives ' + state.text);
        }
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 12), [], String(wrong.length));
});

test('delete brings nothing up against a name to make another', () => {
  const wrong: string[] = [];
  for (const line of JOINING_LINES) {
    for (let at = 1; at <= line.length; at += 1) {
      // Delete within a name, or of its last letter, changes it: that is what delete is for.
      if (foundNames(line).some((name) => at > name.index && at <= name.index + name[0].length)) continue;
      const got = pressKey({ text: line, start: at, end: at }, editOf('delete')).text;
      const had = namesIn(line).map((name) => name.replace(/_.*$/, ''));
      if (namesIn(got).some((name) => !had.includes(name.replace(/_.*$/, '')))) wrong.push('delete on ' + markedOf({ text: line, start: at, end: at }) + ' gives ' + got);
    }
  }
  assert.deepEqual(wrong.slice(0, 12), [], String(wrong.length));
});

/** More bare functions, each with the same line with its brackets written. */
const MORE_BARE_LINES: readonly (readonly [string, string])[] = [
  ['sin x', 'sin(x)'], ['cos 2x+1', 'cos(2x)+1'], ['tan x', 'tan(x)'], ['ln x', 'ln(x)'], ['log x', 'log(x)'], ['exp x', 'exp(x)'],
  ['sinh x', 'sinh(x)'], ['arctan x', 'arctan(x)'], ['sin^2 x', 'sin^2(x)'], ['log_2 x', 'log_2(x)'], ['sin \u03b8', 'sin(\u03b8)'], ['sin \u221ax', 'sin(\u221ax)'],
];

test('a letter typed into a bare function means what it does with the brackets written, or is not typed', () => {
  const wrong: string[] = [];
  const still: string[] = [];
  const keys = [...LETTER_KEYS.map((key) => key.name), 'theta', 'pi'].filter((name, index, all) => all.indexOf(name) === index);
  for (const [bare, bracketed] of [...BARE_LINES, ...MORE_BARE_LINES]) {
    const opening = bracketed.indexOf('(') + 1;
    // Straight after the name, and after its space.
    for (const at of [opening - 1, opening]) {
      for (const name of keys) {
        const got = pressKey({ text: bare, start: at, end: at }, editOf(name)).text;
        const meant = pressKey({ text: bracketed, start: opening, end: opening }, editOf(name)).text;
        if (got === bare) still.push(bare);
        else {
          if (namesIn(got).join(' ') !== namesIn(bare).join(' ')) wrong.push(name + ' on ' + markedOf({ text: bare, start: at, end: at }) + ' changes the names: ' + got);
          if (meaningOf(meant) !== null && JSON.stringify(meaningOf(got)) !== JSON.stringify(meaningOf(meant))) wrong.push(name + ' on ' + markedOf({ text: bare, start: at, end: at }) + ' gives ' + got + ', not ' + meant);
        }
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 20), [], String(wrong.length));
  // Only a root, which takes one thing, a sign or a modulus in front, and a figure with a bracket stand in the way.
  assert.deepEqual([...new Set(still)].filter((line) => !/^(\u221a|\u221b|sqrt|cbrt|sin -|sin 2\S*\(|sin a?\|)/.test(line)), []);
});
