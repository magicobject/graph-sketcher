import assert from 'node:assert/strict';
import { parseCommand, type Command } from '../../src/core/command.ts';
import { decodeState, defaultState, encodeState } from '../../src/core/link.ts';
import type { AppState, Tool } from '../../src/core/types.ts';
import { packageTest } from '../support/package-test.ts';

const TOOLS: readonly Tool[] = [
  { kind: 'explore' }, { kind: 'inverse', stretchAt: null }, { kind: 'inverse', stretchAt: -2.5 }, { kind: 'gradient', at: -1.5, chord: null }, { kind: 'gradient', at: 0, chord: 0.5 },
  { kind: 'area', from: 0, to: 2 * Math.PI, strips: null, against: null }, { kind: 'area', from: -1, to: 3, strips: 6, against: 0 },
  { kind: 'transform', steps: [
    { kind: 'translate', right: 3, up: -2 }, { kind: 'stretch-x', factor: 0.5 }, { kind: 'stretch-y', factor: 3 }, { kind: 'reflect-in-x-axis' }, { kind: 'reflect-in-y-axis' },
    { kind: 'modulus-of-output' }, { kind: 'modulus-of-input' }, { kind: 'reciprocal' },
  ] },
];
for (const tool of TOOLS) {
  packageTest('WP10', `a link keeps everything (${tool.kind})`, () => {
    const state: AppState = {
      level: 'further', angleUnit: 'degrees', lines: ['y = a x^2 + 1 & #?', 'r = 1 + cos θ'], selectedLine: 1, parameters: { a: 2.5, k: -1 }, tool,
      sliderRanges: { a: { from: 0, to: 4.5, step: null }, k: { from: -3, to: 9, step: 0.5 } },
      window: { left: -2, right: 5.5, bottom: -3, top: 9 }, sketchStyle: true, hidesNegativeR: true,
    };
    assert.deepEqual(decodeState(encodeState(state)), state);
    assert.deepEqual(decodeState(`#${encodeState(state)}`), state);
  });
}

packageTest('WP10', 'a link written by hand', () => {
  const state = decodeState('#v=1&line=x%5E2-4&tool=area&from=0&to=3');
  assert.deepEqual(state, { ...defaultState(), lines: ['x^2-4'], tool: { kind: 'area', from: 0, to: 3, strips: null, against: null } });
});

packageTest('WP10', 'a plus sign in a link written by hand is a plus sign', () => assert.deepEqual(decodeState('#line=x^2+1').lines, ['x^2+1']));

packageTest('WP10', 'a bad link is harmless', () => {
  for (const hash of ['', '#', '#%E0%A4%A', '#v=99&line=x', '#tool=nonsense', '#tool=area&from=NaN&to=Infinity', '#a=1e999', '#window=5,1,2', '#window=5,1,0,1', '#__proto__=1&constructor=2']) {
    const state = decodeState(hash);
    assert.deepEqual(state.tool, { kind: 'explore' }, hash);
    assert.equal(state.window, null, hash);
    assert.deepEqual(state.parameters, {}, hash);
  }
  const flood = decodeState(`#v=1${'&line=x'.repeat(500)}&line=${'x'.repeat(5000)}&selected=400`);
  assert.equal(flood.lines.length, 6);
  assert.equal(flood.selectedLine, 0);
  assert.ok(decodeState(`#v=1&line=${'x'.repeat(5000)}`).lines.every((line) => line.length <= 200));
});

packageTest('WP10', 'a link gives the ends and the step of a slider', () => {
  const ranges = (hash: string): AppState['sliderRanges'] => decodeState(hash).sliderRanges;
  assert.deepEqual(ranges('#line=y=k^x&k=2&range=k,0,5'), { k: { from: 0, to: 5, step: null } });
  assert.deepEqual(ranges('#line=r=2cos(n theta)&range=n,1,8,1&range=a,-1,1,0.25'), { n: { from: 1, to: 8, step: 1 }, a: { from: -1, to: 1, step: 0.25 } });
  assert.deepEqual(ranges('#range=a,-5,5'), {}, 'the usual ends are the same as none');
  assert.deepEqual(ranges('#range=a,-5,5,1'), { a: { from: -5, to: 5, step: 1 } });
  assert.deepEqual(ranges('#range=a,0,1&range=a,0,2'), { a: { from: 0, to: 1, step: null } }, 'the first for a letter wins');
  assert.deepEqual(ranges('#range=a,1,0&range=a,0,2'), {}, 'even if it is bad');
  assert.deepEqual(ranges('#range=a,0,1000,1'), { a: { from: 0, to: 1000, step: 1 } }, 'a thousand steps');
  const bad = ['', 'a', 'a,0', 'a,0,1,0.1,2', 'a,0,1,', 'a,5,0', 'a,1,1', 'x,0,1', 'e,0,1', 'ab,0,1', '__proto__,0,1', 'a,NaN,1', 'a,0,Infinity', 'a,0,0x10', 'a,-2e6,0', 'a,0,1e999',
    'a,0,1e-9', 'a,1000000,1000000.1', 'a,0,1,0', 'a,0,1,-0.1', 'a,0,1,2', 'a,0,1001,1', 'a,0,1,x'];
  for (const range of bad) assert.deepEqual(ranges(`#range=${range}`), {}, range);
  assert.deepEqual(ranges(`#${'range=a,0,1&'.repeat(900)}`), { a: { from: 0, to: 1, step: null } });
});

packageTest('WP10', 'a link writes the ranges after the letters, readable, and leaves out what is usual', () => {
  const state: AppState = { ...defaultState(), lines: ['r=2cos(nθ)'], parameters: { n: 3, b: 2 }, sliderRanges: { n: { from: 1, to: 8, step: 1 }, b: { from: 0, to: 2.5, step: null } } };
  assert.equal(encodeState(state), 'v=1&line=r=2cos(nθ)&b=2&n=3&range=b,0,2.5&range=n,1,8,1');
  assert.ok(!encodeState(defaultState()).includes('range'));
});

const COMMANDS: readonly (readonly [string, Command])[] = [
  ['y = x^2 - 4', { kind: 'draw', text: 'y = x^2 - 4' }], ['area 0 to 3', { kind: 'use-tool', tool: { kind: 'area', from: 0, to: 3, strips: null, against: null } }],
  ['area from 0 to 2pi', { kind: 'use-tool', tool: { kind: 'area', from: 0, to: 2 * Math.PI, strips: null, against: null } }],
  ['area 0 to 2 with 4 strips', { kind: 'use-tool', tool: { kind: 'area', from: 0, to: 2, strips: 4, against: null } }],
  ['Gradient at -1.5', { kind: 'use-tool', tool: { kind: 'gradient', at: -1.5, chord: null } }], ['inverse', { kind: 'use-tool', tool: { kind: 'inverse', stretchAt: null } }],
  ['translate 3 -2', { kind: 'use-tool', tool: { kind: 'transform', steps: [{ kind: 'translate', right: 3, up: -2 }] } }],
  ['window -5 to 5', { kind: 'set-window', left: -5, right: 5 }], ['fit', { kind: 'fit' }], ['clear', { kind: 'clear' }],
  ['area 0 to ln 3', { kind: 'use-tool', tool: { kind: 'area', from: 0, to: Math.log(3), strips: null, against: null } }],
  ['area from x = 0 to x = 2 pi', { kind: 'use-tool', tool: { kind: 'area', from: 0, to: 2 * Math.PI, strips: null, against: null } }],
  ['gradient at x = 2', { kind: 'use-tool', tool: { kind: 'gradient', at: 2, chord: null } }],
  ['translate (3, -2)', { kind: 'use-tool', tool: { kind: 'transform', steps: [{ kind: 'translate', right: 3, up: -2 }] } }],
  ['translate 3, -2', { kind: 'use-tool', tool: { kind: 'transform', steps: [{ kind: 'translate', right: 3, up: -2 }] } }],
  ['fit now', { kind: 'draw', text: 'fit now' }],
  ...([['translate (1+2)/3, 1', 1, 1], ['translate 1, (1+2)/3', 1, 1], ['translate (1+2), (3)', 3, 3], ['translate ((1+2)/3, 1)', 1, 1], ['translate(3, -2)', 3, -2],
    ['translate 2(1+2) (3-1)', 6, 2], ['translate (3 -2)', 3, -2]] as const).map(([typed, right, up]): readonly [string, Command] =>
    [typed, { kind: 'use-tool', tool: { kind: 'transform', steps: [{ kind: 'translate', right, up }] } }]),
  ...['area(0 to 3)', 'area (0 to 3)', 'area (0) to (3)', 'area (1-1) to (1+2)'].map((typed): readonly [string, Command] =>
    [typed, { kind: 'use-tool', tool: { kind: 'area', from: 0, to: 3, strips: null, against: null } }]),
  ['gradient(at 2)', { kind: 'use-tool', tool: { kind: 'gradient', at: 2, chord: null } }],
  ...([['gradient at x=-1', -1], ['gradient at (x = 2)', 2], ['gradient at (1+2)/3', 1], ['gradient at 2e', 2 * Math.E], ['gradient at e^2', Math.E ** 2]] as const).map(([typed, at]): readonly [string, Command] =>
    [typed, { kind: 'use-tool', tool: { kind: 'gradient', at, chord: null } }]),
  ['window(-5 to 5)', { kind: 'set-window', left: -5, right: 5 }], ['window 1000 to 1000.01', { kind: 'set-window', left: 1000, right: 1000.01 }],
];
for (const [typed, command] of COMMANDS) {
  packageTest('WP10', `the command "${typed}"`, () => assert.deepEqual(parseCommand(typed), command));
}

const COMMAND_MISTAKES: readonly (readonly [string, RegExp])[] = [
  ['area', /area 0 to 3/], ['area 0 - 3', /area 0 to 3/], ['area 0 to 3 with 200 strips', /1 to 100 strips/], ['gradient 2', /gradient at 2/], ['translate 3', /translate 3 -2/],
  ['window 5 to -5', /window -5 to 5/], ['area 0 to 10^300', /too big/], ['translate 10^300 0', /too big/], ['window 10^15 to 10^15+1', /too wide or too narrow/],
  ['window 0 to 5*10^7', /too wide or too narrow/], ['window 0 to 5*10^-7', /too wide or too narrow/], ['window 10^6 to 10^6+0.0005', /too wide or too narrow/],
  ['area 0 to 10^400', /area 0 to 3/], ['translate (3, -2', /translate 3 -2/], ['translate (1, 2), 3', /translate 3 -2/], ['translate 1, 2, 3', /translate 3 -2/],
  ...['sin x = 1', 'e^x = 2', '(1/2)x = 3', 'πx = 2', '√x = 2', 'x = x = 2', '1e3', '2e-1'].map((typed): readonly [string, RegExp] => [`gradient at ${typed}`, /gradient at 2/]),
  ...['0 to 3 - x = 2', 'sin x = 0 to 3', '0 to 1e3', '1e+1 to 20', '0 to 3 with 1e1 strips'].map((typed): readonly [string, RegExp] => [`area ${typed}`, /area 0 to 3/]),
  ['gradient at 1e\u22123', /gradient at 2/], ['gradient at 1e\u20133', /gradient at 2/], ['area 0 to 1e\u22123', /area 0 to 3/], ['translate 1e\u22123, 0', /translate 3 -2/], ['window 1e\u22123 to 5', /window -5 to 5/],
  ['translate 1e3 0', /translate 3 -2/], ['window 0 to 1e3', /window -5 to 5/],
];
for (const [typed, message] of COMMAND_MISTAKES) {
  packageTest('WP10', `"${typed}" says how to type it`, () => {
    const command = parseCommand(typed);
    assert.ok(command.kind === 'not-understood', command.kind);
    assert.match(command.message, message);
  });
}

packageTest('WP10', 'a window the zoom made survives a link, and an impossible one does not', () => {
  const windowOf = (text: string): AppState['window'] => decodeState(`#window=${text}`).window;
  for (const made of [[-5e6, 5e6, -1e7, 1e7], [-5e-7, 5e-7, -2.5e-7, 2.5e-7], [0.3, 0.3 + 9.99999999e-7, 0.7, 0.7 + 1e-6]]) {
    const [left = 0, right = 0, bottom = 0, top = 0] = made;
    assert.deepEqual(windowOf(made.join(',')), { left, right, bottom, top });
  }
  for (const impossible of ['1e15,1000000000000001,0,1', '1e13,10000000000000.01,0,1', '0,1e9,0,1', '0,1e-8,0,1']) assert.equal(windowOf(impossible), null, impossible);
});

packageTest('WP10', 'a damaged line keeps its place, and tools only get values they can use', () => {
  const damaged = decodeState('#line=100%&line=x&line=x^2&selected=1&tool=area&from=0&to=1&against=2');
  assert.deepEqual(damaged.lines, ['100%', 'x', 'x^2']);
  assert.deepEqual(damaged.tool, { kind: 'area', from: 0, to: 1, strips: null, against: 2 });
  assert.deepEqual(decodeState('#line=x&line=x^2&selected=1&tool=area&from=0&to=1&against=1').tool, { kind: 'area', from: 0, to: 1, strips: null, against: null });
  assert.deepEqual(decodeState('#line=x&tool=area&from=-1e308&to=1e308').tool, { kind: 'explore' });
  assert.deepEqual(decodeState('#line=x&tool=transform&step=sx,5e-324&step=move,1e308,0&step=rx').tool, { kind: 'transform', steps: [{ kind: 'reflect-in-x-axis' }] });
  assert.doesNotMatch(decodeState('#line=a%0Ab%00%E2%80%AEc').lines[0] ?? '', /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/);
});

packageTest('WP10', 'a very long link is ignored at once', () => {
  const started = performance.now();
  for (const piece of ['%E0%A4', '&', '&line=x', '%', 'x', '&%E0%A4=1']) assert.deepEqual(decodeState(`#line=x&line=${piece.repeat(Math.ceil(2_000_000 / piece.length))}`), defaultState(), piece);
  assert.ok(performance.now() - started < 500, 'too slow');
  assert.deepEqual(decodeState(`#line=x&other=${'y'.repeat(19_000)}`).lines, ['x']);
});

packageTest('WP10', 'the longest link the app can make still opens', () => {
  const state: AppState = { ...defaultState(), lines: Array.from({ length: 6 }, () => '\u{1F600}'.repeat(200)) };
  assert.deepEqual(decodeState(`#${encodeState(state)}`), state);
  const tooLong = encodeState({ ...defaultState(), lines: Array.from({ length: 6 }, () => '%'.repeat(50_000)) });
  assert.ok(tooLong.length <= 20_000, String(tooLong.length));
  assert.deepEqual(decodeState(tooLong).lines, Array.from({ length: 6 }, () => '%'.repeat(200)));
});

packageTest('WP10', 'a link cannot be cut short by a quote or a tag, and hides no direction marks', () => {
  const state: AppState = { ...defaultState(), lines: ['a"b<c>d`e'] };
  assert.doesNotMatch(encodeState(state), /["<>`]/);
  assert.deepEqual(decodeState(encodeState(state)), state);
  assert.deepEqual(decodeState('#line=a%D8%9Cb').lines, ['a b']);
});

packageTest('WP10', 'links are readable', () => {
  const link = encodeState({ ...defaultState(), lines: ['y=|x|^2+1'], tool: { kind: 'transform', steps: [{ kind: 'translate', right: 3, up: -2 }] } });
  assert.ok(link.includes('line=y=|x|^2+1'), link);
  assert.ok(link.includes('step=move,3,-2'), link);
});
