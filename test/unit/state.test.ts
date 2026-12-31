// The one state and its undo history (spec 3, C2 and spec 5.1), tested without a page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Action } from '../../src/app/actions.ts';
import { abandonGroup, closeGroup, HISTORY_DEPTH, record, redo, startHistory, undo, type History } from '../../src/app/history.ts';
import { FIRST_GRAPH } from '../../src/app/levels.ts';
import { firstVisitState, isFirstGraph, update } from '../../src/app/state.ts';
import { decodeState, encodeState } from '../../src/core/link.ts';
import type { AppState } from '../../src/core/types.ts';

const start = firstVisitState();
const after = (...actions: readonly Action[]): AppState => actions.reduce(update, start);

test('a first visit is A-level with its graph already there, in radians', () => {
  assert.equal(start.level, 'a-level');
  assert.equal(start.angleUnit, 'radians');
  assert.deepEqual(start.lines, ['y = x^2 - 4']);
  assert.ok(isFirstGraph(start));
});

test('changing level changes the first graph and the angle unit, but not a curve of the student', () => {
  const gcse = after({ kind: 'set-level', level: 'gcse' });
  assert.deepEqual([gcse.lines, gcse.angleUnit], [[FIRST_GRAPH.gcse], 'degrees']);
  const typed = after({ kind: 'edit-line', line: 0, text: 'x^3' }, { kind: 'set-level', level: 'further' });
  assert.deepEqual(typed.lines, ['x^3']);
});

test('lines: edit, add up to six, remove keeps the selection sensible', () => {
  let state = start;
  for (let count = 0; count < 10; count += 1) state = update(state, { kind: 'add-line', text: `x + ${count}` });
  assert.equal(state.lines.length, 6);
  assert.equal(state.selectedLine, 5);
  state = update(state, { kind: 'remove-line', line: 0 });
  assert.equal(state.selectedLine, 4);
  state = update(state, { kind: 'remove-line', line: 4 });
  assert.equal(state.selectedLine, 3);
  assert.equal(update(state, { kind: 'remove-line', line: 9 }), state);
  assert.equal(update(state, { kind: 'edit-line', line: 9, text: 'x' }), state);
  assert.equal(update(state, { kind: 'select-line', line: -1 }), state);
});

test('a line is cut to 200 characters without cutting a character in half', () => {
  const state = after({ kind: 'edit-line', line: 0, text: '\u{1d465}'.repeat(300) });
  assert.equal(Array.from(state.lines[0] ?? '').length, 200);
});

test('the area tool follows its other curve when an earlier one is removed', () => {
  const area = { ...start, lines: ['x', 'x^2', 'x^3'], tool: { kind: 'area', from: 0, to: 1, strips: null, against: 2 } } as const;
  assert.deepEqual(update(area, { kind: 'remove-line', line: 1 }).tool, { ...area.tool, against: 1 });
  assert.deepEqual(update(area, { kind: 'remove-line', line: 2 }).tool, { ...area.tool, against: null });
});

test('actions that change nothing give the same object', () => {
  const actions: readonly Action[] = [
    { kind: 'edit-line', line: 0, text: 'y = x^2 - 4' }, { kind: 'select-line', line: 0 }, { kind: 'set-level', level: 'a-level' },
    { kind: 'set-angle-unit', unit: 'radians' }, { kind: 'set-window', window: null }, { kind: 'set-sketch-style', isOn: false },
    { kind: 'set-hides-negative-r', isOn: false }, { kind: 'set-parameter', name: 'a', value: Number.NaN },
  ];
  for (const action of actions) assert.equal(update(start, action), start, action.kind);
});

test('a window that a link could not hold is refused', () => {
  for (const shown of [{ left: 1, right: 1, bottom: 0, top: 1 }, { left: 0, right: Number.POSITIVE_INFINITY, bottom: 0, top: 1 }, { left: 0, right: 1e9, bottom: 0, top: 1 }]) {
    assert.equal(update(start, { kind: 'set-window', window: shown }), start);
  }
});

test('every state the actions make survives a link', () => {
  const state = after(
    { kind: 'add-line', text: 'a x + b' }, { kind: 'set-parameter', name: 'a', value: 2 }, { kind: 'set-sketch-style', isOn: true },
    { kind: 'set-window', window: { left: -3, right: 3, bottom: -1, top: 8 } }, { kind: 'set-angle-unit', unit: 'degrees' },
  );
  assert.deepEqual(decodeState(encodeState(state)), state);
});

test('clear removes everything and can be undone', () => {
  const history = record(startHistory(start), { kind: 'clear' });
  assert.deepEqual(history.present.lines, []);
  assert.deepEqual(undo(history).present, start);
});

const edit = (history: History, text: string, group: string | null): History => record(history, { kind: 'edit-line', line: 0, text }, group);

test('a group of actions is one undo step, until it is closed', () => {
  let history = startHistory(start);
  for (const text of ['x', 'x^', 'x^3']) history = edit(history, text, 'typing');
  assert.equal(history.past.length, 1);
  history = edit(closeGroup(history), 'x^4', 'typing');
  assert.equal(history.past.length, 2);
  history = undo(history);
  assert.equal(history.present.lines[0], 'x^3');
  history = undo(history);
  assert.equal(history.present, start);
  assert.equal(undo(history), history);
  assert.equal(redo(redo(history)).present.lines[0], 'x^4');
});

test('a new change drops what could be redone, and choosing a curve is not a step', () => {
  let history = undo(edit(startHistory(start), 'x', null));
  history = edit(history, 'x^5', null);
  assert.equal(redo(history), history);
  const two = record(history, { kind: 'add-line', text: 'x' });
  const chosen = record(two, { kind: 'select-line', line: 0 });
  assert.equal(chosen.past.length, two.past.length);
  assert.equal(chosen.present.selectedLine, 0);
});

test(`history is ${HISTORY_DEPTH} deep`, () => {
  let history = startHistory(start);
  for (let count = 0; count < HISTORY_DEPTH + 20; count += 1) history = edit(history, `x + ${count}`, null);
  let steps = 0;
  while (history.past.length > 0) {
    history = undo(history);
    steps += 1;
  }
  assert.equal(steps, HISTORY_DEPTH);
  assert.equal(history.present.lines[0], 'x + 19');
});

test('a typed command leaves no trace of its typing', () => {
  const history = edit(edit(startHistory(start), 'f', 'typing'), 'fi', 'typing');
  const taken = abandonGroup(history);
  assert.equal(taken.present, start);
  assert.equal(taken.past.length, 0);
  assert.equal(abandonGroup(startHistory(start)).present, start);
});
