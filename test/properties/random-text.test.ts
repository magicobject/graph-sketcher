// Test plan section 3, property 9: any random text, and any random link, is dealt with without throwing, in under 50
// milliseconds.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCommand } from '../../src/core/command.ts';
import { compile } from '../../src/core/evaluate.ts';
import { toPlainText } from '../../src/core/format.ts';
import { decodeState, encodeState } from '../../src/core/link.ts';
import { constantValue, parseStatement } from '../../src/core/parse.ts';
import { CASE_COUNT, makeCase } from './generator.ts';
import { randomFor, SEED, type Random } from './random.ts';
import { assertOnlyKnownFaults, type Failure } from './support.ts';

const MOST_MS = 50;

const PIECES = [
  'x', 'y', 't', 'r', 'theta', 'e', 'pi', 'a', 'k', 'f', 'g', 'sin', 'cos', 'tan', 'sec', 'cosec', 'cot', 'sinh', 'arcsin', 'artanh', 'ln', 'log', 'sqrt',
  'cbrt', 'abs', 'exp', 'for', 'area', 'gradient', 'translate', 'window', 'fit', 'clear', 'inverse', 'to', 'from', 'at', 'with', 'strips', 'dy/dx',
  '0', '1', '2', '10', '999999999999999999999', '.5', '1.2.3', '+', '-', '*', '/', '^', '(', ')', '[', ']', '|', ',', '_', "'", '"', '=', '<', '>', '<=', '=>',
  ' ', '  ', '\u221a', '\u221b', '\u03c0', '\u03b8', '\u00b2', '\u207b', '\u00b9', '\u2264', '\u00d7', '\u00f7', '\u2212', '\u2033', '%', '&', '#', '\\',
  '\u0000', '\n', '\u202e', '\ud800', '\u{1f600}', '\u0130', '__proto__', 'constructor', 'toString', 'Infinity', 'NaN', '1e9999',
];

const run = (random: Random, pieces: readonly string[], mostPieces: number): string => Array.from({ length: 1 + random.below(mostPieces) }, () => random.pick(pieces)).join('');

const anyCharacters = (random: Random, length: number): string =>
  Array.from({ length }, () => String.fromCodePoint(random.below(random.chance(0.7) ? 128 : 0x11000))).join('');

/** A line a student could type, then damaged: cut short, doubled, or with something dropped in. */
function damagedLine(random: Random, index: number): string {
  const one = makeCase(random.below(CASE_COUNT));
  const line = `${random.pick(['', '', '', 'y = ', 'y = ', 'r = ', 'x = ', 'f(x) = ', 'y > '])}${toPlainText(one.expr)}${random.pick(['', '', '', '', ' for 0 < x < 3', ' = y', ', 2'])}`;
  if (random.chance(0.4)) return line;
  const at = random.below(line.length + 1);
  switch (random.below(4)) {
    case 0: return line.slice(0, at);
    case 1: return line.slice(0, at) + random.pick(PIECES) + line.slice(at);
    case 2: return line.slice(0, at) + line.slice(at + 1 + random.below(3));
    default: return line + line;
  }
}

/** Long, deep or repetitive: what could make a parser slow. */
function hostileText(random: Random): string {
  const unit = random.pick(['(', '|', '|x', 'x|', '-', '^2', 'x^', '2^', 'sin ', 'ln ', '\u221a', 'sin(', 'f(', "f'", 'e^', '1/', 'x ', '1', 'for ', '=', ',', '\u00b2', 'log_', '((x)', '|x|+', 'a sin', 'sin^-1 ']);
  const count = random.pick([10, 30, 59, 60, 61, 100, 199, 200, 201, 1000, 20000]);
  return random.pick(['', 'y = ', 'area ', 'window ']) + unit.repeat(count) + random.pick(['', 'x', ')', ' to 2', '1']);
}

function textFor(index: number): string {
  const random = randomFor('text', index);
  switch (index % 5) {
    case 0: return anyCharacters(random, random.below(random.chance(0.05) ? 5000 : 60));
    case 1: return run(random, PIECES, 30);
    case 2: return hostileText(random);
    default: return damagedLine(random, index);
  }
}

// ---------- Links ----------

const NAMES = ['v', 'level', 'unit', 'line', 'selected', 'a', 'k', 'q', 'tool', 'step', 'at', 'chord', 'from', 'to', 'strips', 'against', 'window', 'range', 'sketch', 'negr', '__proto__', 'constructor', '', '%', '%6c%69ne'];
const VALUES = [
  '1', '2', '0', '-1', '5', '6', '1e6', '1e7', '1e999', '-0', 'NaN', 'Infinity', '0x10', '', ' ', 'gcse', 'further', 'deg', 'rad', 'explore', 'transform', 'inverse', 'gradient', 'area',
  'move,3,-2', 'move,1e999,0', 'move,,', 'sx,0.5', 'sy,0', 'sx,-1000', 'rx', 'ry', 'modout', 'modin', 'recip', 'recip,1', '-10,10,-8,8', 'k,0,5', 'n,1,8,1', 'a,0,1,0.1', 'a,-5,5', 'q,1e6,0', 'b,0,1,0', 'b,-1e6,1e6,1e-9', 'a,,', 'k,-0,1e-6', '10,-10,1,2', '0,1e-9,0,1', '1,2,3', 'x^2 - 4', 'y=sin x', '%', '%zz', '%E0%A4%A', '%00', '%e2%80%ae',
];

function linkFor(index: number): string {
  const random = randomFor('link', index);
  if (index % 10 === 0) return anyCharacters(random, random.below(300));
  if (index % 97 === 0) return `v=1&${'line=x&step=rx&'.repeat(random.pick([100, 1000, 1300, 3000]))}`;
  const value = (): string => {
    if (random.chance(0.6)) return random.pick(VALUES);
    if (random.chance(0.5)) return run(random, PIECES, 12);
    return random.chance(0.9) ? String(random.between(-20, 20)) : random.pick(['9', '(', 'a', '|']).repeat(random.pick([200, 5000, 19000]));
  };
  const pairs = Array.from({ length: random.below(16) }, () => `${random.pick(NAMES)}=${value()}`);
  const tool = random.chance(0.6) ? [`tool=${random.pick(['transform', 'inverse', 'gradient', 'area'])}`, `from=${value()}`, `to=${value()}`, `at=${value()}`, 'step=move,1,2'] : [];
  return `${random.pick(['', '#'])}${random.chance(0.9) ? 'v=1&' : ''}${[...tool, ...pairs].join('&')}`;
}

/**
 * How long one input takes. A slow first time is measured again and the quickest kept: the other tests run beside this
 * one, and a pause for tidying memory is not the input's doing.
 */
function quickestMs(work: () => void): number {
  let quickest = Infinity;
  for (let attempt = 0; attempt < 4 && quickest >= MOST_MS; attempt += 1) {
    const started = performance.now();
    work();
    quickest = Math.min(quickest, performance.now() - started);
  }
  if (quickest === Infinity) throw new Error('not timed');
  return quickest;
}

function attempt(failures: Failure[], kind: string, index: number, input: string, work: () => void): number {
  const fail = (what: string): void => {
    const shown = input.length > 300 ? `${input.slice(0, 300)}... (${input.length} characters)` : input;
    failures.push({ input, message: `PROPERTY_SEED=${SEED} ${kind} ${index} ${what}\n  ${JSON.stringify(shown)}` });
  };
  try {
    const ms = quickestMs(work);
    if (ms >= MOST_MS) fail(`took ${Math.round(ms)} ms`);
    return ms;
  } catch (error) {
    fail(`threw ${String(error)}`);
    return 0;
  }
}

test('property 9: any random text is dealt with without throwing, in under 50 ms (2,000 texts)', (context) => {
  const failures: Failure[] = [];
  let understoodCount = 0;
  let refusedCount = 0;
  let commandCount = 0;
  let slowestMs = 0;
  for (let index = 0; index < CASE_COUNT; index += 1) {
    const text = textFor(index);
    const ms = attempt(failures, 'text', index, text, () => {
      const result = parseStatement(text);
      const command = parseCommand(text);
      constantValue(text);
      if (command.kind !== 'draw') commandCount += 1;
      if (!result.ok) {
        refusedCount += 1;
        assert.ok(result.message.length > 0 && result.range.start >= 0 && result.range.end >= result.range.start, `refused with no reason or place: ${JSON.stringify(result)}`);
        return;
      }
      understoodCount += 1;
      // What was read must be usable too.
      const { statement } = result;
      if (statement.kind === 'cartesian' || statement.kind === 'polar' || statement.kind === 'sideways') {
        toPlainText(statement.body);
        compile(statement.body, 'x', {})(1);
      }
    });
    slowestMs = Math.max(slowestMs, ms);
  }
  context.diagnostic(`understood ${understoodCount}, refused ${refusedCount}, commands ${commandCount}, slowest ${slowestMs.toFixed(1)} ms`);
  assertOnlyKnownFaults(failures);
  assert.ok(understoodCount >= 300, `only ${understoodCount} understood`);
  assert.ok(refusedCount >= 700, `only ${refusedCount} refused`);
  assert.ok(commandCount >= 30, `only ${commandCount} commands`);
});

test('property 9: any random link is dealt with without throwing, in under 50 ms (2,000 links)', (context) => {
  const failures: Failure[] = [];
  let withLinesCount = 0;
  let withToolCount = 0;
  let slowestMs = 0;
  for (let index = 0; index < CASE_COUNT; index += 1) {
    const link = linkFor(index);
    const ms = attempt(failures, 'link', index, link, () => {
      const state = decodeState(link);
      assert.deepEqual(decodeState(encodeState(state)).sliderRanges, state.sliderRanges);
      if (state.lines.length > 0) withLinesCount += 1;
      if (state.tool.kind !== 'explore') withToolCount += 1;
      // The lines of a link are read next, as the app would.
      for (const line of state.lines) parseStatement(line);
    });
    slowestMs = Math.max(slowestMs, ms);
  }
  context.diagnostic(`with lines ${withLinesCount}, with a tool ${withToolCount}, slowest ${slowestMs.toFixed(1)} ms`);
  assertOnlyKnownFaults(failures);
  assert.ok(withLinesCount >= 400, `only ${withLinesCount} links had lines`);
  assert.ok(withToolCount >= 400, `only ${withToolCount} links had a tool`);
});
