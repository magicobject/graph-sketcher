// What the first review of the interface found, one test for each fault: the window that fits, the dot on the curve,
// how numbers are written, the words, and typing, playing and undo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIRST_GRAPH } from '../../src/app/levels.ts';
import { firstVisitState } from '../../src/app/state.ts';
import { parseCommand } from '../../src/core/command.ts';
import { compile } from '../../src/core/evaluate.ts';
import { parseStatement } from '../../src/core/parse.ts';
import type { AngleUnit, ParameterValues, Viewport } from '../../src/core/types.ts';
import { findAllFeatures, searchForFeatures, type FeatureSet } from '../../src/draw/features.ts';
import { fittedView } from '../../src/draw/fit.ts';
import { isInView, whyNothingDrawn } from '../../src/draw/nothing.ts';
import { shown, writeTyped } from '../../src/draw/numbers.ts';
import { prepareLines, type PreparedLine } from '../../src/draw/prepare.ts';
import { createMemory } from '../../src/draw/remember.ts';
import { meetingPlaces, scan } from '../../src/draw/scan.ts';
import { buildScene } from '../../src/draw/scene.ts';
import { fittedClearOfButtons } from '../../src/draw/strips.ts';
import { nearestValue, pointAt, snapToStep, traceReading, traceStep, traceStepped, traceStops } from '../../src/draw/trace.ts';
import { briefWords, equationOf, factGroups, textVersion } from '../../src/draw/words.ts';
import { Session } from '../../src/ui/session.ts';
import { COMMAND_WORDS, isCommand, mayBecomeCommand } from '../../src/ui/typing.ts';

type Ready = Extract<PreparedLine, { status: 'ready' }>;
const SIZE = { widthPx: 900, heightPx: 700 };
const WIDE: Viewport = { left: -10, right: 10, bottom: -10, top: 10, ...SIZE };

function ready(text: string, parameters: ParameterValues = {}, unit: AngleUnit = 'radians'): Ready {
  const [line] = prepareLines([text], unit, parameters);
  if (line?.status !== 'ready') throw new Error(`${text} should be read`);
  return line;
}

const close = (actual: number, expected: number, allowed: number, message: string): void =>
  assert.ok(Math.abs(actual - expected) <= allowed, `${message}: ${actual} should be about ${expected}`);

// ---------- The quick look along a curve ----------

test('a quick look finds each place a curve shoots off, once', () => {
  const polesOf = (text: string): readonly number[] => {
    const { drawable } = ready(text);
    assert.ok(drawable.kind === 'cartesian');
    return scan(compile(drawable.expr, 'x', {}), -6, 6).poles.map((pole) => Math.round(pole * 1e4) / 1e4 + 0);
  };
  assert.deepEqual(polesOf('1/(x - 1) + 2'), [1]);
  assert.deepEqual(polesOf('(x^2 - 1)/(x - 2)'), [2]);
  assert.deepEqual(polesOf('1/(x^2 - 4)'), [-2, 2]);
  assert.deepEqual(polesOf('tan x'), [-4.7124, -1.5708, 1.5708, 4.7124]);
  assert.deepEqual(polesOf('x^3 - 4x'), []);
  assert.deepEqual(polesOf('sqrt(9 - x^2)'), []);
});

test('two curves that shoot off together do not meet up there', () => {
  const look = (text: string): ReturnType<typeof scan> => {
    const { drawable } = ready(text);
    assert.ok(drawable.kind === 'cartesian');
    return scan(compile(drawable.expr, 'x', {}), -10, 10);
  };
  const meetings = (first: string, second: string): readonly number[] => meetingPlaces(look(first), look(second), -10, 10).map(({ y }) => y);
  assert.deepEqual(meetings('1/cos x', 'tan x'), [], 'they would need sin x = 1, where neither has a value');
  assert.deepEqual(meetings('1/sin x', '1/tan x'), []);
  assert.deepEqual(meetings('1/x', '2/x'), []);
  assert.equal(meetings('1/cos x', '2').length, 6);
});

// ---------- Fit (spec 3, E9) ----------

interface Expected {
  readonly text: string;
  readonly unit?: AngleUnit;
  /** Points that must be inside the window. */
  readonly shows: readonly (readonly [number, number])[];
  /** The window may be no wider or higher than this. */
  readonly within: readonly [number, number];
  readonly parameters?: ParameterValues;
}

const PI = Math.PI;
const EXPECTED_FITS: readonly Expected[] = [
  { text: 'x^2 - 4', shows: [[-2, 0], [2, 0], [0, -4]], within: [12, 14] },
  { text: 'x^2 - 400', shows: [[-20, 0], [20, 0], [0, -400]], within: [60, 600] },
  { text: 'x + 30', shows: [[-30, 0], [0, 30]], within: [45, 45] },
  { text: '100 - 5x', shows: [[20, 0], [0, 100]], within: [30, 150] },
  { text: '2x + 1', shows: [[-0.5, 0], [0, 1]], within: [12, 12] },
  { text: '3', shows: [[0, 3], [0, 0]], within: [12, 12] },
  { text: 'x^3 - 12x', shows: [[-2, 16], [2, -16]], within: [12, 50] },
  { text: 'x^4 - 10x^2 + 9', shows: [[-3, 0], [3, 0], [0, 9], [Math.sqrt(5), -16]], within: [12, 40] },
  { text: '20 + 15x - 5x^2', shows: [[-1, 0], [4, 0], [1.5, 31.25]], within: [12, 45] },
  { text: '2^x', shows: [[0, 1], [0, 0]], within: [12, 12] },
  { text: 'e^x', shows: [[0, 1], [0, 0]], within: [12, 12] },
  { text: 'e^(-x)', shows: [[0, 1], [0, 0]], within: [12, 12] },
  { text: 'e^x - 2', shows: [[Math.LN2, 0], [0, -1], [0, -2]], within: [12, 12] },
  { text: 'ln x', shows: [[1, 0], [0, 0]], within: [12, 12] },
  { text: 'ln(x - 50)', shows: [[51, 0], [50, 0], [0, 0]], within: [70, 12] },
  { text: '1/x', shows: [[0, 0], [1, 1]], within: [12, 12] },
  { text: '1/(x - 1) + 2', shows: [[0.5, 0], [0, 1], [1, 2]], within: [12, 12] },
  { text: '1/(x - 15)', shows: [[15, 0], [0, 0]], within: [25, 12] },
  { text: '1/(x^2 - 4)', shows: [[-2, 0], [2, 0], [0, -0.25]], within: [12, 12] },
  { text: '(x^2 - 1)/(x - 2)', shows: [[2 + Math.sqrt(3), 7.46], [2 - Math.sqrt(3), 0.54], [-1, 0]], within: [14, 14] },
  { text: 'sin x', shows: [[-2 * PI, 0], [2 * PI, 0], [PI / 2, 1]], within: [18, 3] },
  { text: '3sin(2x) + 10', shows: [[-2 * PI, 10], [2 * PI, 10], [PI / 4, 13]], within: [20, 20] },
  { text: 'tan x', shows: [[-2 * PI, 0], [2 * PI, 0], [PI / 4, 1]], within: [18, 12] },
  { text: 'sin x', unit: 'degrees', shows: [[0, 0], [360, 0], [90, 1]], within: [550, 3] },
  { text: 'tan x', unit: 'degrees', shows: [[0, 0], [360, 0]], within: [550, 12] },
  { text: 'sin^-1 x', unit: 'degrees', shows: [[1, 90], [-1, -90]], within: [6, 260] },
  { text: 'cos^-1 x', unit: 'degrees', shows: [[1, 0], [-1, 180]], within: [6, 260] },
  { text: 'tan^-1 x', unit: 'degrees', shows: [[0, 0], [0, 89], [0, -89]], within: [12, 260] },
  { text: 'sqrt(x)', shows: [[0, 0], [4, 2]], within: [12, 12] },
  { text: 'sqrt(x - 20)', shows: [[20, 0], [0, 0]], within: [30, 12] },
  { text: 'sqrt(25 - x^2)', shows: [[-5, 0], [5, 0], [0, 5]], within: [14, 12] },
  { text: '|2x - 3|', shows: [[1.5, 0], [0, 3]], within: [12, 12] },
  { text: 'tanh x', shows: [[0, 1], [0, -1]], within: [12, 4] },
  { text: 'e^(-x^2)', shows: [[0, 1], [0, 0]], within: [12, 3] },
  { text: 'x + 1/x', shows: [[1, 2], [-1, -2]], within: [12, 12] },
  { text: 'x^2 for 20 <= x <= 30', shows: [[20, 400], [30, 900]], within: [15, 1300] },
  { text: 'x^2 for 0 <= x <= 1.2345', shows: [[0, 0], [1.2345, 1.52]], within: [2, 2.5] },
  { text: 'e^(-x) sin x for 0 <= x <= 2pi', shows: [[0, 0], [2 * PI, 0], [PI / 4, 0.322]], within: [9, 0.6] },
  { text: 'x^2 + y^2 = 9', shows: [[-3, 3], [3, -3]], within: [27, 21] },
  { text: 'x^2 + y^2 = 400', shows: [[-20, 20], [20, -20]], within: [65, 50] },
  { text: 'x = y^2', shows: [[0, 0], [4, 2], [4, -2]], within: [21, 21] },
  { text: 'x = sin y', shows: [[1, PI / 2], [-1, -PI / 2]], within: [4, 20] },
  { text: 'x = sin y', unit: 'degrees', shows: [[1, 90], [0, 360]], within: [4, 550] },
  { text: 'r = 1 + cos \u03b8', shows: [[2, 0], [0, 1], [0, -1]], within: [5, 4] },
  { text: 'r = 2/cos \u03b8', shows: [[2, 5], [2, -5]], within: [40, 30] },
  { text: 'r = tan \u03b8', shows: [[1, 5], [-1, -5]], within: [40, 30] },
  { text: 'r = 1/(1 + cos \u03b8)', shows: [[0.5, 0], [0, 1], [-4, 3]], within: [30, 24] },
  { text: '(t, t^2)', shows: [[0, 0], [2, 4], [-2, 4]], within: [15, 15] },
  { text: '(t^2, 2t)', shows: [[0, 0], [4, 4], [4, -4]], within: [25, 20] },
  { text: '(3cos t, 2sin t)', shows: [[3, 0], [0, 2], [-3, -2]], within: [10, 8] },
  { text: '(t, sin t)', unit: 'degrees', shows: [[90, 1], [270, -1]], within: [550, 4] },
  { text: 'y < x + 1', shows: [[-1, 0], [0, 1]], within: [30, 21] },
];

function checkFits(expected: readonly Expected[], size = SIZE): void {
  for (const { text, unit = 'radians', shows, within: [mostAcross, mostUp], parameters = {} } of expected) {
    const view = fittedView(prepareLines(text.split(' and '), unit, parameters), parameters, unit, size);
    const words = `${text} in ${unit}: x ${view.left} to ${view.right}, y ${view.bottom} to ${view.top}`;
    for (const [x, y] of shows) assert.ok(x >= view.left && x <= view.right && y >= view.bottom && y <= view.top, `(${x}, ${y}) is out of view. ${words}`);
    assert.ok(view.right - view.left <= mostAcross, `too wide. ${words}`);
    assert.ok(view.top - view.bottom <= mostUp, `too high. ${words}`);
  }
}

test('E9 fit shows what matters of some fifty ordinary curves, and not much more', () => {
  assert.ok(EXPECTED_FITS.length >= 40);
  checkFits(EXPECTED_FITS);
});

test('E9 the rise beside an asymptote does not count: trig over trig opens a few units high', () => {
  for (const unit of ['radians', 'degrees'] as const) {
    const right = unit === 'radians' ? PI / 2 : 90;
    const across = unit === 'radians' ? 20 : 550;
    const trig: readonly Expected[] = [
      { text: '1/cos x', shows: [[0, 1], [2 * right, -1], [0, 3]], within: [across, 12] },
      { text: '1/sin x', shows: [[right, 1], [3 * right, -1], [right, 3]], within: [across, 12] },
      { text: 'sin x/cos x', shows: [[right / 2, 1], [2 * right, 0], [right, 3]], within: [across, 12] },
      { text: 'cos x/sin x', shows: [[right / 2, 1], [right, 0], [right, -3]], within: [across, 12] },
      { text: '1/tan x', shows: [[right / 2, 1], [right, 0], [right, -3]], within: [across, 12] },
      { text: '1/cos^2 x', shows: [[0, 1], [2 * right, 1], [0, 3]], within: [across, 12] },
      { text: '1/(3x + 1)', shows: [[-1 / 3, 0], [0, 1]], within: [12, 12] },
      { text: 'tan x and sin x', shows: [[right, 1], [2 * right, 0]], within: [unit === 'radians' ? 27 : 550, 12] },
      { text: '1/cos x and 2', shows: [[0, 1], [(2 * right) / 3, 2], [2 * right, -1]], within: [unit === 'radians' ? 25 : 550, 12] },
      { text: 'tan x and 1/sin x and cos 3x', shows: [[0, 1], [right, 1], [3 * right, -1]], within: [unit === 'radians' ? 27 : 550, 14] },
    ];
    checkFits(trig.map((expected) => ({ ...expected, unit })));
  }
  // It meets y = x once on each branch.
  checkFits([{ text: 'tan x and x', shows: [[4.493, 4.493], [-7.725, -7.725]], within: [25, 25] }, { text: 'tan x and x', unit: 'degrees', shows: [[45, 1]], within: [550, 20] }]);
});

test('E9 what is near an asymptote, but not on it, still counts', () => {
  checkFits([
    { text: '1/x - 100', shows: [[0.01, 0], [1, -99]], within: [12, 140] },
    { text: 'tan x and 50x', shows: [[1.5578, 77.89], [-1.5578, -77.89]], within: [25, 1100] },
    // It crosses so near the asymptote that both fall in one step of the quick look.
    { text: 'tan x and 100x', shows: [[1.5643, 156.4], [-1.5643, -156.4]], within: [25, 2100] },
  ]);
  // The turning point of x + 0.0004/x is at (0.02, 0.04).
  const { drawable } = ready('x + 0.0004/x');
  assert.ok(drawable.kind === 'cartesian');
  const { places } = scan(compile(drawable.expr, 'x', {}), -10, 10);
  assert.ok(places.some(({ x, y }) => Math.abs(x - 0.02) < 0.01 && y > 0.03 && y < 0.05), JSON.stringify(places));
});

test('E9 a curve that is all high up beside its asymptote opens with the curve in view', () => {
  for (const [text, atEdge] of [['100/x', 20], ['30/x', 6], ['36/x', 7.2], ['60/x', 12], ['1000/x', 200], ['200/x + 3', 43], ['1000/x^2', 40], ['120/x for x > 0', 12]] as const) {
    const edge = text.includes('for') ? 10 : 5;
    checkFits([{ text, shows: [[0, 0], [edge, atEdge], [edge / 2, atEdge * 2]], within: [14, atEdge * 9] }]);
  }
  checkFits([
    { text: '24/x', shows: [[0, 0], [5, 4.8], [3, 8]], within: [12, 30] },
    { text: '1/x + 50', shows: [[0, 0], [1, 51]], within: [12, 75] },
    { text: '100/x + 40', shows: [[-2.5, 0], [3, 73.4]], within: [12, 220] },
    { text: 'x^4 + 1/x', shows: [[-1, 0], [1, 2]], within: [12, 14] },
    // Where it meets the line is what matters, and enough of it is in view there.
    { text: '100/x and x', shows: [[10, 10], [-10, -10]], within: [27, 27] },
  ]);
});

test('E9 the window of y = ... always holds both axes', () => {
  checkFits([
    { text: 'x^2 + 20', shows: [[0, 0], [0, 20]], within: [12, 40] },
    { text: 'x^2 + 50', shows: [[0, 0], [0, 50], [4, 66]], within: [12, 100] },
    { text: '(x - 12)^2 + 1', shows: [[0, 0], [0, 145]], within: [35, 200] },
    { text: 'x^2 + 50 for 20 <= x <= 30', shows: [[20, 0], [20, 450], [30, 950]], within: [14, 1300] },
    { text: '1/(x - 15)', shows: [[0, 0], [15, 0]], within: [25, 12] },
    { text: '-(x^2) - 80', shows: [[0, 0], [0, -80], [4, -96]], within: [12, 150] },
    { text: 'sin x + 100', shows: [[0, 0], [PI / 2, 101]], within: [20, 140] },
  ]);
});

const ORDINARY = [
  '2x + 1', '100 - 5x', 'x + 30', 'x^2 - 4', 'x^2 + 6x + 5', 'x^2 - 12x + 20', 'x^2 - 400', 'x^2 + 20', 'x^2 + 50', '(x - 12)^2 + 1', '20 + 15x - 5x^2',
  'x^3 - 12x', 'x^3 - 6x^2 + 11x - 6', 'x^4 - 10x^2 + 9', '1/x', '12/x', '18/x', '24/x', '30/x', '60/x', '100/x', '1000/x', '200/x + 3', '100/x + 40',
  '1/x^2', '1000/x^2', '120/x for x > 0', '1/(x - 1) + 2', '1/(x - 15)', '1/(3x + 1)', '1/(x^2 - 4)', '100/(x^2 - 4)', '(x^2 - 1)/(x - 2)', 'x + 1/x',
  'x^3 + 1/x', 'x^4 + 1/x', '2^x', 'e^x', 'e^(-x)', 'e^x - 2', '3e^(2x) - 6', '50000(1.05)^x', 'ln x', 'ln(x + 3)', 'ln(x - 50)', 'sqrt(x)', 'sqrt(x - 20)',
  'sqrt(25 - x^2)', '|2x - 3|', '|x^2 - 4|', 'sinh x', 'cosh x', 'tanh x', '1/cosh x', '1/sinh x', 'x e^(-x)', 'e^(-x^2)', 'x^2 for 20 <= x <= 30',
  '100/x and x', '1/x and x^2', 'x^2 and x + 56', 'x^2 - 4 and x + 2', 'e^x and ln x', 'x^2 and 2^x', 'e^x and 3 - x', 'ln x and 1/x', 'x^3 - x and 1/x',
];
const ORDINARY_TRIG = [
  'sin x', 'cos x', 'tan x', '3sin(2x) + 10', '2cos x + 1', 'sin x + cos x', '1/cos x', '1/sin x', 'sin x/cos x', 'cos x/sin x', '1/tan x', '1/cos^2 x', '100tan x',
  'tan 2x', 'x sin x', 'sin^2 x', 'sin^-1 x', 'cos^-1 x', 'tan x and sin x', '1/cos x and 2', 'tan x and 1/sin x and cos 3x', 'sin x and cos x',
];

test('E9 at three widths no ordinary curve opens blank or squashed flat, and both axes are there', () => {
  const COLUMNS = 400;
  for (const [unit, texts] of [['radians', [...ORDINARY, ...ORDINARY_TRIG]], ['degrees', ORDINARY_TRIG]] as const) {
    for (const size of [{ widthPx: 320, heightPx: 371 }, { widthPx: 390, heightPx: 490 }, { widthPx: 1200, heightPx: 760 }]) {
      for (const text of texts) {
        const lines = text.split(' and ').map((line) => ready(line, {}, unit));
        const { left, right, bottom, top } = fittedClearOfButtons(size, (clear) => fittedView(lines, {}, unit, clear));
        const words = `${text} in ${unit} at ${size.widthPx}: x ${left} to ${right}, y ${bottom} to ${top}`;
        assert.ok(bottom <= 0 && top >= 0 && right >= 0 && (left <= 0 || text.includes('for')), `an axis is missing. ${words}`);
        for (const { drawable } of lines) {
          assert.ok(drawable.kind === 'cartesian');
          const curve = compile(drawable.expr, 'x', {});
          const seen = Array.from({ length: COLUMNS }, (_, index) => curve(left + ((right - left) * (index + 0.5)) / COLUMNS)).filter((y) => y >= bottom && y <= top);
          assert.ok(seen.length >= 0.1 * COLUMNS, `nearly blank. ${words}`);
          assert.ok(Math.max(...seen) - Math.min(...seen) >= 0.12 * (top - bottom) || text.endsWith(' and 2'), `squashed flat. ${words}`);
        }
      }
    }
  }
});

test('E9 trig in radians is one turn on a graph under 480 px wide', () => {
  const widthOf = (text: string, unit: AngleUnit, widthPx: number): readonly [number, number] => {
    const { left, right } = fittedView(prepareLines(text.split(' and '), unit, {}), {}, unit, { widthPx, heightPx: 400 });
    return [left, right];
  };
  for (const text of ['sin x', 'tan x', '1/cos x', 'sin x and cos x']) {
    const [left, right] = widthOf(text, 'radians', 479);
    assert.ok(left <= -PI && right >= PI && right - left <= 9, `${text}: ${left} to ${right}`);
    const [wideLeft, wideRight] = widthOf(text, 'radians', 480);
    assert.ok(wideLeft <= -2 * PI && wideRight >= 2 * PI, `${text}: ${wideLeft} to ${wideRight}`);
  }
  assert.deepEqual(widthOf('sin x', 'degrees', 320), widthOf('sin x', 'degrees', 1200));
  assert.deepEqual(widthOf('x^2 - 4', 'radians', 320), widthOf('x^2 - 4', 'radians', 1200));
  const [from, to] = widthOf('sin x for 0 <= x <= 2pi', 'radians', 320);
  assert.ok(from <= 0 && to >= 2 * PI, 'a typed domain is kept');
});

test('E9 a circle that runs past -10 to 10 is shown whole, and a curve without end is not chased', () => {
  checkFits([
    { text: '(x - 5)^2 + (y - 12)^2 = 169', shows: [[-8, 12], [18, 12], [5, 25], [5, -1], [0, 0]], within: [65, 50] },
    { text: '(x - 15)^2 + (y - 15)^2 = 49', shows: [[8, 15], [22, 15], [15, 8], [15, 22], [0, 0]], within: [45, 35] },
    { text: '(x - 20)^2 + (y + 30)^2 = 25', shows: [[25, -30], [15, -30], [20, -35], [0, 0]], within: [65, 50] },
    { text: 'x y = 100', shows: [[10, 10], [-10, -10]], within: [55, 42] },
    { text: 'x y = 1', shows: [[1, 1]], within: [27, 21] },
    { text: 'x^2 - y^2 = 4', shows: [[2, 0], [-2, 0]], within: [27, 21] },
    { text: 'y^2 = x^3 - 25x', shows: [[-5, 0], [5, 0]], within: [27, 21] },
  ]);
});

test('E9 a typed domain is the x range, and meetings between -10 and 10 are in view', () => {
  const domain = fittedView(prepareLines(['x^2 for 20 <= x <= 30'], 'radians', {}), {}, 'radians', SIZE);
  close(domain.left, 18.5, 1e-9, 'left');
  close(domain.right, 31.5, 1e-9, 'right');
  const met = fittedView(prepareLines(['x^2', 'x + 56'], 'radians', {}), {}, 'radians', SIZE);
  assert.ok(met.left < -7 && met.right > 8 && met.top > 64, JSON.stringify(met));
});

test('E9 regions, circles and polar curves have equal scales', () => {
  for (const text of ['y < x + 1', 'x^2 + y^2 = 9', 'r = tan \u03b8', '(3cos t, 2sin t)']) {
    const { left, right, bottom, top } = fittedView(prepareLines([text], 'radians', {}), {}, 'radians', SIZE);
    close((right - left) / SIZE.widthPx, (top - bottom) / SIZE.heightPx, 1e-9, text);
  }
});

// ---------- Nothing in view ----------

test('E9 a curve with nothing to draw says why, and one that is only out of view does not', () => {
  assert.equal(whyNothingDrawn(ready('sqrt(-1 - x^2)'), {}), "I can't find any points to draw for \u221a(-1 - x^2).");
  assert.match(whyNothingDrawn(ready('1/(a x)', { a: 0 }), { a: 0 }) ?? '', /^I can't find any points to draw for 1\/\(a ?x\) when a = 0\.$/);
  assert.equal(whyNothingDrawn(ready('1/(a x)', { a: 2 }), { a: 2 }), null);
  assert.equal(whyNothingDrawn(ready('x^2 + y^2 = -1'), {}), "I can't find any points to draw for x^2 + y^2 = -1.");
  assert.equal(whyNothingDrawn(ready('x^2 + 1000'), {}), null);
  assert.equal(whyNothingDrawn(ready('sqrt(x - 500)'), {}), null);
});

test('E9 it never says that there are no points when it has only failed to find them', () => {
  // Every one of these has at least one point.
  for (const [text, parameters] of [['x^2 + y^2 = 0', {}], ['x = x', {}], ['(x - y)^2 = 0', {}], ['y^2 = 0', {}], ['x^2 + y^2 - 2x - 4y + 5 = 0', {}], ['x^2 + y^2 = a', { a: 0 }], ['sqrt(x - 2000000)', {}]] as const) {
    const said = whyNothingDrawn(ready(text, parameters), parameters);
    if (said !== null) assert.match(said, /^I can't find any points to draw for /, text);
  }
  assert.match(whyNothingDrawn(ready('x^2 + y^2 = a', { a: 0 }), { a: 0 }) ?? '', / when a = 0\.$/);
  // One point alone is worked out, not looked for, so this is known.
  assert.equal(whyNothingDrawn(ready('(1/a, 2)', { a: 0 }), { a: 0 })?.endsWith('has no value when a = 0.'), true);
});

function sceneIn(texts: readonly string[], view: Viewport, features?: FeatureSet): ReturnType<typeof buildScene> {
  const lines = prepareLines(texts, 'radians', {});
  return buildScene({
    lines, selectedLine: 0, parameters: {}, view, features: features ?? findAllFeatures(lines, {}, view), angleUnit: 'radians', isSketch: false,
    hidesNegativeR: false, traceAt: null, playAngle: null, fontPx: 16, textWidth: (text) => text.length * 8 + 4, reserved: [],
  });
}

test('a curve is in view only if some of it is inside the picture', () => {
  assert.equal(isInView(sceneIn(['x^2'], WIDE), 0), true);
  assert.equal(isInView(sceneIn(['x^2 + 100'], WIDE), 0), false);
  assert.equal(isInView(sceneIn(['x^2 + y^2 = 1'], { ...WIDE, left: 20, right: 40 }), 0), false);
});

// ---------- The dot on the curve ----------

test('E8 a curve that is 0 but for rounding reads 0, and a height that is really tiny keeps it', () => {
  for (const [text, unit, at, height] of [
    ['sin x', 'degrees', 180, '0'], ['sin x', 'degrees', 360, '0'], ['tan x', 'degrees', 180, '0'], ['sin 2x', 'degrees', 180, '0'], ['cos x', 'degrees', 90, '0'],
    ['sin x', 'radians', PI, '0'], ['cos x', 'radians', PI / 2, '0'], ['sin^2 x', 'radians', PI, '0'], ['x sin x', 'radians', 2 * PI, '0'],
    ['e^x', 'radians', -30, '\u2248 9.36 \u00d7 10^\u221214'], ['10^(-13)x^0', 'radians', 2, '\u2248 1.00 \u00d7 10^\u221213'], ['e^x - 1', 'radians', 1e-13, '\u2248 9.99 \u00d7 10^\u221214'],
  ] as const) {
    const where = traceReading(ready(text, {}, unit), {}, at)?.where ?? '';
    assert.ok(where.endsWith(`, ${height})`), `${text} at ${at} in ${unit}: ${where}`);
  }
  for (const [text, at, expected] of [['r = 1 + 2cos \u03b8', (2 * PI) / 3, /^\(r, \u03b8\) = \(0, .*= \(0, 0\)$/], ['x = sin y', PI, /^\(0, /], ['(sin t, t)', PI, /= \(0, /]] as const) {
    assert.match(traceReading(ready(text), {}, at)?.words ?? '', expected, text);
  }
});

test('E8 a height that is only being approached is never called exact, features known or not', () => {
  for (const [text, at, expected] of [['tanh x', 30, '(30, \u2248 1.00)'], ['e^(-x^2)', 40, '(40, \u2248 0.00)'], ['2 + e^(-x)', 50, '(50, \u2248 2.00)']] as const) {
    const line = ready(text);
    assert.equal(traceReading(line, {}, at)?.where, expected, text);
    assert.equal(traceReading(line, {}, at, findAllFeatures([line], {}, WIDE).byLine[0]?.asymptotes)?.where, expected, `${text} with its asymptotes`);
  }
  // These really are exact.
  for (const [text, at, expected] of [['x^2', 30, '(30, 900)'], ['|x| - x', 5, '(5, 0)'], ['x + 1', 1.2345, '(1.2345, \u2248 2.23)'], ['x^2 + 1', 1.3, '(1.3, 2.69)'], ['sin x', 0, '(0, 0)']] as const) {
    assert.equal(traceReading(ready(text), {}, at)?.where, expected, text);
  }
});

test('E8 the dot is never put off the end of a curve', () => {
  assert.equal(traceReading(ready('r = \u03b8 for 0 <= \u03b8 <= 2pi'), {}, 10), null);
  assert.equal(traceReading(ready('(t, t^2) for 0 <= t <= 1'), {}, 5), null);
  assert.equal(traceReading(ready('x = y^2 for 0 <= y <= 2'), {}, -2), null);
  assert.deepEqual(traceStops(ready('x = y^2 for 0 <= y <= 2'), {}, null), [0, 2]);
});

test('E8 a key press takes the dot over a gap, and leaves it where it is when there is no more curve', () => {
  const step = (text: string, from: number, direction: 1 | -1): number => traceStepped(ready(text), {}, from, direction, 0.1, 0.1, []);
  close(step('1/x', 0.1, -1), -0.1, 1e-9, 'over the pole');
  close(step('(x^2 - 1)/(x - 1)', 0.9, 1), 1.1, 1e-9, 'over the hole');
  close(step('sqrt(x^2 - 4)', 2, -1), -2, 1e-9, 'over a wide gap');
  assert.equal(step('sqrt(x)', 0, -1), 0);
  assert.equal(traceStepped(ready('x^2'), {}, -0.3, 1, 1, 0.1, [0]), 0, 'a stop on the way');
});

test('E8 a tap beside a steep curve takes the nearest point of it', () => {
  const view: Viewport = { left: -5, right: 5, bottom: -6, top: 6, widthPx: 900, heightPx: 700 };
  const placeOf = ({ x, y }: { readonly x: number; readonly y: number }): { x: number; y: number } => ({ x: ((x + 5) / 10) * 900, y: ((6 - y) / 12) * 700 });
  const plotX = (px: number): number => (px / 900) * 10 - 5;
  for (const [text, x, y, asidePx] of [['1/x', 0.2, 5, -9], ['ln x', 0.0067, -5, -8], ['sqrt(9 - x^2)', 3, 0, 9], ['sqrt(9 - x^2)', -3, 0, -9], ['x^3', 1.8, 5.832, 10]] as const) {
    const at = placeOf({ x, y });
    const target = { x: at.x + asidePx, y: at.y };
    const value = nearestValue(ready(text), {}, target, placeOf, { from: plotX(target.x - 12), to: plotX(target.x + 12) }, 0.02);
    const found = value === null ? null : pointAt(ready(text), {}, value);
    assert.ok(found !== null, `${text} has a point there`);
    const place = placeOf(found);
    assert.ok(Math.hypot(place.x - target.x, place.y - target.y) <= Math.abs(asidePx) + 4, `${text}: the dot went to (${found.x}, ${found.y})`);
    assert.ok(place.x >= 0 && view.left < found.x, text);
  }
});

test('P5 a tap or a key press on the top of a circle reads exactly, with no trace of rounding', () => {
  const placeOf = ({ x, y }: { readonly x: number; readonly y: number }): { x: number; y: number } => ({ x: 450 + 100 * x, y: 350 - 100 * y });
  const turn = PI / 180;
  const readingOf = (text: string, at: number): string => traceReading(ready(text), {}, at)?.where ?? 'no point';
  const cases = [
    ['(cos t, sin t)', PI / 2, '(0, 1)'], ['(cos t, sin t)', (3 * PI) / 2, '(0, \u22121)'], ['(cos t, sin t)', PI, '(\u22121, 0)'],
    ['(3cos t, 2sin t)', PI / 2, '(0, 2)'], ['(3cos t, 2sin t)', (3 * PI) / 2, '(0, \u22122)'],
    ['(cos t, cos 2t)', PI / 2, '(0, \u22121)'], ['(sin t, sin 2t)', PI / 2, '(1, 0)'],
    ['r = 2', PI / 2, '(0, 2)'], ['r = 2cos theta', PI / 2, '(0, 0)'], ['r = 1 + 2cos theta', (2 * PI) / 3, '(0, 0)'],
  ] as const;
  for (const [text, at, expected] of cases) {
    const target = placeOf(pointAt(ready(text), {}, at) ?? { x: NaN, y: NaN });
    for (const [across, down] of [[0, 0], [2, 0], [0, 3], [-2, -2]] as const) {
      const tapped = nearestValue(ready(text), {}, { x: target.x + across, y: target.y + down }, placeOf, { from: Math.max(0, at - 0.3), to: at + 0.3 }, turn);
      assert.ok(tapped !== null, text);
      if (across === 0 && down === 0) assert.equal(readingOf(text, tapped), expected, `${text} tapped`);
      assert.doesNotMatch(readingOf(text, tapped), /10\^/, `${text} tapped ${across}, ${down} away`);
    }
    for (const direction of [1, -1] as const) {
      let value = snapToStep(at - 10 * direction * turn, turn);
      for (let press = 0; press < 10; press += 1) value = traceStepped(ready(text), {}, value, direction, turn, turn, []);
      assert.equal(readingOf(text, value), expected, `${text} by keys`);
    }
  }
});

test('P5 a round step still gives short numbers, at every zoom', () => {
  for (let power = -9; power <= 5; power += 1) {
    for (const multiple of [1, 2, 5]) {
      const step = traceStep(multiple * 10 ** power * 0.999, 'x');
      for (const count of [1, 3, 7, 99, 333, 1234, 98765, -6, -707]) {
        const digits = String(Math.abs(count * multiple)).replace(/0+$/, '').length;
        const snapped = String(Math.abs(snapToStep(count * step, step))).replace(/e.*$/, '').replace('.', '').replace(/^0+|0+$/g, '');
        assert.equal(snapped.length, digits, `${count} steps of ${multiple} x 10^${power}: ${snapped}`);
      }
    }
  }
});

// ---------- Numbers and words ----------

test('a number a student could have typed is written in full, and any other says it is rounded', () => {
  assert.deepEqual([1.2345, 1.3, 1 / 3, 2 * PI, PI / 3, -0.125, 0.000001, Math.sqrt(23), (7 * PI) / 13].map((value) => shown(writeTyped(value))),
    ['1.2345', '1.3', '1/3', '2\u03c0', '\u03c0/3', '\u22120.125', '0.000001', '\u2248 4.80', '\u2248 1.69']);
  assert.match(equationOf(ready('x^2 for 0 <= x <= 1.2345').statement).plain, /0 \u2264 x \u2264 1\.2345$/);
  for (const end of ['sqrt(23)', '7pi/13']) assert.match(equationOf(ready(`x^2 for 0 <= x <= ${end}`).statement).plain, /x \u2264 \u2248 /);
});

test('a slanting asymptote can be read only one way: read back, it is the same line', () => {
  for (const text of ['x ln 2 + 1/x', 'sqrt(2) x + 1/x', '-x ln 3 + 1/x', 'pi x + 1/x', 'x/3 + 1/x', '-x + 1/x', '2x + 1/x', 'e x + 1/x', '-sqrt(5) x + 1 + 1/x']) {
    const line = ready(text);
    assert.ok(line.drawable.kind === 'cartesian');
    const curve = compile(line.drawable.expr, 'x', {});
    const slanting = findAllFeatures([line], {}, WIDE).byLine[0]?.asymptotes.find(({ shape }) => shape.kind === 'end');
    assert.ok(slanting !== undefined, `${text} has a slanting asymptote`);
    const readBack = parseStatement(slanting.equation);
    assert.ok(readBack.ok && readBack.statement.kind === 'cartesian', slanting.equation);
    const again = compile(readBack.statement.body, 'x', {});
    for (const x of [1e6, -1e6]) close(again(x), curve(x), 1e-3, `${slanting.equation} for ${text}`);
    assert.doesNotMatch(slanting.equation, /ln \d+x|\u221a\d+x/);
  }
});

test('E6 every meeting is in the words and the table, with the curves named, and has one dot', () => {
  const lines = prepareLines(['x^2', 'x', '2 - x'], 'radians', {});
  const view: Viewport = { left: -5, right: 5, bottom: -6, top: 6, ...SIZE };
  const features = findAllFeatures(lines, {}, view);
  const words = textVersion(lines, features, null);
  for (const sentence of ['y equals x squared and y equals x meet at (0, 0)', 'y equals x squared and y equals x meet at (1, 1)', 'y equals x squared and y equals 2 minus x meet at (\u22122, 4)', 'y equals x and y equals 2 minus x meet at (1, 1)']) {
    assert.ok(words.includes(sentence), `${sentence} in ${words}`);
  }
  const groups = factGroups(lines, features).filter(({ curves }) => curves.length === 2).map(({ curves, facts }) => [curves.map(({ plain }) => plain).join(' and '), facts]);
  assert.deepEqual(groups, [
    ['y = x^2 and y = x', ['Meet at (0, 0)', 'Meet at (1, 1)']],
    ['y = x^2 and y = 2 - x', ['Meet at (\u22122, 4)', 'Meet at (1, 1)']],
    ['y = x and y = 2 - x', ['Meet at (1, 1)']],
  ]);
  const { dots } = sceneIn(['x^2', 'x', '2 - x'], view, features);
  for (const dot of dots.filter(({ id }) => id.startsWith('meeting'))) {
    assert.ok(dots.every((other) => other === dot || Math.hypot(other.x - dot.x, other.y - dot.y) > 0.01), `a second dot at ${dot.x}, ${dot.y}`);
  }
});

test('the words give the value of each slider, and what is announced is short', () => {
  const parameters = { a: 3, b: 7 };
  const lines = prepareLines(['a x^2 - 12'], 'radians', parameters);
  const features = findAllFeatures(lines, parameters, WIDE);
  assert.match(textVersion(lines, features, null, parameters), /\. a = 3\.$/);
  assert.equal(briefWords(lines, 0, features, null), 'Graph of y equals a x squared minus 12. 2 roots, 1 turning point.');
  assert.equal(briefWords(prepareLines(['x', 'x + 1'], 'radians', {}), 0, { byLine: [], meetings: [], notes: [] }, null), 'Graph of y equals x. 1 other curve.');
});

test('a second f(x) = says that f is taken, and one point alone has an exact height', () => {
  const [first, second] = prepareLines(['f(x) = x^2', 'f(x) = x'], 'radians', {});
  assert.equal(first?.status, 'ready');
  assert.ok(second?.status === 'problem');
  assert.match(second.problem.message, /^f is already defined/);
  const alone = ready('sqrt(a - x^2)', { a: 0 });
  assert.equal(traceReading(alone, { a: 0 }, 0)?.where, '(0, 0)');
});

// ---------- Slow curves (spec 4.8) ----------

test('features are looked for one line and one pair at a time, and what is left out is said to be missing', () => {
  const lines = prepareLines(['x^2 - 4', 'x', 'sin x'], 'radians', {});
  const search = searchForFeatures(lines, {}, WIDE);
  assert.equal(search.jobs.length, 6);
  search.jobs[0]?.run();
  const some = search.result();
  assert.equal(some.byLine[0]?.spots.length, 3);
  assert.match(some.byLine[1]?.notes[0] ?? '', /can't label all/);
  assert.match(some.notes[0] ?? '', /can't mark every/);
  for (const job of search.jobs.slice(1)) job.run();
  assert.deepEqual(search.result(), findAllFeatures(lines, {}, WIDE));
  assert.deepEqual(search.result().notes, []);
});

test('a curve is worked out again only when something it depends on has changed', () => {
  const remember = createMemory<number>();
  let count = 0;
  const make = (): number => (count += 1);
  assert.deepEqual([remember(0, ['x', 1], make), remember(0, ['x', 1], make), remember(1, ['x', 1], make), remember(0, ['x', 2], make)], [1, 1, 2, 3]);
});

test('a curve that would freeze the page is known to be one before it is begun, and ordinary ones are not', () => {
  const expected = (text: string): number => searchForFeatures(prepareLines([text], 'radians', {}), {}, WIDE).jobs[0]?.expectedMs ?? NaN;
  assert.ok(expected('tan(sin(9x)50) + |sin(20x)|') > 250);
  for (const text of ['x^2 - 4', 'sin x', 'tan 3x', '1/cos x', '(x^2 - 1)/(x - 2)', 'sin(x^2)', 'x^4 - 10x^2 + 9', 'e^(-x) sin x']) assert.ok(expected(text) < 250, `${text}: ${expected(text)}`);
});

// ---------- Typing, commands, playing and undo ----------

const FIRST = FIRST_GRAPH['a-level'];

/** Types into a session as the box does, a key at a time, with a pause that ends the step after each. */
function typeSlowly(session: Session, words: string): void {
  let before = session.state.lines[session.state.selectedLine] ?? '';
  for (let length = 1; length <= words.length; length += 1) {
    const text = words.slice(0, length);
    if (isCommand(text)) session.dropDraft();
    else session.typeLine(text, mayBecomeCommand(text, before));
    session.closeGroup();
    before = text;
  }
}

test('the core reads each command word as a command', () => {
  for (const word of COMMAND_WORDS) assert.notEqual(parseCommand(word).kind, 'draw', word);
});

test('a command typed as slowly as you like leaves the curve and the history as they were', () => {
  for (const words of ['window -5 to 5', 'area 0 to 3', 'fit', 'clear', 'gradient at 2', 'translate 3 -2', 'inverse', 'window 5 to -5']) {
    const session = new Session(firstVisitState());
    typeSlowly(session, words);
    assert.deepEqual(session.state, firstVisitState(), words);
    assert.equal(session.canUndo, false, words);
  }
});

test('text that turns out to be a curve is one step to undo, and "a" alone is a curve too', () => {
  const session = new Session(firstVisitState());
  session.typeLine('a', mayBecomeCommand('a', FIRST));
  assert.deepEqual(session.state.lines, ['a'], 'it is drawn at once');
  session.typeLine('a x', mayBecomeCommand('a x', 'a'));
  assert.equal(session.canUndo, true);
  session.undo();
  assert.deepEqual(session.state.lines, [FIRST]);
  session.redo();
  assert.deepEqual(session.state.lines, ['a x']);
  session.typeLine('a', mayBecomeCommand('a', 'a x'));
  session.keepDraft();
  session.undo();
  assert.deepEqual(session.state.lines, ['a x']);
});

test('changing the angle unit while a slider plays fits the curves again', () => {
  const session = new Session({ ...firstVisitState(), lines: ['a sin x'], parameters: { a: 1 }, angleUnit: 'radians' });
  session.noteFittedWindow({ left: -8, right: 8, bottom: -1.3, top: 1.3 });
  session.play('a', 1.1);
  assert.notEqual(session.state.window, null, 'the play holds the window still');
  session.dispatch({ kind: 'set-angle-unit', unit: 'degrees' });
  assert.equal(session.state.window, null);
  const inDegrees = { left: -100, right: 420, bottom: -1.3, top: 1.3 };
  session.noteFittedWindow(inDegrees);
  session.play('a', 1.2);
  assert.deepEqual(session.state.window, inDegrees);
  session.dispatch({ kind: 'set-angle-unit', unit: 'degrees' });
  assert.deepEqual(session.state.window, inDegrees, 'the unit it already has changes nothing');
});

test('playing a slider is one step, whatever is done meanwhile, and Undo and Redo stop it', () => {
  const session = new Session({ ...firstVisitState(), lines: ['a x', 'x'], parameters: { a: 1 }, window: { left: -5, right: 5, bottom: -5, top: 5 } });
  for (let step = 1; step <= 300; step += 1) {
    session.play('a', 1 + step / 100);
    if (step % 50 === 0) session.dispatch({ kind: 'set-window', window: { left: -5 - step, right: 5, bottom: -5, top: 5 } });
  }
  assert.equal(session.state.parameters.a, 4);
  session.undo();
  assert.equal(session.playing, null);
  assert.equal(session.state.parameters.a, 1, 'the whole of the play is taken back');
  for (let step = 0; step < 6; step += 1) session.undo();
  assert.deepEqual(session.state.window, { left: -5, right: 5, bottom: -5, top: 5 });
  assert.equal(session.canUndo, false);
  session.redo();
  session.play('a', 2);
  session.redo();
  assert.equal(session.playing, null);
});

test('E9 a slider keeps the window it found, in the same step, so that the link opens the same', () => {
  const session = new Session({ ...firstVisitState(), lines: ['a x'] });
  const fitted = { left: -5, right: 5, bottom: -4, top: 4 };
  session.noteFittedWindow(fitted);
  session.dispatch({ kind: 'set-parameter', name: 'a', value: 2 }, 'slide-a');
  session.dispatch({ kind: 'set-parameter', name: 'a', value: 3 }, 'slide-a');
  assert.deepEqual(session.state.window, fitted);
  session.undo();
  assert.equal(session.state.window, null);
  assert.equal(session.state.parameters.a, undefined);
  session.noteFittedWindow(fitted);
  session.play('a', 2);
  session.stopPlaying();
  assert.deepEqual(session.state.window, fitted);
  session.undo();
  assert.equal(session.state.window, null);
});

test('E9 fitting again for a curve being typed is part of that step', () => {
  const window = { left: -5, right: 5, bottom: -5, top: 5 };
  const session = new Session({ ...firstVisitState(), window });
  session.typeLine('x^2 + 100', false);
  session.refitWhileTyping();
  assert.equal(session.state.window, null);
  session.undo();
  assert.deepEqual([session.state.window, session.state.lines, session.canUndo], [window, [FIRST], false]);
});
