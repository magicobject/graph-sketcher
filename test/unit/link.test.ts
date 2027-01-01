import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeState, defaultState, encodeState } from '../../src/core/link.ts';
import { PARAMETER_NAMES, type AppState, type ParameterName, type SliderRange, type Tool, type TransformStep } from '../../src/core/types.ts';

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

test('a value that cannot be decoded is kept as written, so the line numbers do not shift', () => {
  assert.deepEqual(decodeState('#line=%&line=x%2').lines, ['%', 'x%2']);
  assert.deepEqual(decodeState('#line=%E0%A4%A&line=y').lines, ['%E0%A4%A', 'y']);
  assert.deepEqual(decodeState('#%E0%A4%A=1&line=y').lines, ['y']);
});

test('control and text-direction characters in a line show as spaces', () => {
  assert.deepEqual(decodeState('#line=a%0Ab%00%E2%80%AEc%E2%80%8F').lines, ['a b  c ']);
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
  const digits = `${'1'.repeat(19_000)}x`;
  assert.deepEqual(decodeState(`#at=${digits}&tool=inverse`).tool, { kind: 'inverse', stretchAt: null });
  assert.deepEqual(decodeState(`#a=${digits}`).parameters, {});
  assert.deepEqual(decodeState(`#at=${'1'.repeat(1_000_000)}&tool=inverse`), defaultState());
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
  assert.deepEqual(decodeState('#line=x&tool=area&from=0&to=1&against=0').tool, { kind: 'area', from: 0, to: 1, strips: null, against: null });
  assert.deepEqual(decodeState('#line=x&line=y&selected=1&tool=area&from=0&to=1&against=0').tool, { kind: 'area', from: 0, to: 1, strips: null, against: 0 });
  assert.deepEqual(decodeState('#line=x&tool=area&from=0&to=1&against=6').tool, { kind: 'area', from: 0, to: 1, strips: null, against: null });
});

test('transform steps: bad ones are dropped, the count stops at 8, and a factor is never 0', () => {
  assert.deepEqual(decodeState('#tool=transform&step=sx,0&step=move,1&step=move,1,2&step=bogus&step=sy,2&step=rx,1&step=recip').tool, {
    kind: 'transform', steps: [{ kind: 'translate', right: 1, up: 2 }, { kind: 'stretch-y', factor: 2 }, { kind: 'reciprocal' }],
  });
  const flood = decodeState(`#tool=transform&${'step=ry&'.repeat(2000)}step=recip`).tool;
  assert.ok(flood.kind === 'transform' && flood.steps.length === 8);
  assert.deepEqual(decodeState('#tool=transform').tool, { kind: 'transform', steps: [] });
});

test('a window keeps its order and its widths; anything else is no window', () => {
  assert.deepEqual(decodeState('#window=-5,5,-2,8').window, { left: -5, right: 5, bottom: -2, top: 8 });
  assert.equal(decodeState('#window=1,1,0,1').window, null);
  assert.equal(decodeState('#window=0,1,3,2').window, null);
  assert.deepEqual(decodeState('#window=0,1e8,0,1').window, { left: 0, right: 1e8, bottom: 0, top: 1 });
  assert.deepEqual(decodeState('#window=0,1e-7,0,1').window, { left: 0, right: 1e-7, bottom: 0, top: 1 });
  assert.equal(decodeState('#window=0,2e8,0,1').window, null);
  assert.equal(decodeState('#window=0,1e-8,0,1').window, null);
  assert.equal(decodeState('#window=1e15,1000000000000001,0,1').window, null);
  assert.equal(decodeState('#window=0,1,0,1e-8').window, null);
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
  assert.equal(encodeState(state), 'v=1&tool=transform&step=move,-1,0.25&step=modin&step=modout&step=ry');
  assert.deepEqual(decodeState(encodeState(state)), state);
});

test('escaping stays minimal: commas, equals, plus, caret and brackets read as typed', () => {
  assert.equal(encodeState({ ...defaultState(), lines: ['y=|x|^2+1, (a)+b%'] }), 'v=1&line=y=|x|^2+1,%20(a)+b%25');
});

test('only a range that a link can be read back from is written', () => {
  const state: AppState = { ...defaultState(), sliderRanges: { a: { from: -5, to: 5, step: null }, b: { from: 2, to: 1, step: null }, c: { from: 0, to: 1, step: 5 } } };
  assert.equal(encodeState(state), 'v=1');
});

test('a range for a hostile or unknown name does nothing', () => {
  assert.deepEqual(decodeState('#range=constructor,0,1&range=toString,0,1&range=,0,1&range=A,0,1'), defaultState());
});

// ---------- Random valid states, round trip ----------

/** A seeded generator, so a failing state can be reproduced from its index. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

type Random = () => number;

function pick<T>(items: readonly [T, ...T[]], random: Random): T {
  return items[Math.floor(random() * items.length)] ?? items[0];
}

/** A number of either sign, spread over the magnitudes the app might see, kept within the limit. */
function randomNumber(random: Random, limit: number): number {
  const magnitude = Math.min(limit, 10 ** (random() * 14 - 8));
  const signed = random() < 0.5 ? -magnitude : magnitude;
  return random() < 0.1 ? 0 : signed;
}

const TEXT_CHARACTERS = ['x', 'y', '^', '2', ' ', '%', '&', '#', '+', '=', '|', '(', ')', ',', '/', '\u03b8', '\u03c0', '\u{1F600}', '"', '<', '>', '`', '\u00a0', '\u2028', 'a'] as const;

function randomLine(random: Random): string {
  const length = Math.floor(random() * 40);
  return Array.from({ length }, () => pick(TEXT_CHARACTERS, random)).join('');
}

function randomWindow(random: Random): AppState['window'] {
  if (random() < 0.5) return null;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const width = 10 ** (random() * 15 - 7);
    const left = randomNumber(random, 1e6);
    const bottom = randomNumber(random, 1e6);
    const candidate = { left, right: left + width, bottom, top: bottom + width };
    if (isSideOk(candidate.right - candidate.left, candidate.left, candidate.right) && isSideOk(candidate.top - candidate.bottom, candidate.bottom, candidate.top)) return candidate;
  }
  return null;
}

/** A range spec 3, E7a allows, or null. Built from whole numbers of steps, so the test does not share the code it checks. */
function randomRange(random: Random): SliderRange | null {
  const from = randomNumber(random, 9e5);
  const to = from + Math.max(1, Math.abs(from)) * 10 ** (random() * 5 - 4);
  if (!(to <= 1e6 && to - from >= 1e-6 * Math.max(1, Math.abs(from), Math.abs(to)))) return null;
  return { from, to, step: random() < 0.5 ? null : (to - from) / (1 + Math.floor(random() * 999)) };
}

/** The rule in docs/spec/5-architecture.md, written out again here so the test does not share the code it checks. */
function isSideOk(side: number, edgeA: number, edgeB: number): boolean {
  return side >= 1e-7 && side <= 1e8 && side >= 1e-10 * Math.max(Math.abs(edgeA), Math.abs(edgeB)) && side > 0;
}

function randomTool(random: Random, lineCount: number, selectedLine: number): Tool {
  const kind = pick(['explore', 'transform', 'inverse', 'gradient', 'area'] as const, random);
  if (kind === 'explore') return { kind };
  if (kind === 'inverse') return { kind, stretchAt: random() < 0.5 ? null : randomNumber(random, 1e6) };
  if (kind === 'gradient') return { kind, at: randomNumber(random, 1e6), chord: random() < 0.5 ? null : Math.abs(randomNumber(random, 1e6)) };
  if (kind === 'area') {
    const againstChoices = Array.from({ length: lineCount }, (_, index) => index).filter((index) => index !== selectedLine);
    const [firstChoice, ...otherChoices] = againstChoices;
    const against = firstChoice === undefined || random() < 0.5 ? null : pick([firstChoice, ...otherChoices], random);
    return {
      kind, from: randomNumber(random, 1e6), to: randomNumber(random, 1e6),
      strips: random() < 0.5 ? null : 1 + Math.floor(random() * 100), against,
    };
  }
  const steps = Array.from({ length: Math.floor(random() * 9) }, (): TransformStep => {
    const stepKind = pick(['translate', 'stretch-x', 'stretch-y', 'reflect-in-x-axis', 'reflect-in-y-axis', 'modulus-of-output', 'modulus-of-input', 'reciprocal'] as const, random);
    if (stepKind === 'translate') return { kind: stepKind, right: randomNumber(random, 1e6), up: randomNumber(random, 1e6) };
    if (stepKind === 'stretch-x' || stepKind === 'stretch-y') {
      const size = 10 ** (random() * 6 - 3);
      return { kind: stepKind, factor: random() < 0.5 ? -size : size };
    }
    return { kind: stepKind };
  });
  return { kind, steps };
}

function randomState(random: Random): AppState {
  const lineCount = Math.floor(random() * 7);
  const lines = Array.from({ length: lineCount }, () => randomLine(random));
  const selectedLine = lineCount === 0 ? 0 : Math.floor(random() * Math.min(lineCount, 6));
  const parameters: Partial<Record<ParameterName, number>> = {};
  for (const name of PARAMETER_NAMES) {
    if (random() < 0.3) parameters[name] = randomNumber(random, 1e6);
  }
  const sliderRanges: Partial<Record<ParameterName, SliderRange>> = {};
  for (const name of PARAMETER_NAMES) {
    if (random() < 0.3) {
      const range = randomRange(random);
      if (range !== null) sliderRanges[name] = range;
    }
  }
  return {
    level: pick(['gcse', 'a-level', 'further'] as const, random),
    angleUnit: pick(['degrees', 'radians'] as const, random),
    lines,
    selectedLine,
    parameters,
    sliderRanges,
    tool: randomTool(random, lineCount, selectedLine),
    window: randomWindow(random),
    sketchStyle: random() < 0.5,
    hidesNegativeR: random() < 0.5,
  };
}

test('three thousand random valid states come back the same, directly and through a real URL', () => {
  const random = seededRandom(20261229);
  for (let index = 0; index < 3000; index += 1) {
    const state = randomState(random);
    const link = encodeState(state);
    const described = `state ${index}: ${JSON.stringify(state)}`;
    assert.deepEqual(decodeState(link), state, described);
    if (index % 2 === 0) {
      const url = new URL(`https://graph-sketcher.localhost/#${link}`);
      assert.deepEqual(decodeState(url.hash), state, described);
    }
  }
});

test('a link over 20,000 characters is ignored as a whole, and one of exactly 20,000 is read', () => {
  const padding = 'y'.repeat(20_000 - '#line=x&other='.length);
  assert.deepEqual(decodeState(`#line=x&other=${padding}`).lines, ['x']);
  assert.deepEqual(decodeState(`#line=x&other=${padding}y`), defaultState());
});

test('encoding writes at most six lines, each cut to 200 characters as decoding cuts them', () => {
  const state: AppState = { ...defaultState(), lines: Array.from({ length: 8 }, (_, index) => `${index}${'z'.repeat(300)}`) };
  const decoded = decodeState(encodeState(state));
  assert.equal(decoded.lines.length, 6);
  assert.deepEqual(decoded.lines, state.lines.slice(0, 6).map((line) => line.slice(0, 200)));
});

test('a quote, angle brackets, a backtick and the Arabic letter mark are escaped in a link, and round-trip', () => {
  const state: AppState = { ...defaultState(), lines: ['a"b<c>d`e\u061cf'] };
  const link = encodeState(state);
  assert.doesNotMatch(link, /["<>`\u061c]/);
  assert.deepEqual(decodeState(link).lines, ['a"b<c>d`e f']);
});
