// How the graph looks (spec 3, E6 and K2 to K4, and spec 4.4), as data: where marks, labels and numbers go.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findAllFeatures, type FeatureSet, type Spot } from '../../src/draw/features.ts';
import { fittedView } from '../../src/draw/fit.ts';
import { rectsOverlap, segmentCrosses, type Place, type Rect } from '../../src/draw/labels.ts';
import { prepareLines } from '../../src/draw/prepare.ts';
import { buildScene, mappingOf, type Scene, type SceneInput, type TickText } from '../../src/draw/scene.ts';
import { fittedClearOfButtons } from '../../src/draw/strips.ts';
import type { AngleUnit, ParameterValues, Viewport } from '../../src/core/types.ts';

const FONT_PX = 16;
const textWidth = (text: string): number => text.length * 7 + 6;

interface Options {
  readonly widthPx?: number;
  readonly heightPx?: number;
  readonly window?: Pick<Viewport, 'left' | 'right' | 'bottom' | 'top'>;
  readonly unit?: AngleUnit;
  readonly parameters?: ParameterValues;
  readonly selectedLine?: number;
  readonly isSketch?: boolean;
  readonly reserved?: readonly Rect[];
  readonly changeFeatures?: (found: FeatureSet) => FeatureSet;
}

function sceneOf(texts: readonly string[], options: Options = {}): { readonly scene: Scene; readonly view: Viewport; readonly features: FeatureSet } {
  const unit = options.unit ?? 'radians';
  const parameters = options.parameters ?? {};
  const size = { widthPx: options.widthPx ?? 940, heightPx: options.heightPx ?? 800 };
  const lines = prepareLines(texts, unit, parameters);
  const view = options.window === undefined ? fittedView(lines, parameters, unit, size) : { ...options.window, ...size };
  const found = findAllFeatures(lines, parameters, view);
  const features = options.changeFeatures?.(found) ?? found;
  const input: SceneInput = {
    lines, selectedLine: options.selectedLine ?? 0, parameters, view, features, angleUnit: unit, isSketch: options.isSketch ?? false,
    hidesNegativeR: false, traceAt: null, playAngle: null, fontPx: FONT_PX, textWidth, reserved: options.reserved ?? [],
  };
  return { scene: buildScene(input), view, features };
}

const wordsOf = (scene: Scene): readonly string[] => scene.labels.map((label) => label.text);
const tickBox = ({ x, y, text, anchor }: TickText): Rect => {
  const width = textWidth(text);
  return { left: anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2, top: y - FONT_PX * 0.85, width, height: FONT_PX * 1.1 };
};
const crossesAny = (rect: Rect, outlines: readonly (readonly Place[])[]): boolean => outlines.some((points) => points.some((end, index) => {
  const from = points[index - 1];
  return from !== undefined && segmentCrosses(from, end, rect);
}));
const turn = (a: Place, b: Place, c: Place): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const linesCross = (a: Place, b: Place, c: Place, d: Place): boolean => turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
/** The numbers in an SVG path, as places. */
const placesIn = (d: string): readonly Place[] => [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(([, x = '', y = '']) => ({ x: Number(x), y: Number(y) }));
const isNear = (first: number, second: number, reach: number): boolean => Math.abs(first - second) <= reach;

const HARD_PICTURES: readonly (readonly string[])[] = [
  ['y = sin x'], ['y = tan x'], ['y = 3sin(2x) + 10'], ['y = sin(pi x)'], ['y = e^(-x) sin x'], ['y = (x^2 - 1)/(x - 2)'], ['y = 1/(x - 1) + 2'],
  ['y = x^2 - 4', 'y = x', 'y = 2x + 1'], ['y = x', 'y = x^2', 'y = x^3', 'y = 2 - x', 'y = sin x', 'y = |x| - 1'], ['y < x + 1', 'y >= x^2 - 4'], ['x^2 + y^2 = 9'],
];
const SCREENS = [{ widthPx: 940, heightPx: 800 }, { widthPx: 390, heightPx: 490 }, { widthPx: 320, heightPx: 371 }] as const;

test('K3 labels and their thin lines keep clear of curves, axes, buttons, numbers and each other', () => {
  for (const screen of SCREENS) {
    const reserved = [{ left: screen.widthPx - 190, top: 8, width: 180, height: 44 }, { left: screen.widthPx - 190, top: screen.heightPx - 52, width: 180, height: 44 }];
    for (const texts of HARD_PICTURES) {
      for (const isSketch of [false, true]) {
        const { scene, view } = sceneOf(texts, { ...screen, isSketch, reserved });
        const name = `${texts.join('; ')} at ${screen.widthPx}${isSketch ? ', sketch' : ''}`;
        const to = mappingOf(view);
        const curves = scene.outlines.map(({ points }) => points);
        const numbers = scene.tickTexts.map(tickBox);
        scene.labels.forEach((label, index) => {
          const says = `${name}: "${label.text}"`;
          assert.ok(!crossesAny(label.rect, curves), `${says} is on a curve`);
          const isTurningPoint = /M(ax|in)imum/.test(scene.details.get(label.id) ?? '');
          // Only a turning point or the name of a region may cover an axis, where it would otherwise go unsaid.
          assert.ok(isTurningPoint || (label.kind === 'equation' && scene.regions.length > 0) || !crossesAny(label.rect, [[{ x: 0, y: to.y(0) }, { x: view.widthPx, y: to.y(0) }], [{ x: to.x(0), y: 0 }, { x: to.x(0), y: view.heightPx }]]), `${says} is on an axis`);
          assert.ok(![...reserved, ...numbers].some((other) => rectsOverlap(other, label.rect)), `${says} is on a button or a number`);
          for (const other of scene.labels.slice(index + 1)) assert.ok(!rectsOverlap(label.rect, other.rect), `${says} is on "${other.text}"`);
          if (label.leader === null) return;
          const [from, end] = label.leader;
          const length = Math.hypot(end.x - from.x, end.y - from.y);
          assert.ok(length <= (screen.widthPx < 600 ? 31 : 72), `${says} has a line ${length} long`);
          const start = { x: from.x + ((end.x - from.x) * 7) / length, y: from.y + ((end.y - from.y) * 7) / length };
          for (const points of curves) assert.ok(!points.some((point, at) => at > 0 && linesCross(points[at - 1] ?? point, point, start, end)), `${says}: its line crosses a curve`);
          for (const other of scene.labels) {
            if (other === label) continue;
            assert.ok(!segmentCrosses(from, end, other.rect), `${says}: its line crosses "${other.text}"`);
            if (other.leader !== null) assert.ok(!linesCross(from, end, ...other.leader), `${says}: its line crosses another`);
          }
        });
      }
    }
  }
});

test('K3 every feature of the chosen curve keeps its dot, turning points are labelled first, and a missing label is owned up to', () => {
  for (const isSketch of [false, true]) {
    for (const screen of SCREENS) {
      const { scene } = sceneOf(['y = (x^2 - 1)/(x - 2)'], { ...screen, isSketch });
      assert.equal(scene.dots.length, 5, 'two roots, the y-intercept and two turning points');
      const turningPoints = scene.dots.filter((dot) => /^M(ax|in)imum/.test(scene.details.get(dot.id) ?? ''));
      assert.equal(turningPoints.length, 2);
      for (const dot of turningPoints) assert.ok(scene.labels.some((label) => label.id === dot.id), `a turning point is labelled at ${screen.widthPx}`);
    }
  }
  assert.equal(sceneOf(['y = x^2 - 4']).scene.hasUnlabelledPoints, false);
  const crowded = sceneOf(['y = e^(-x) sin x'], { widthPx: 320, heightPx: 371, window: { left: -20, right: 20, bottom: -2, top: 2 } }).scene;
  assert.equal(crowded.hasUnlabelledPoints, true);
  assert.ok(crowded.dots.length > crowded.labels.length);
});

test('every dot is on its own curve', () => {
  for (const texts of [['y = x^3 - 4x'], ['y = (x^2 - 1)/(x - 2)'], ['y = |x - 2| + 1'], ['y = sin x', 'y = x/2']]) {
    const { scene } = sceneOf(texts);
    assert.ok(scene.dots.length > 0);
    for (const dot of scene.dots) {
      const box = { left: dot.x - 1, top: dot.y - 1, width: 2, height: 2 };
      assert.ok(crossesAny(box, scene.outlines.filter(({ line }) => line === dot.line).map(({ points }) => points)), `${texts.join('; ')}: ${scene.details.get(dot.id) ?? ''}`);
    }
  }
});

test('asymptotes are drawn where their equations say', () => {
  const { scene, view } = sceneOf(['y = 1/(x - 1) + 2'], { window: { left: -4, right: 6, bottom: -3, top: 7 } });
  const to = mappingOf(view);
  const [top, bottom, from, end] = placesIn(scene.asymptotes);
  const upright = [top, bottom].map((place) => place?.x ?? NaN);
  const level = [from, end].map((place) => place?.y ?? NaN);
  assert.ok(upright.every((x) => isNear(x, to.x(1), 0.1)), `x = 1 is drawn at ${upright.join(' and ')}, not ${to.x(1)}`);
  assert.ok(level.every((y) => isNear(y, to.y(2), 0.1)), `y = 2 is drawn at ${level.join(' and ')}, not ${to.y(2)}`);
});

test('K2 a sketch shows holes as open circles, and corners', () => {
  const holed = sceneOf(['y = (x^2 - 1)/(x - 1)'], { isSketch: true });
  const hole = holed.scene.dots.find((dot) => dot.hollow);
  assert.ok(hole !== undefined, 'the hole has an open circle');
  assert.ok(isNear(hole.x, mappingOf(holed.view).x(1), 0.1) && isNear(hole.y, mappingOf(holed.view).y(2), 0.1));
  assert.ok(wordsOf(holed.scene).includes('(1, 2)'));
  assert.equal(holed.scene.dots.filter((dot) => dot.hollow).length, 1, 'and nothing else has');
  const cornered = sceneOf(['y = |x - 2| + 1'], { isSketch: true }).scene;
  assert.ok(wordsOf(cornered).includes('(2, 1)'));
});

test('E6 the chosen curve has all its labels, the others dots alone, except where curves meet', () => {
  const lines = ['y = x^2 - 4', 'y = x + 2'];
  const window = { left: -6, right: 6, bottom: -6, top: 8 };
  const first = sceneOf(lines, { window }).scene;
  for (const words of ['min (0, \u22124)', '(\u22122, 0)', '(2, 0)', '(3, 5)']) assert.ok(wordsOf(first).includes(words), words);
  assert.ok(!wordsOf(first).includes('(0, 2)'), 'the y-intercept of the other line has no label');
  assert.ok(first.dots.some((dot) => first.details.get(dot.id) === 'y-intercept (0, 2)'), 'but it has its dot, which still says what it is');
  const second = sceneOf(lines, { selectedLine: 1, window }).scene;
  assert.ok(wordsOf(second).includes('(0, 2)'));
  assert.ok(!wordsOf(second).some((words) => words.startsWith('min')));
});

test('E6 a place that belongs to two curves has one dot and one label', () => {
  // Every meeting is given, marked or not.
  const meeting: Spot = { line: 0, x: -2, y: 0, hollow: false, kinds: [], where: '(\u22122, 0)', short: '(\u22122, 0)', full: 'The curves meet at (\u22122, 0)' };
  for (const selectedLine of [0, 1]) {
    const { scene, view } = sceneOf(['y = x^2 - 4', 'y = x + 2'], { selectedLine, changeFeatures: (found) => ({ ...found, meetings: [...found.meetings, meeting] }) });
    const place = { x: mappingOf(view).x(-2), y: mappingOf(view).y(0) };
    const dots = scene.dots.filter((dot) => Math.hypot(dot.x - place.x, dot.y - place.y) < 2);
    assert.equal(dots.length, 1);
    assert.equal(wordsOf(scene).filter((words) => words === '(\u22122, 0)').length, 1);
    const says = scene.details.get(dots[0]?.id ?? '') ?? '';
    assert.ok(says.includes('Root') && says.includes('The curves meet at'), says);
  }
});

test('4.4 the edge of a region is solid or dashed by its sign, whatever its number', () => {
  const { scene } = sceneOf(['y >= x', 'y <= 3', 'y < 4 - x', 'y > -2']);
  const looks = [0, 1, 2, 3].map((line) => [...new Set(scene.curves.filter((curve) => curve.line === line).map((curve) => curve.look))]);
  assert.deepEqual(looks, [['boundary'], ['boundary'], ['boundary-strict'], ['boundary-strict']]);
});

test('circles, regions and other equations have their equation on the graph, a region inside itself', () => {
  const circle = sceneOf(['x^2 + y^2 = 9']).scene;
  assert.ok(wordsOf(circle).includes('x\u00b2 + y\u00b2 = 9'), wordsOf(circle).join('; '));
  const { scene, view } = sceneOf(['y < x + 1', 'y >= x^2 - 4']);
  const to = mappingOf(view);
  const centreOf = (words: string): Place => {
    const label = scene.labels.find(({ text }) => text === words);
    assert.ok(label !== undefined, `${words} in ${wordsOf(scene).join('; ')}`);
    return { x: to.plotX(label.rect.left + label.rect.width / 2), y: to.plotY(label.rect.top + label.rect.height / 2) };
  };
  const line = centreOf('y < x + 1');
  assert.ok(line.y < line.x + 1 && !(line.y >= line.x ** 2 - 4), 'in its own region and not the other');
  const curve = centreOf('y \u2265 x\u00b2 \u2212 4');
  assert.ok(curve.y >= curve.x ** 2 - 4 && !(curve.y < curve.x + 1));
  assert.ok(!sceneOf(['y = x^2']).scene.labels.some((label) => label.kind === 'equation'));
});

test('axis numbers are never struck through, nor repeated beside a label', () => {
  for (const texts of [['y = 1/(x - 1) + 2'], ['y = x^2 - 4'], ['y = sin x'], ['y = x^3 - 4x'], ['y = x', 'y = x^2 - 1']]) {
    const { scene } = sceneOf(texts);
    const curves = scene.outlines.map(({ points }) => points);
    const asymptotes = placesIn(scene.asymptotes);
    const dashed = asymptotes.flatMap((from, index) => (index % 2 === 0 ? [[from, asymptotes[index + 1] ?? from]] : []));
    for (const tick of scene.tickTexts) assert.ok(!crossesAny(tickBox(tick), [...curves, ...dashed]), `${texts.join('; ')}: the number ${tick.text}`);
  }
  const { scene } = sceneOf(['y = x^2 - 4']);
  assert.ok(wordsOf(scene).includes('(2, 0)'));
  const underAxis = scene.tickTexts.filter((tick) => tick.anchor === 'middle').map((tick) => tick.text);
  assert.ok(!underAxis.includes('2') && underAxis.includes('4'), underAxis.join(' '));
});

test('a number the curve runs through goes to the other side of its axis', () => {
  const { scene, view } = sceneOf(['y = -x'], { window: { left: -5, right: 5, bottom: -5, top: 5 } });
  const zero = mappingOf(view);
  const tick = scene.tickTexts.find(({ x, y }) => Math.abs(x - zero.x(0)) < 20 && Math.abs(y - zero.y(0)) < 25);
  assert.equal(tick, undefined, 'the origin has a label, so no 0');
  const moved = sceneOf(['x = -0.1 - y/40'], { window: { left: -5, right: 5, bottom: -5, top: 5 } });
  const right = moved.scene.tickTexts.filter(({ anchor }) => anchor === 'start').map(({ text }) => text);
  assert.ok(right.includes('1') && right.includes('2'), right.join(' '));
});

test('sin(\u03c0x) has whole numbers along its axis, and sin x has \u03c0', () => {
  const numbers = (text: string, unit: AngleUnit = 'radians'): readonly string[] => sceneOf([text], { unit, window: { left: -4.5, right: 4.5, bottom: -9, top: -4 } }).scene.tickTexts.map((tick) => tick.text);
  assert.ok(!numbers('y = sin(pi x)').some((text) => text.includes('\u03c0')));
  assert.ok(numbers('y = sin(pi x)').includes('3'));
  assert.ok(!numbers('y = cos(2 pi x) + 1').some((text) => text.includes('\u03c0')));
  for (const text of ['y = sin x', 'y = sin(x + pi/2)', 'y = sin(2x)', 'y = ln(sin x)']) assert.ok(numbers(text).some((number) => number.includes('\u03c0')), text);
});

test('Fit keeps marked points, and room for a label, clear of the buttons at the top and bottom', () => {
  for (const [text, unit] of [['y = sin x', 'radians'], ['y = 3sin(2x) + 10', 'radians'], ['y = x^2 - 4', 'radians'], ['y = sin x', 'degrees']] as const) {
    for (const size of [{ widthPx: 390, heightPx: 490 }, { widthPx: 320, heightPx: 371 }, { widthPx: 844, heightPx: 288 }]) {
      const lines = prepareLines([text], unit, {});
      const view = fittedClearOfButtons(size, (clear) => fittedView(lines, {}, unit, clear));
      const to = mappingOf(view);
      assert.deepEqual([view.widthPx, view.heightPx], [size.widthPx, size.heightPx]);
      const spots = findAllFeatures(lines, {}, view).byLine[0]?.spots ?? [];
      assert.ok(spots.length > 0);
      for (const spot of spots) assert.ok(to.y(spot.y) >= 80 && to.y(spot.y) <= size.heightPx - 80, `${text} at ${size.widthPx}: ${spot.full} is at ${to.y(spot.y)}`);
    }
  }
});

test('Fit keeps equal scales, and leaves a tall graph as it was', () => {
  const lines = prepareLines(['r = 1 + 2cos \u03b8'], 'radians', {});
  const low = fittedClearOfButtons({ widthPx: 390, heightPx: 380 }, (clear) => fittedView(lines, {}, 'radians', clear));
  assert.ok(isNear((low.right - low.left) / low.widthPx, (low.top - low.bottom) / low.heightPx, 1e-9));
  const tall = { widthPx: 940, heightPx: 800 };
  assert.deepEqual(fittedClearOfButtons(tall, (clear) => fittedView(lines, {}, 'radians', clear)), fittedView(lines, {}, 'radians', tall));
});

test('K2 a sketch on a small phone keeps the crossing points of 1/(x - 1) + 2, clear of O', () => {
  const size = { widthPx: 390, heightPx: 385 };
  const lines = prepareLines(['y = 1/(x - 1) + 2'], 'radians', {});
  const window = fittedClearOfButtons(size, (clear) => fittedView(lines, {}, 'radians', clear));
  const { scene } = sceneOf(['y = 1/(x - 1) + 2'], { ...size, window, isSketch: true });
  assert.deepEqual(['(0, 1)', '(1/2, 0)', 'x = 1', 'y = 2'].filter((words) => !wordsOf(scene).includes(words)), []);
  assert.equal(scene.hasUnlabelledPoints, false);
  const letters = scene.tickTexts.map(tickBox);
  assert.equal(scene.tickTexts.filter(({ text }) => text === 'O').length, 1);
  for (const { rect, text } of scene.labels) assert.ok(!letters.some((letter) => rectsOverlap(letter, rect)), text);
});
