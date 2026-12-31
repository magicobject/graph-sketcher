// The picture as data (spec 5.1): curves, marks and labels in pixels, tested without a page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findAllFeatures } from '../../src/draw/features.ts';
import { fittedView, resized } from '../../src/draw/fit.ts';
import { rectsOverlap, segmentCrosses, type Rect } from '../../src/draw/labels.ts';
import { writeValue, shown } from '../../src/draw/numbers.ts';
import { prepareLines } from '../../src/draw/prepare.ts';
import { buildScene, type Scene, type SceneInput } from '../../src/draw/scene.ts';
import { snapToStep, traceMove, traceReading } from '../../src/draw/trace.ts';
import type { AngleUnit, ParameterValues } from '../../src/core/types.ts';

interface Options { readonly unit?: AngleUnit; readonly isSketch?: boolean; readonly widthPx?: number; readonly heightPx?: number; readonly parameters?: ParameterValues; readonly traceAt?: number }

function sceneOf(texts: readonly string[], options: Options = {}): { readonly scene: Scene; readonly input: SceneInput } {
  const unit = options.unit ?? 'radians';
  const parameters = options.parameters ?? {};
  const lines = prepareLines(texts, unit, parameters);
  const view = fittedView(lines, parameters, unit, { widthPx: options.widthPx ?? 900, heightPx: options.heightPx ?? 700 });
  const input: SceneInput = {
    lines, selectedLine: 0, parameters, view, features: findAllFeatures(lines, parameters, view), angleUnit: unit,
    isSketch: options.isSketch ?? false, hidesNegativeR: false, traceAt: options.traceAt ?? null, playAngle: null,
    fontPx: 16, textWidth: (text) => text.length * 8 + 4, reserved: [],
  };
  return { scene: buildScene(input), input };
}

const labelTexts = (scene: Scene): readonly string[] => scene.labels.map((label) => label.text);

const corners = ({ left, top, width, height }: Rect): readonly (readonly [number, number])[] => [[left, top], [left + width, top], [left + width, top + height], [left, top + height]];

/** K3: no label over another, over a curve or off the graph. */
function assertLabelsAreClear(scene: Scene, message: string): void {
  scene.labels.forEach((label, index) => {
    for (const other of scene.labels.slice(index + 1)) assert.ok(!rectsOverlap(label.rect, other.rect), `${message}: "${label.text}" over "${other.text}"`);
    for (const [x, y] of corners(label.rect)) assert.ok(x >= 0 && x <= scene.widthPx && y >= 0 && y <= scene.heightPx, `${message}: "${label.text}" is off the graph`);
    for (const { points } of scene.outlines) {
      points.slice(1).forEach((to, at) => {
        const from = points[at];
        if (from !== undefined) assert.ok(!segmentCrosses(from, to, label.rect), `${message}: "${label.text}" is on a curve`);
      });
    }
  });
}

test('numbers are exact, short decimals, or marked as approximate (spec 3, opening)', () => {
  assert.deepEqual([2, -1.5, 0.37, 1 / 3, Math.PI / 2, Math.SQRT2 + 1, 1e-15].map((value) => shown(writeValue(value))), ['2', '\u22123/2', '0.37', '1/3', '\u03c0/2', '\u2248 2.41', '\u2248 1.00 \u00d7 10^\u221215']);
});

test('y = x^2 - 4 has its roots and minimum labelled, and the labels are clear of everything', () => {
  const { scene } = sceneOf(['y = x^2 - 4']);
  const texts = labelTexts(scene);
  for (const expected of ['(\u22122, 0)', '(2, 0)', 'min (0, \u22124)']) assert.ok(texts.includes(expected), `${expected} in ${texts.join('; ')}`);
  assert.equal(scene.details.get(scene.dots.find((dot) => scene.details.get(dot.id)?.startsWith('Minimum'))?.id ?? ''), 'Minimum point and y-intercept (0, \u22124)');
  assertLabelsAreClear(scene, 'quadratic');
});

test('1/(x - 1) + 2 has two dashed lines with their equations', () => {
  const { scene } = sceneOf(['y = 1/(x - 1) + 2']);
  assert.ok(labelTexts(scene).includes('x = 1'));
  assert.ok(labelTexts(scene).includes('y = 2'));
  assert.notEqual(scene.asymptotes, '');
  assertLabelsAreClear(scene, 'reciprocal');
});

test('a sketch has no grid and no scales, keeps O, x, y, and gives coordinates alone', () => {
  const { scene } = sceneOf(['y = x^2 - 4'], { isSketch: true });
  assert.equal(scene.grid, '');
  assert.deepEqual(scene.tickTexts.map((tick) => tick.text).sort(), ['O', 'x', 'y']);
  assert.ok(labelTexts(scene).includes('(0, \u22124)'));
  assert.ok(labelTexts(scene).every((text) => !text.startsWith('min')));
  assert.notEqual(scene.arrows, '');
});

test('labels stay clear for the hardest ordinary pictures, on a phone too', () => {
  for (const [widthPx, heightPx] of [[940, 800], [390, 460], [320, 350]] as const) {
    for (const texts of [['y = x^3 - 4x'], ['y = sin x'], ['y = tan x'], ['y = x^2 - 4', 'y = x', 'y = 2x + 1'], ['r = 1 + 2cos \u03b8'], ['y < x + 1'], ['x^2 + y^2 = 9'], ['y = |2x - 3|']]) {
      for (const isSketch of [false, true]) assertLabelsAreClear(sceneOf(texts, { widthPx, heightPx, isSketch }).scene, `${texts.join(' ')} at ${widthPx}${isSketch ? ' sketch' : ''}`);
    }
  }
});

test('Fit shows a wave close up, in \u03c0 or in degrees', () => {
  const radians = sceneOf(['y = sin x']).input.view;
  assert.ok(radians.top < 2 && radians.bottom > -2, 'sin x is not flattened');
  assert.ok(radians.left < -2 * Math.PI && radians.right > 2 * Math.PI);
  const degrees = sceneOf(['y = sin x'], { unit: 'degrees' });
  assert.ok(degrees.input.view.left < 0 && degrees.input.view.right > 360);
  assert.ok(degrees.scene.tickTexts.some((tick) => tick.text === '90'));
  assert.ok(sceneOf(['y = sin x']).scene.tickTexts.some((tick) => tick.text === '\u03c0/2'));
});

test('polar curves get a polar grid, equal scales, and dashes where r is negative', () => {
  const { scene, input } = sceneOf(['r = 1 + 2cos \u03b8']);
  const { view } = input;
  assert.ok(Math.abs((view.right - view.left) / view.widthPx - (view.top - view.bottom) / view.heightPx) < 1e-12);
  assert.ok(view.right < 6, 'the curve fills the window');
  assert.notEqual(scene.polarGrid, null);
  assert.ok(scene.curves.some((curve) => curve.look === 'negative-r'));
  assert.equal(scene.notes.length, 1);
});

test('a region is one path, dashed along a strict edge', () => {
  const { scene } = sceneOf(['y < x + 1']);
  assert.equal(scene.regions.length, 1);
  assert.ok(scene.curves.some((curve) => curve.look === 'boundary-strict'));
});

test('the trace dot reads its place, and f(x) lines and sliders are followed', () => {
  const { scene } = sceneOf(['y = x^2 - 4'], { traceAt: 3 });
  assert.equal(scene.trace?.words, '(3, 5)');
  const chained = prepareLines(['f(x) = x^2', 'y = f(x - 1) + a'], 'radians', { a: 2 });
  assert.deepEqual(chained.map((line) => line.status), ['ready', 'ready']);
  assert.deepEqual(prepareLines(['y = g(x)'], 'radians', {})[0], { status: 'problem', problem: { message: "You haven't said what g is yet. Add a line g(x) = ...", range: null } });
});

test('a curve too broken to draw says so', () => {
  const lines = prepareLines(['y = sqrt(sin x)'], 'radians', {});
  const found = findAllFeatures(lines, {}, { left: -3000, right: 3000, bottom: -2, top: 2, widthPx: 400, heightPx: 400 });
  assert.ok(found.byLine[0]?.notes.some((note) => note.includes('left blank')));
});

test('resizing keeps the scale and the centre', () => {
  const view = resized({ left: -5, right: 5, bottom: -4, top: 4, widthPx: 500, heightPx: 400 }, { widthPx: 1000, heightPx: 200 });
  assert.deepEqual([view.left, view.right, view.bottom, view.top], [-10, 10, -2, 2]);
});

test('the dot stops at a feature on the way, and snaps to short numbers', () => {
  assert.equal(traceMove(0, 3, [2, 2.5], 0.1), 2);
  assert.equal(traceMove(3, 0, [2, 2.5], 0.1), 2.5);
  assert.equal(traceMove(2, 3, [2], 0.1), 3);
  assert.equal(traceMove(0, 1.95, [2], 0.1), 2);
  // Held at a stop, a twitch of the finger does not leave it.
  assert.equal(traceMove(2, 2.05, [2], 0.1), 2);
  assert.equal(snapToStep(0.123456, 0.05), 0.1);
});

test('a part of a polar point that should be nothing reads as 0, not as the computer\u2019s remainder', () => {
  const [line] = prepareLines(['r = 1 + 2cos \u03b8'], 'radians', {});
  assert.equal(line?.status, 'ready');
  if (line?.status !== 'ready') return;
  assert.equal(traceReading(line, {}, Math.PI / 2)?.where, '(0, 1)');
});
