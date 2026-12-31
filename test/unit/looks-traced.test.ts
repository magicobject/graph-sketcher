// The last fixes to what is written on the graph (spec 3, K3 and E8): the coordinates of the dot are always there, each
// axis always has numbers, and the y-intercept comes before the root.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findAllFeatures } from '../../src/draw/features.ts';
import { fittedView } from '../../src/draw/fit.ts';
import { crossingsOf, rectsOverlap, segmentCrosses, type Rect } from '../../src/draw/labels.ts';
import { prepareLines } from '../../src/draw/prepare.ts';
import { buildScene, type Scene, type TickText } from '../../src/draw/scene.ts';
import { fittedClearOfButtons } from '../../src/draw/strips.ts';
import type { AngleUnit } from '../../src/core/types.ts';

const FONT_PX = 16;
const textWidth = (text: string): number => text.length * 7 + 6;

interface Screen { readonly widthPx: number; readonly heightPx: number; readonly buttons: readonly Rect[] }
const phone = (widthPx: number, heightPx: number): Screen => ({
  widthPx, heightPx,
  buttons: [
    { left: 8, top: 8, width: 132, height: 48 }, { left: widthPx - 132, top: 8, width: 60, height: 44 }, { left: widthPx - 66, top: 8, width: 58, height: 44 },
    { left: widthPx - 152, top: heightPx - 52, width: 44, height: 44 }, { left: widthPx - 102, top: heightPx - 52, width: 94, height: 44 },
  ],
});
const PHONES = [phone(320, 330), phone(320, 371), phone(390, 385), phone(390, 490)] as const;

function sceneOn(screen: Screen, texts: readonly string[], options: { readonly unit?: AngleUnit; readonly isSketch?: boolean; readonly traceAts?: readonly number[] } = {}): readonly Scene[] {
  const unit = options.unit ?? 'radians';
  const lines = prepareLines(texts, unit, {});
  const view = fittedClearOfButtons(screen, (clear) => fittedView(lines, {}, unit, clear));
  const features = findAllFeatures(lines, {}, view);
  return (options.traceAts ?? [null]).map((traceAt) => buildScene({
    lines, selectedLine: 0, parameters: {}, view: { ...view, widthPx: screen.widthPx, heightPx: screen.heightPx }, features, angleUnit: unit,
    isSketch: options.isSketch ?? false, hidesNegativeR: false, traceAt, playAngle: null, fontPx: FONT_PX, textWidth, reserved: screen.buttons,
  }));
}

const tickBox = ({ x, y, text, anchor }: TickText): Rect => {
  const width = textWidth(text);
  return { left: anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2, top: y - FONT_PX * 0.85, width, height: FONT_PX * 1.1 };
};
const isNumber = ({ text }: TickText): boolean => /\d|\u03c0/.test(text) && text !== '0';

const CROWDED: readonly (readonly string[])[] = [
  ['y = sin x'], ['y = tan x'], ['y = x^2 - 4'], ['y = 1/(x - 1) + 2'], ['y = e^(-x) sin x'], ['y = x^3 - 4x'], ['y = (x^2 - 1)/(x - 2)'],
  ['r = 1 + 2cos \u03b8'], ['y = sin(\u03c0x)'], ['y = x', 'y = x^2', 'y = x^3', 'y = 2 - x', 'y = sin x', 'y = |x| - 1'],
];

test('E8 on a phone the coordinates of the dot are always written, wholly on the graph, and nothing covers them', () => {
  const traceAts = Array.from({ length: 81 }, (_, index) => (index - 40) * 0.17);
  let looked = 0;
  for (const screen of PHONES) {
    for (const texts of CROWDED) {
      for (const isSketch of [false, true]) {
        for (const scene of sceneOn(screen, texts, { isSketch, traceAts })) {
          const { trace } = scene;
          if (trace === null || trace.x < 0 || trace.x > screen.widthPx || trace.y < 0 || trace.y > screen.heightPx) continue;
          looked += 1;
          const place = `${texts[0] ?? ''} at ${trace.at.toFixed(2)}, ${screen.widthPx} by ${screen.heightPx}${isSketch ? ', sketch' : ''}`;
          const label = scene.labels.find(({ kind }) => kind === 'trace');
          assert.ok(label !== undefined, `${place}: no label`);
          const { rect } = label;
          assert.ok(rect.left >= 0 && rect.top >= 0 && rect.left + rect.width <= screen.widthPx && rect.top + rect.height <= screen.heightPx, `${place}: off the graph`);
          assert.ok(!screen.buttons.some((button) => rectsOverlap(button, rect)), `${place}: under a button`);
          assert.ok(!rectsOverlap(rect, { left: trace.x - 9, top: trace.y - 9, width: 18, height: 18 }), `${place}: on its own dot`);
          for (const other of scene.labels) {
            if (other === label) continue;
            assert.ok(!rectsOverlap(other.rect, rect), `${place}: "${other.text}" is on it`);
            assert.ok(other.leader === null || !segmentCrosses(...other.leader, rect), `${place}: a thin line crosses it`);
          }
          const curves = crossingsOf(scene.outlines.map(({ points }) => points), screen.widthPx, screen.heightPx);
          assert.ok(label.hasPlate || !curves.withRect(rect), `${place}: on a curve, with no white plate`);
        }
      }
    }
  }
  assert.ok(looked > 3000, `only ${looked} looked at`);
});

test('E4 each axis in view keeps at least two numbers, clear of the labels and buttons', () => {
  for (const screen of [...PHONES, { widthPx: 940, heightPx: 800, buttons: [] }]) {
    for (const unit of ['radians', 'degrees'] as const) {
      for (const texts of CROWDED) {
        const place = `${texts[0] ?? ''}, ${screen.widthPx} by ${screen.heightPx}, ${unit}`;
        for (const scene of sceneOn(screen, texts, { unit })) {
          const numbers = scene.tickTexts.filter(isNumber);
          const [across, up] = [numbers.filter(({ anchor }) => anchor === 'middle'), numbers.filter(({ anchor }) => anchor !== 'middle')];
          assert.ok(across.length >= 2, `${place}: ${across.length} on the x-axis`);
          assert.ok(up.length >= 2, `${place}: ${up.length} on the y-axis`);
          for (const number of numbers) {
            for (const { rect, text } of scene.labels) assert.ok(!rectsOverlap(tickBox(number), rect), `${place}: ${number.text} is on "${text}"`);
            assert.ok(!screen.buttons.some((button) => rectsOverlap(button, tickBox(number))), `${place}: ${number.text} is under a button`);
          }
        }
      }
    }
  }
});

test('K3 where there is room for one label only, the y-intercept has it', () => {
  for (const screen of PHONES) {
    for (const isSketch of [false, true]) {
      for (const scene of sceneOn(screen, ['y = 1/(x - 1) + 2'], { isSketch })) {
        assert.ok(scene.labels.some(({ text }) => text === '(0, 1)'), `${screen.widthPx} by ${screen.heightPx}${isSketch ? ', sketch' : ''}: ${scene.labels.map(({ text }) => text).join(' ')}`);
      }
    }
  }
});
