import assert from 'node:assert/strict';
import { requestFromArguments } from '../../cli/address.ts';
import { decodeState } from '../../src/core/link.ts';
import { packageTest } from '../support/package-test.ts';

const APP = 'https://example.test/graph-sketcher/';
const LOCAL = 'file:///C:/graph-sketcher/dist/index.html';
const stateFor = (...words: string[]) => {
  const request = requestFromArguments(words, APP, LOCAL);
  assert.ok(request.kind === 'open', words.join(' '));
  assert.ok(request.url.startsWith(`${APP}#`));
  return decodeState(new URL(request.url).hash);
};

packageTest('WP11', 'curves and a tool', () => {
  const state = stateFor('y = x^2 - 4', 'y = x', 'area 0 to 3');
  assert.deepEqual(state.lines, ['y = x^2 - 4', 'y = x']);
  assert.deepEqual(state.tool, { kind: 'area', from: 0, to: 3, strips: null, against: null });
});

packageTest('WP11', 'options', () => {
  assert.equal(stateFor('--degrees', 'sin x').angleUnit, 'degrees');
  assert.equal(stateFor('sin x', '--level', 'further').level, 'further');
  assert.equal(stateFor('x^2', '--sketch').sketchStyle, true);
  assert.equal(requestFromArguments(['x', '--print'], APP, LOCAL).kind, 'print');
  assert.equal(requestFromArguments(['--help'], APP, LOCAL).kind, 'help');
  assert.deepEqual(requestFromArguments([], APP, LOCAL), { kind: 'open', url: APP });
  assert.deepEqual(requestFromArguments(['--local'], APP, LOCAL), { kind: 'open', url: LOCAL });
});

packageTest('WP11', 'a mistake is explained in the terminal, and nothing opens', () => {
  for (const words of [['y = 2x +'], ['--nonsense'], ['x', '--level', 'phd']]) {
    const request = requestFromArguments(words, APP, LOCAL);
    assert.ok(request.kind === 'mistake');
    assert.match(request.message, /^[A-Z].*[.?]$/s);
  }
});
