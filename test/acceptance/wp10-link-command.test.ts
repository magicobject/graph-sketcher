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

const COMMANDS: readonly (readonly [string, Command])[] = [
  ['y = x^2 - 4', { kind: 'draw', text: 'y = x^2 - 4' }], ['area 0 to 3', { kind: 'use-tool', tool: { kind: 'area', from: 0, to: 3, strips: null, against: null } }],
  ['area from 0 to 2pi', { kind: 'use-tool', tool: { kind: 'area', from: 0, to: 2 * Math.PI, strips: null, against: null } }],
  ['area 0 to 2 with 4 strips', { kind: 'use-tool', tool: { kind: 'area', from: 0, to: 2, strips: 4, against: null } }],
  ['Gradient at -1.5', { kind: 'use-tool', tool: { kind: 'gradient', at: -1.5, chord: null } }], ['inverse', { kind: 'use-tool', tool: { kind: 'inverse', stretchAt: null } }],
  ['translate 3 -2', { kind: 'use-tool', tool: { kind: 'transform', steps: [{ kind: 'translate', right: 3, up: -2 }] } }],
  ['window -5 to 5', { kind: 'set-window', left: -5, right: 5 }], ['fit', { kind: 'fit' }], ['clear', { kind: 'clear' }], ['area', { kind: 'draw', text: 'area' }],
];
for (const [typed, command] of COMMANDS) {
  packageTest('WP10', `the command "${typed}"`, () => assert.deepEqual(parseCommand(typed), command));
}
