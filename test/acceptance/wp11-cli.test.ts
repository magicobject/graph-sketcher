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

packageTest('WP11', 'a window, a last tool, and a curve that starts with a minus sign', () => {
  assert.deepEqual(stateFor('x^2', 'window -5 to 5').window, { left: -5, right: 5, bottom: -5, top: 5 });
  assert.deepEqual(stateFor('x^2', 'window 2 to 6').window, { left: 2, right: 6, bottom: -2, top: 2 });
  assert.equal(stateFor('x^2', 'fit').window, null);
  assert.deepEqual(stateFor('x^2', 'area 0 to 3', 'gradient at 2').tool, { kind: 'gradient', at: 2, chord: null });
  assert.deepEqual(stateFor('-x^2', '--sketch', '2x').lines, ['-x^2', '2x']);
});

packageTest('WP11', 'the angle unit follows the level unless it is given', () => {
  assert.equal(stateFor('sin x', '--level', 'gcse').angleUnit, 'degrees');
  assert.equal(stateFor('--radians', 'sin x', '--level', 'gcse').angleUnit, 'radians');
});

packageTest('WP11', '--local and --print keep the curves', () => {
  const local = requestFromArguments(['x^2', '--local'], APP, LOCAL);
  assert.ok(local.kind === 'open' && local.url.startsWith(`${LOCAL}#`));
  assert.deepEqual(decodeState(new URL(local.url).hash).lines, ['x^2']);
  const printed = requestFromArguments(['x^2', '--print', '--local'], APP, LOCAL);
  assert.ok(printed.kind === 'print' && printed.url === local.url);
});

packageTest('WP11', 'a mistake is explained in the terminal, and nothing opens', () => {
  for (const words of [['y = 2x +'], ['--nonsense'], ['x', '--level', 'phd'], ['x', '--level'], ['clear'], ['x', 'area 0 - 3'], ['x', 'gradient at 1e3'], Array.from({ length: 7 }, () => 'x'), [`x${'+x'.repeat(100)}`]]) {
    const request = requestFromArguments(words, APP, LOCAL);
    assert.ok(request.kind === 'mistake');
    assert.match(request.message, /^[A-Z].*[.?]$/s);
  }
});
