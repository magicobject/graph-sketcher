import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeState, defaultState, encodeState } from '../../src/core/link.ts';
import type { AppState } from '../../src/core/types.ts';

const withTool = (tool: AppState['tool']): AppState => ({ ...defaultState(), tool });

test('a default state encodes to the version alone, and decodes back', () => {
  assert.equal(encodeState(defaultState()), 'v=1');
  assert.deepEqual(decodeState(encodeState(defaultState())), defaultState());
});

test('the angle unit follows the level unless the link says otherwise', () => {
  assert.equal(decodeState('#level=gcse').angleUnit, 'degrees');
  assert.equal(decodeState('#level=gcse&unit=rad').angleUnit, 'radians');
  assert.equal(decodeState('#level=further').angleUnit, 'radians');
  assert.equal(decodeState('#level=nonsense').level, 'a-level');
});

test('a link with another version is ignored whole', () => {
  assert.deepEqual(decodeState('#v=2&line=x&level=gcse'), defaultState());
});

test('the first value of a repeated single-value name is used', () => {
  assert.equal(decodeState('#tool=inverse&tool=area').tool.kind, 'inverse');
});

test('a percent sign that does not begin an escape is ignored, not an error', () => {
  assert.deepEqual(decodeState('#line=%&line=x%2'), { ...defaultState(), lines: [] });
  assert.deepEqual(decodeState('#line=%E0%A4%A&line=y'), { ...defaultState(), lines: ['y'] });
});

test('plus signs, equals signs and empty pairs survive as the spec says', () => {
  assert.deepEqual(decodeState('#&&&=&line=y=2&=5&line=a+b'), { ...defaultState(), lines: ['y=2', 'a+b'] });
});

test('a line is cut to 200 characters and never split inside a character', () => {
  const emoji = '\u{1F600}'.repeat(300);
  const [cut] = decodeState(`#line=${encodeURIComponent(emoji)}`).lines;
  assert.equal(Array.from(cut ?? '').length, 200);
  assert.equal(cut, emoji.slice(0, 400));
});

test('an enormous number is refused quickly, and a long run of digits cannot make decoding slow', () => {
  const started = Date.now();
  const digits = `${'1'.repeat(1_000_000)}x`;
  assert.equal(decodeState(`#at=${digits}&tool=inverse`).tool.kind, 'inverse');
  assert.deepEqual(decodeState(`#a=${digits}`).parameters, {});
  assert.ok(Date.now() - started < 2000, 'decoding a huge number took too long');
});

test('numbers accept only plain decimal text: no hex, no blanks, no words', () => {
  for (const text of ['0x10', ' 3', '', '3 ', 'Infinity', '-Infinity', 'NaN', '1e', '--1', '1,5']) {
    assert.deepEqual(decodeState(`#tool=area&from=${encodeURIComponent(text)}&to=3`).tool, { kind: 'explore' }, text);
  }
  assert.deepEqual(decodeState('#tool=area&from=.5&to=+2e1').tool, { kind: 'area', from: 0.5, to: 20, strips: null, against: null });
});

test('slider letters take only finite numbers from -1e6 to 1e6, and only their own names', () => {
  assert.deepEqual(decodeState('#a=1000000&b=-1000000&c=1000001&d=NaN&h=0.5&x=3&e=2').parameters, { a: 1000000, b: -1000000, h: 0.5 });
});

test('hostile names do not reach the object prototype', () => {
  assert.deepEqual(decodeState('#__proto__=1&constructor=2&toString=3&hasOwnProperty=4'), defaultState());
  assert.deepEqual(decodeState('#__proto__%5Bpolluted%5D=1&a=2').parameters, { a: 2 });
  assert.equal(Object.hasOwn({}, 'polluted'), false);
});

test('only six lines are kept, and the selected line must exist', () => {
  const state = decodeState('#line=a&line=b&line=c&line=d&line=e&line=f&line=g&selected=5');
  assert.deepEqual(state.lines, ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.equal(state.selectedLine, 5);
  assert.equal(decodeState('#line=a&selected=1').selectedLine, 0);
  assert.equal(decodeState('#line=a&line=b&selected=1.5').selectedLine, 0);
  assert.equal(decodeState('#line=a&line=b&selected=-1').selectedLine, 0);
});

test('a link with no lines is still a valid state', () => {
  assert.deepEqual(decodeState('#tool=area&from=0&to=1').lines, []);
});

test('inverse and gradient points', () => {
  assert.deepEqual(decodeState('#tool=inverse&at=1e3').tool, { kind: 'inverse', stretchAt: 1000 });
  assert.deepEqual(decodeState('#tool=inverse&at=Infinity').tool, { kind: 'inverse', stretchAt: null });
  assert.deepEqual(decodeState('#tool=gradient&at=bad&chord=0').tool, { kind: 'gradient', at: 0, chord: 0 });
  assert.deepEqual(decodeState('#tool=gradient&chord=-0.5').tool, { kind: 'gradient', at: 0, chord: null });
});

test('an area needs both limits; strips and the against line are checked', () => {
  assert.deepEqual(decodeState('#tool=area&from=0').tool, { kind: 'explore' });
  for (const strips of ['0', '101', '2.5', 'many']) {
    assert.deepEqual(decodeState(`#line=x&tool=area&from=0&to=1&strips=${strips}`).tool, { kind: 'area', from: 0, to: 1, strips: null, against: null }, strips);
  }
  assert.deepEqual(decodeState('#line=x&tool=area&from=0&to=1&strips=100').tool, { kind: 'area', from: 0, to: 1, strips: 100, against: null });
  assert.deepEqual(decodeState('#line=x&tool=area&from=0&to=1&against=1').tool, { kind: 'area', from: 0, to: 1, strips: null, against: null });
  assert.deepEqual(decodeState('#line=x&tool=area&from=0&to=1&against=0').tool, { kind: 'area', from: 0, to: 1, strips: null, against: 0 });
  assert.deepEqual(decodeState('#line=x&tool=area&from=0&to=1&against=6').tool, { kind: 'area', from: 0, to: 1, strips: null, against: null });
});

test('transform steps: bad ones are dropped, the count stops at 8, and a factor is never 0', () => {
  assert.deepEqual(decodeState('#tool=transform&step=sx,0&step=move,1&step=move,1,2&step=bogus&step=sy,2&step=rx,1&step=recip').tool, {
    kind: 'transform', steps: [{ kind: 'translate', right: 1, up: 2 }, { kind: 'stretch-y', factor: 2 }, { kind: 'reciprocal' }],
  });
  const flood = decodeState(`#tool=transform&${'step=ry&'.repeat(5000)}step=recip`).tool;
  assert.ok(flood.kind === 'transform' && flood.steps.length === 8);
  assert.deepEqual(decodeState('#tool=transform').tool, { kind: 'transform', steps: [] });
});

test('a window keeps its order and its widths; anything else is no window', () => {
  assert.deepEqual(decodeState('#window=-5,5,-2,8').window, { left: -5, right: 5, bottom: -2, top: 8 });
  assert.equal(decodeState('#window=1,1,0,1').window, null);
  assert.equal(decodeState('#window=0,1,3,2').window, null);
  assert.equal(decodeState('#window=0,1e8,0,1').window, null);
  assert.equal(decodeState('#window=0,1e-7,0,1').window, null);
  assert.equal(decodeState('#window=0,1,0,1,0').window, null);
  assert.equal(decodeState('#window=0,1,0,Infinity').window, null);
  assert.equal(decodeState('#window=-1e300,1e300,0,1').window, null);
});

test('settings: sketch and negr only switch on for their exact values', () => {
  assert.equal(decodeState('#sketch=1').sketchStyle, true);
  assert.equal(decodeState('#sketch=true').sketchStyle, false);
  assert.equal(decodeState('#negr=hide').hidesNegativeR, true);
  assert.equal(decodeState('#negr=show').hidesNegativeR, false);
});

test('a full state survives the round trip with the defaults left out', () => {
  const state: AppState = { ...defaultState(), level: 'gcse', angleUnit: 'degrees', lines: ['y = 2x'], tool: { kind: 'gradient', at: 1, chord: 1e-7 } };
  const encoded = encodeState(state);
  assert.ok(encoded.includes('level=gcse'), encoded);
  assert.ok(!encoded.includes('unit='), encoded);
  assert.deepEqual(decodeState(encoded), state);
});

test('encoding never throws on text that is not well formed, and what comes back is well formed', () => {
  const state: AppState = { ...defaultState(), lines: ['\uD800 lone'] };
  const decoded = decodeState(encodeState(state));
  assert.deepEqual(decoded.lines, ['\uFFFD lone']);
});

test('the transform steps are written in the spec form and read back', () => {
  const state = withTool({ kind: 'transform', steps: [{ kind: 'translate', right: -1, up: 0.25 }, { kind: 'modulus-of-input' }, { kind: 'modulus-of-output' }, { kind: 'reflect-in-y-axis' }] });
  assert.equal(encodeState(state), 'v=1&tool=transform&step=move%2C-1%2C0.25&step=modin&step=modout&step=ry');
  assert.deepEqual(decodeState(encodeState(state)), state);
});
