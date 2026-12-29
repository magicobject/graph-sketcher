import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCommand } from '../../src/core/command.ts';

test('words are not case sensitive and surrounding spaces do not count', () => {
  assert.deepEqual(parseCommand('  FIT  '), { kind: 'fit' });
  assert.deepEqual(parseCommand('Clear'), { kind: 'clear' });
  assert.deepEqual(parseCommand('INVERSE'), { kind: 'use-tool', tool: { kind: 'inverse', stretchAt: null } });
});

test('a curve keeps its text exactly as typed', () => {
  assert.deepEqual(parseCommand('  Y = X^2 - 4 '), { kind: 'draw', text: '  Y = X^2 - 4 ' });
});

test('numbers in commands may be constants and fractions', () => {
  assert.deepEqual(parseCommand('area from 0 to pi'), { kind: 'use-tool', tool: { kind: 'area', from: 0, to: Math.PI, strips: null, against: null } });
  assert.deepEqual(parseCommand('translate 3/2 -pi'), { kind: 'use-tool', tool: { kind: 'transform', steps: [{ kind: 'translate', right: 1.5, up: -Math.PI }] } });
  assert.deepEqual(parseCommand('window -2.5 to 0'), { kind: 'set-window', left: -2.5, right: 0 });
});

test('a limit may run backwards for an area, which the tool then handles', () => {
  assert.deepEqual(parseCommand('area 3 to 0'), { kind: 'use-tool', tool: { kind: 'area', from: 3, to: 0, strips: null, against: null } });
});

test('a strip count is a whole number from 1 to 100, and "strip" is accepted too', () => {
  assert.deepEqual(parseCommand('area 0 to 2 with 1 strip'), { kind: 'use-tool', tool: { kind: 'area', from: 0, to: 2, strips: 1, against: null } });
  assert.deepEqual(parseCommand('area 0 to 2 with 100 strips'), { kind: 'use-tool', tool: { kind: 'area', from: 0, to: 2, strips: 100, against: null } });
  for (const text of ['area 0 to 2 with 0 strips', 'area 0 to 2 with 101 strips', 'area 0 to 2 with 2.5 strips', 'area 0 to 2 with two strips']) {
    assert.deepEqual(parseCommand(text), { kind: 'draw', text }, text);
  }
});

test('a command with a word or a value missing, or a value it cannot use, is drawn as a curve', () => {
  const notCommands = [
    'area', 'area 0', 'area 0 to', 'area 0 to x', 'area from to 3', 'area 0 too 3', 'area 0 to 3 with strips', 'area 0 to 3 4 strips',
    'gradient', 'gradient at', 'gradient 2', 'gradient at x', 'translate 3', 'translate 3 -2 4', 'translate a b',
    'window -5', 'window 5 to 1', 'window 2 to 2', 'window 0 to 0.0000001', 'window 0 to 10000001','window -5 5',
    'fit now', 'clear all', 'inverse please', 'y = fit',
  ];
  for (const text of notCommands) assert.deepEqual(parseCommand(text), { kind: 'draw', text }, text);
});

test('a numbered value that is not finite is drawn, not turned into a command', () => {
  assert.deepEqual(parseCommand('gradient at 1/0'), { kind: 'draw', text: 'gradient at 1/0' });
});

test('an enormous line is drawn back unchanged and quickly', () => {
  const text = `y = ${'x+'.repeat(50_000)}1`;
  const started = Date.now();
  assert.deepEqual(parseCommand(text), { kind: 'draw', text });
  assert.ok(Date.now() - started < 2000, 'reading a huge line took too long');
});

test('gradient at a number has no chord', () => {
  assert.deepEqual(parseCommand('Gradient at 2'), { kind: 'use-tool', tool: { kind: 'gradient', at: 2, chord: null } });
});
