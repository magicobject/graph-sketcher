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

test('a number may have spaces inside it, and "x =" may come before a number in area and gradient', () => {
  assert.deepEqual(parseCommand('area 0 to 2 pi'), { kind: 'use-tool', tool: { kind: 'area', from: 0, to: 2 * Math.PI, strips: null, against: null } });
  assert.deepEqual(parseCommand('area x = 0 to x = ln 3'), { kind: 'use-tool', tool: { kind: 'area', from: 0, to: Math.log(3), strips: null, against: null } });
  assert.deepEqual(parseCommand('gradient at x = 2'), { kind: 'use-tool', tool: { kind: 'gradient', at: 2, chord: null } });
});

test('translate takes its two numbers with a space, or with a comma, with or without brackets', () => {
  const expected = { kind: 'use-tool', tool: { kind: 'transform', steps: [{ kind: 'translate', right: 3, up: -2 }] } };
  for (const text of ['translate 3 -2', 'translate 3, -2', 'translate 3,-2', 'translate (3, -2)', 'translate (3 -2)']) assert.deepEqual(parseCommand(text), expected, text);
});

test('a limit may run backwards for an area, which the tool then handles', () => {
  assert.deepEqual(parseCommand('area 3 to 0'), { kind: 'use-tool', tool: { kind: 'area', from: 3, to: 0, strips: null, against: null } });
});

test('a strip count is a whole number from 1 to 100, and "strip" is accepted too', () => {
  assert.deepEqual(parseCommand('area 0 to 2 with 1 strip'), { kind: 'use-tool', tool: { kind: 'area', from: 0, to: 2, strips: 1, against: null } });
  assert.deepEqual(parseCommand('area 0 to 2 with 100 strips'), { kind: 'use-tool', tool: { kind: 'area', from: 0, to: 2, strips: 100, against: null } });
  for (const text of ['area 0 to 2 with 0 strips', 'area 0 to 2 with 101 strips', 'area 0 to 2 with 2.5 strips']) {
    assert.equal(parseCommand(text).kind, 'not-understood', text);
  }
  assert.equal(parseCommand('area 0 to 2 with two strips').kind, 'not-understood');
});

test('a command word with the rest missing or unusable says how to type it', () => {
  const notUnderstood = [
    'area', 'area 0', 'area 0 to', 'area 0 to x', 'area from to 3', 'area 0 too 3', 'area 0 to 3 with strips', 'area 0 to 3 4 strips',
    'gradient', 'gradient at', 'gradient 2', 'gradient at x', 'gradient at 1/0',
    'translate', 'translate 3', 'translate 3 -2 4', 'translate a b', 'translate 2 pi 3',
    'window', 'window -5', 'window 5 to 1', 'window 2 to 2', 'window 0 to 0.00000001', 'window 0 to 200000000', 'window -5 5',
  ];
  for (const text of notUnderstood) {
    const command = parseCommand(text);
    assert.equal(command.kind, 'not-understood', text);
  }
});

test('the message for a bad area names the form to type', () => {
  assert.deepEqual(parseCommand('area 0 - 3'), { kind: 'not-understood', message: 'Type an area like this: area 0 to 3, or area 0 to 3 with 6 strips.' });
});

test('a number too big for a command is said so, and a window too wide is named as such', () => {
  for (const text of ['area 0 to 10^300', 'translate 10^300 0', 'gradient at 10^300']) {
    assert.deepEqual(parseCommand(text), { kind: 'not-understood', message: 'That number is too big for me. Use numbers from -1000000 to 1000000.' }, text);
  }
  assert.deepEqual(parseCommand('window 0 to 10^15'), { kind: 'not-understood', message: 'That window is too wide or too narrow for me.' });
});

test('a window is ordered, and its width is from 1e-7 to 1e8', () => {
  assert.deepEqual(parseCommand('window 0 to 100000000'), { kind: 'set-window', left: 0, right: 1e8 });
  assert.deepEqual(parseCommand('window 0 to 0.0000001'), { kind: 'set-window', left: 0, right: 1e-7 });
});

test('words that are not commands are drawn, even if they start with a command word', () => {
  for (const text of ['fit now', 'clear all', 'inverse please', 'y = fit', 'y = area', 'translation']) {
    assert.deepEqual(parseCommand(text), { kind: 'draw', text }, text);
  }
});

test('an enormous line is drawn back unchanged and quickly', () => {
  const text = `y = ${'x+'.repeat(50_000)}1`;
  const started = Date.now();
  assert.deepEqual(parseCommand(text), { kind: 'draw', text });
  assert.ok(Date.now() - started < 2000, 'reading a huge line took too long');
});

test('an enormous command with a command word is still answered quickly', () => {
  const text = `area 0 to ${'9'.repeat(100_000)}`;
  const started = Date.now();
  assert.equal(parseCommand(text).kind, 'not-understood');
  assert.ok(Date.now() - started < 2000, 'reading a huge command took too long');
});

test('gradient at a number has no chord', () => {
  assert.deepEqual(parseCommand('Gradient at 2'), { kind: 'use-tool', tool: { kind: 'gradient', at: 2, chord: null } });
});
