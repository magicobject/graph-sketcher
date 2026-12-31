// Turns the curves, the window and the features into everything there is to draw, in pixels (spec 5.1). Pure: no page,
// so it is tested in node. render.ts puts a scene on the screen.
import { sampleCartesian, sampleImplicit, sampleParametric, samplePolar, sampleRegion, sampleSideways } from '../core/sample.ts';
import { axisTicks, type Tick } from '../core/view.ts';
import type { AngleUnit, CurvePiece, ParameterValues, Point, Viewport } from '../core/types.ts';
import type { AsymptoteLine, FeatureSet, Spot } from './features.ts';
import { placeLabels, rectsOverlap, type LabelRequest, type Place, type PlacedLabel, type Rect, type Side } from './labels.ts';
import { hasWaves, type PreparedLine } from './prepare.ts';
import { createMemory } from './remember.ts';
import { traceReading } from './trace.ts';

export interface SceneInput {
  /** What to draw: for a line with a mistake in it, the last good reading of it. */
  readonly lines: readonly PreparedLine[];
  readonly selectedLine: number;
  readonly parameters: ParameterValues;
  readonly view: Viewport;
  readonly features: FeatureSet;
  readonly angleUnit: AngleUnit;
  readonly isSketch: boolean;
  readonly hidesNegativeR: boolean;
  /** The trace dot on the selected curve: x, or y, the angle or t, by the kind of curve. */
  readonly traceAt: number | null;
  /** While a polar curve is being played: the angle reached. */
  readonly playAngle: number | null;
  readonly fontPx: number;
  /** The width of a label in pixels. The page measures; tests estimate. */
  readonly textWidth: (text: string) => number;
  /** Where buttons sit on top of the graph, so that no label goes under one. */
  readonly reserved: readonly Rect[];
}

export interface TickText { readonly x: number; readonly y: number; readonly text: string; readonly anchor: 'start' | 'middle' | 'end' }
export interface CurvePath { readonly line: number; readonly d: string; readonly look: 'curve' | 'negative-r' | 'boundary-strict' }
export interface Dot { readonly x: number; readonly y: number; readonly line: number; readonly hollow: boolean; readonly id: string }

export interface SceneLabel extends PlacedLabel {
  readonly line: number | null;
  readonly kind: 'feature' | 'asymptote' | 'trace' | 'note' | 'axis';
}

export interface TraceMark { readonly x: number; readonly y: number; readonly line: number; readonly at: number; readonly words: string }

export interface Scene {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly grid: string;
  /** Circles and rays, for a polar curve. */
  readonly polarGrid: { readonly circles: readonly { readonly x: number; readonly y: number; readonly r: number }[]; readonly rays: string } | null;
  readonly axes: string;
  readonly arrows: string;
  readonly tickTexts: readonly TickText[];
  readonly regions: readonly { readonly line: number; readonly d: string }[];
  readonly asymptotes: string;
  readonly curves: readonly CurvePath[];
  readonly dots: readonly Dot[];
  readonly labels: readonly SceneLabel[];
  readonly trace: TraceMark | null;
  readonly ray: string | null;
  /** For finding what was touched: what each dot or label says in full, and where the curves run. */
  readonly details: ReadonlyMap<string, string>;
  readonly outlines: readonly { readonly line: number; readonly points: readonly Place[] }[];
  /** Said beside the graph, such as that r is negative on part of a curve. */
  readonly notes: readonly string[];
}

export const NEGATIVE_R_NOTE = 'r is negative here: the point is on the opposite side';

/** At least this far apart, so that the numbers on the axes never crowd. */
const X_MARK_GAP_PX = 64;
const Y_MARK_GAP_PX = 44;
const POLAR_RING_GAP_PX = 44;
const RAY_STEP = Math.PI / 6;

export interface Mapping {
  readonly x: (value: number) => number;
  readonly y: (value: number) => number;
  readonly plotX: (px: number) => number;
  readonly plotY: (px: number) => number;
}

export function mappingOf({ left, right, bottom, top, widthPx, heightPx }: Viewport): Mapping {
  const across = widthPx / (right - left);
  const up = heightPx / (top - bottom);
  return {
    x: (value) => (value - left) * across,
    y: (value) => (top - value) * up,
    plotX: (px) => left + px / across,
    plotY: (px) => top - px / up,
  };
}

const round = (value: number): number => Math.round(value * 10) / 10;

function pathThrough(points: readonly Place[]): string {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'}${round(point.x)} ${round(point.y)}`).join('');
}

const segment = (x1: number, y1: number, x2: number, y2: number): string => `M${round(x1)} ${round(y1)}L${round(x2)} ${round(y2)}`;

/** The marks along x: multiples of \u03c0 or of 90 degrees when there are waves to mark. */
function xStyle(lines: readonly PreparedLine[], unit: AngleUnit): 'decimal' | 'pi' | 'degrees' {
  const isWavy = lines.some((line) => line.status === 'ready' && line.drawable.kind === 'cartesian' && hasWaves(line.drawable.expr));
  return !isWavy ? 'decimal' : unit === 'degrees' ? 'degrees' : 'pi';
}

const inRealMinus = (label: string): string => label.replace('-', '\u2212');

interface AxisParts {
  readonly grid: string;
  readonly axes: string;
  readonly arrows: string;
  readonly tickTexts: readonly TickText[];
  readonly soft: readonly Rect[];
}

function axisParts(input: SceneInput, to: Mapping, isPolar: boolean): AxisParts {
  const { view, fontPx, isSketch, textWidth } = input;
  const { widthPx, heightPx } = view;
  const xTicks = isSketch ? [] : axisTicks(view.left, view.right, widthPx, xStyle(input.lines, input.angleUnit), X_MARK_GAP_PX);
  const yTicks = isSketch ? [] : axisTicks(view.bottom, view.top, heightPx, 'decimal', Y_MARK_GAP_PX);
  const originX = to.x(0);
  const originY = to.y(0);
  const grid = isPolar ? '' : [
    ...xTicks.map((tick) => segment(to.x(tick.value), 0, to.x(tick.value), heightPx)),
    ...yTicks.map((tick) => segment(0, to.y(tick.value), widthPx, to.y(tick.value))),
  ].join('');
  const hasXAxis = originY >= 0 && originY <= heightPx;
  const hasYAxis = originX >= 0 && originX <= widthPx;
  const axes = (hasXAxis ? segment(0, originY, widthPx, originY) : '') + (hasYAxis ? segment(originX, 0, originX, heightPx) : '');
  const arrows = !isSketch ? '' :
    (hasXAxis ? `M${widthPx - 10} ${round(originY - 5)}L${widthPx} ${round(originY)}L${widthPx - 10} ${round(originY + 5)}` : '')
    + (hasYAxis ? `M${round(originX - 5)} 10L${round(originX)} 0L${round(originX + 5)} 10` : '');

  // Numbers stay on screen when their axis has gone off it.
  const labelY = Math.max(fontPx, Math.min(originY + fontPx + 3, heightPx - 6));
  const isPinnedLeft = originX < 3 * fontPx;
  const labelX = Math.max(6, Math.min(isPinnedLeft ? originX + 7 : originX - 7, widthPx - 6));
  const isShown = (tick: Tick): boolean => Math.abs(tick.value) > 1e-12;
  const tickTexts: TickText[] = [
    ...xTicks.filter(isShown).map((tick): TickText => ({ x: to.x(tick.value), y: labelY, text: inRealMinus(tick.label), anchor: 'middle' }))
      .filter((text) => text.x > 12 && text.x < widthPx - 12),
    ...yTicks.filter(isShown).map((tick): TickText => ({ x: labelX, y: to.y(tick.value) + fontPx * 0.33, text: inRealMinus(tick.label), anchor: isPinnedLeft ? 'start' : 'end' }))
      .filter((text) => text.y > fontPx && text.y < heightPx - 4),
  ];
  if (hasXAxis && hasYAxis) {
    tickTexts.push({ x: originX - 7, y: originY + fontPx + 3, text: isSketch ? 'O' : '0', anchor: 'end' });
  }
  if (isSketch) {
    if (hasXAxis) tickTexts.push({ x: widthPx - 8, y: originY + fontPx + 6, text: 'x', anchor: 'end' });
    if (hasYAxis) tickTexts.push({ x: originX + 10, y: fontPx, text: 'y', anchor: 'start' });
  }
  const soft: Rect[] = [];
  if (hasXAxis) soft.push({ left: 0, top: originY - 2, width: widthPx, height: 4 });
  if (hasYAxis) soft.push({ left: originX - 2, top: 0, width: 4, height: heightPx });
  return { grid, axes, arrows, tickTexts: tickTexts.map((text) => ({ ...text, x: round(text.x), y: round(text.y) })), soft };
}

function tickBox({ x, y, text, anchor }: TickText, fontPx: number, textWidth: (text: string) => number): Rect {
  const width = textWidth(text);
  const left = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2;
  return { left, top: y - fontPx * 0.85, width, height: fontPx * 1.1 };
}

function polarGridFor(view: Viewport, to: Mapping): { readonly grid: NonNullable<Scene['polarGrid']>; readonly labels: readonly LabelRequest[] } {
  const pxPerUnit = view.widthPx / (view.right - view.left);
  const centre = { x: to.x(0), y: to.y(0) };
  const corners = [[view.left, view.bottom], [view.left, view.top], [view.right, view.bottom], [view.right, view.top]] as const;
  const furthest = Math.max(...corners.map(([x, y]) => Math.hypot(x, y)));
  const rings = axisTicks(0, furthest, furthest * pxPerUnit, 'decimal', POLAR_RING_GAP_PX).filter((tick) => tick.value > 0);
  const reach = furthest * pxPerUnit;
  const angles = Array.from({ length: 12 }, (_, index) => index * RAY_STEP);
  const rays = angles.map((angle) => segment(centre.x, centre.y, centre.x + reach * Math.cos(angle), centre.y - reach * Math.sin(angle))).join('');
  const names = ['0', '\u03c0/6', '\u03c0/3', '\u03c0/2', '2\u03c0/3', '5\u03c0/6', '\u03c0', '7\u03c0/6', '4\u03c0/3', '3\u03c0/2', '5\u03c0/3', '11\u03c0/6'];
  const labelRadius = 0.42 * Math.min(view.widthPx, view.heightPx);
  const labels = angles.flatMap((angle, index): readonly LabelRequest[] => {
    // The axes already show 0, \u03c0/2, \u03c0 and 3\u03c0/2.
    if (index % 3 === 0) return [];
    const anchor = { x: centre.x + labelRadius * Math.cos(angle), y: centre.y - labelRadius * Math.sin(angle) };
    return [{ id: `ray-${index}`, anchors: [anchor], texts: [names[index] ?? ''], side: angle < Math.PI ? 'above' : 'below', isImportant: false }];
  });
  return { grid: { circles: rings.map((tick) => ({ x: round(centre.x), y: round(centre.y), r: round(tick.value * pxPerUnit) })), rays }, labels };
}

interface Drawn {
  readonly paths: readonly CurvePath[];
  readonly regions: Scene['regions'];
  readonly outlines: readonly { readonly line: number; readonly points: readonly Place[] }[];
  readonly negativeMiddle: Place | null;
}

/** One curve in pixels. A polar curve being played stops at the angle reached. */
function drawLine(prepared: PreparedLine, line: number, input: SceneInput, to: Mapping): Drawn {
  const nothing: Drawn = { paths: [], regions: [], outlines: [], negativeMiddle: null };
  if (prepared.status !== 'ready') return nothing;
  const { drawable } = prepared;
  const { view, parameters } = input;
  const onScreen = (points: readonly Point[]): readonly Place[] => points.map((point) => ({ x: to.x(point.x), y: to.y(point.y) }));
  const fromPieces = (pieces: readonly CurvePiece[], look: CurvePath['look'] = 'curve'): Drawn => {
    const shownPieces = pieces.filter((piece) => !(input.hidesNegativeR && piece.part === 'negative-r'));
    const screen = shownPieces.map((piece) => ({ part: piece.part, points: onScreen(piece.points) }));
    const paths = screen.map((piece): CurvePath => ({ line, d: pathThrough(piece.points), look: piece.part === 'negative-r' ? 'negative-r' : look }));
    const negative = screen.filter((piece) => piece.part === 'negative-r').sort((a, b) => b.points.length - a.points.length)[0];
    return { paths, regions: [], outlines: screen.map((piece) => ({ line, points: piece.points })), negativeMiddle: negative?.points[Math.floor(negative.points.length / 2)] ?? null };
  };
  switch (drawable.kind) {
    case 'cartesian': return fromPieces(sampleCartesian(drawable.expr, parameters, view));
    case 'sideways': return fromPieces(sampleSideways(drawable.expr, parameters, drawable.domain, view));
    case 'polar': {
      const upTo = line === input.selectedLine && input.playAngle !== null ? Math.min(input.playAngle, drawable.range.to) : drawable.range.to;
      return fromPieces(upTo > drawable.range.from ? samplePolar(drawable.expr, parameters, { ...drawable.range, to: upTo }, view) : []);
    }
    case 'parametric': return fromPieces(sampleParametric(drawable.x, drawable.y, parameters, drawable.range, view));
    case 'polar-line': {
      if (!Number.isFinite(drawable.angle)) return nothing;
      const reach = Math.hypot(Math.max(Math.abs(view.left), Math.abs(view.right)), Math.max(Math.abs(view.bottom), Math.abs(view.top)));
      const end = { x: reach * Math.cos(drawable.angle), y: reach * Math.sin(drawable.angle) };
      return fromPieces([{ points: [{ x: 0, y: 0 }, end], part: 'normal' }]);
    }
    case 'implicit': return fromPieces(sampleImplicit(drawable.left, drawable.right, parameters, view));
    case 'region': {
      const { inside, boundary } = sampleRegion(drawable.left, drawable.relation, drawable.right, parameters, view);
      const isStrict = drawable.relation === 'less' || drawable.relation === 'greater';
      // All the polygons go in one path, or the edges between them would show.
      const d = inside.map((polygon) => `${pathThrough(onScreen(polygon))}Z`).join('');
      return { ...fromPieces(boundary, isStrict ? 'boundary-strict' : 'curve'), regions: d === '' ? [] : [{ line, d }] };
    }
    case 'point': return nothing;
    default: {
      const unreachable: never = drawable;
      return unreachable;
    }
  }
}

function asymptotePath({ shape }: AsymptoteLine, view: Viewport, to: Mapping): readonly [Place, Place] | null {
  if (shape.kind === 'upright') {
    const x = to.x(shape.at);
    return x < 0 || x > view.widthPx ? null : [{ x, y: 0 }, { x, y: view.heightPx }];
  }
  const middle = (view.left + view.right) / 2;
  const from = shape.side === 'right' ? middle : view.left;
  const end = shape.side === 'left' ? middle : view.right;
  const at = (x: number): Place => ({ x: to.x(x), y: to.y(shape.gradient * x + shape.intercept) });
  return [at(from), at(end)];
}

/** Places along an asymptote where its equation may go, nearest an edge first. */
function asymptoteAnchors([from, end]: readonly [Place, Place], view: Viewport, isUpright: boolean): readonly Place[] {
  const shares = isUpright ? [0.06, 0.15, 0.94, 0.85, 0.28, 0.72] : [0.94, 0.86, 0.06, 0.14, 0.75, 0.25, 0.6, 0.4];
  return shares.map((share) => ({ x: from.x + (end.x - from.x) * share, y: from.y + (end.y - from.y) * share }))
    .filter((place) => place.x >= 0 && place.x <= view.widthPx && place.y >= 0 && place.y <= view.heightPx);
}

const sideFor = (spot: Spot): Side => {
  if (spot.kinds.includes('turning-point')) return spot.short.startsWith('max') ? 'above' : 'below';
  if (spot.kinds.includes('root')) return 'above-left';
  if (spot.kinds.includes('y-intercept')) return 'right';
  return 'above-right';
};

const SKETCH_KINDS = new Set(['root', 'y-intercept', 'turning-point']);

interface Marked {
  readonly dots: readonly Dot[];
  readonly requests: readonly { readonly request: LabelRequest; readonly line: number; readonly kind: SceneLabel['kind'] }[];
  readonly details: ReadonlyMap<string, string>;
  readonly asymptotes: string;
  readonly asymptoteOutlines: readonly (readonly Place[])[];
}

function marks(input: SceneInput, to: Mapping): Marked {
  const { view, features, isSketch, selectedLine } = input;
  const dots: Dot[] = [];
  const requests: { request: LabelRequest; line: number; kind: SceneLabel['kind']; rank: number }[] = [];
  const details = new Map<string, string>();
  const asymptoteOutlines: (readonly Place[])[] = [];
  let asymptotes = '';
  const isOnScreen = (place: Place): boolean => place.x >= -1 && place.x <= view.widthPx + 1 && place.y >= -1 && place.y <= view.heightPx + 1;

  const addSpot = (spot: Spot, id: string, isSelected: boolean): void => {
    if (isSketch && !spot.kinds.some((kind) => SKETCH_KINDS.has(kind))) return;
    const place = { x: to.x(spot.x), y: to.y(spot.y) };
    if (!isOnScreen(place)) return;
    dots.push({ ...place, line: spot.line, hollow: spot.hollow, id });
    details.set(id, spot.full);
    // An exam sketch gives coordinates alone, without "max" or "min" (spec 3, K2).
    const texts = isSketch ? [spot.where] : isSelected && spot.short !== spot.where ? [spot.short, spot.where] : [spot.where];
    const importance = spot.kinds.includes('turning-point') ? 0 : spot.kinds.includes('root') ? 1 : 2;
    requests.push({ request: { id, anchors: [place], texts, side: sideFor(spot), isImportant: isSketch || isSelected }, line: spot.line, kind: 'feature', rank: (isSelected ? 0 : 10) + importance });
  };

  features.byLine.forEach((found, line) => {
    if (found === null || input.lines[line]?.status !== 'ready') return;
    const isSelected = line === selectedLine;
    found.asymptotes.forEach((asymptote, index) => {
      const ends = asymptotePath(asymptote, view, to);
      if (ends === null) return;
      const id = `asymptote-${line}-${index}`;
      asymptotes += segment(ends[0].x, ends[0].y, ends[1].x, ends[1].y);
      asymptoteOutlines.push(ends);
      details.set(id, asymptote.full);
      const isUpright = asymptote.shape.kind === 'upright';
      const anchors = asymptoteAnchors(ends, view, isUpright);
      requests.push({ request: { id, anchors, texts: [asymptote.equation], side: isUpright ? 'right' : 'above', isImportant: true }, line, kind: 'asymptote', rank: isSelected ? 3 : 13 });
    });
    found.spots.forEach((spot, index) => addSpot(spot, `spot-${line}-${index}`, isSelected));
  });
  const isDotted = (spot: Spot): boolean => dots.some((dot) => Math.hypot(dot.x - to.x(spot.x), dot.y - to.y(spot.y)) < 0.01);
  if (!isSketch) features.meetings.forEach((spot, index) => isDotted(spot) || addSpot(spot, `meeting-${index}`, false));

  input.lines.forEach((prepared, line) => {
    if (prepared.status !== 'ready' || prepared.drawable.kind !== 'point') return;
    const { x, y } = prepared.drawable;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const reading = traceReading(prepared, input.parameters, 0);
    if (reading === null) return;
    const place = { x: to.x(x), y: to.y(y) };
    const id = `point-${line}`;
    dots.push({ ...place, line, hollow: false, id });
    details.set(id, `Point ${reading.where}`);
    requests.push({ request: { id, anchors: [place], texts: [reading.where], side: 'above-right', isImportant: true }, line, kind: 'feature', rank: 1 });
  });

  requests.sort((first, second) => first.rank - second.rank);
  return { dots, requests, details, asymptotes, asymptoteOutlines };
}

const drawnBefore = createMemory<Drawn>();

export function buildScene(input: SceneInput): Scene {
  const { view, lines, selectedLine, fontPx, textWidth, parameters } = input;
  const to = mappingOf(view);
  const selected = lines[selectedLine];
  const isPolar = !input.isSketch && selected?.status === 'ready' && (selected.drawable.kind === 'polar' || selected.drawable.kind === 'polar-line');
  const axis = axisParts(input, to, isPolar);
  const polar = isPolar ? polarGridFor(view, to) : null;
  // The chosen curve is drawn last, on top.
  const order = lines.map((_, line) => line).sort((a, b) => Number(a === selectedLine) - Number(b === selectedLine));
  const drawn = order.flatMap((line) => {
    const prepared = lines[line];
    return prepared === undefined ? [] : [drawnBefore(line, [prepared, view, parameters, input.hidesNegativeR, line === selectedLine ? input.playAngle : null], () => drawLine(prepared, line, input, to))];
  });
  const curves = drawn.flatMap((curve) => curve.paths);
  const outlines = drawn.flatMap((curve) => curve.outlines);
  const marked = marks(input, to);
  const notes: string[] = [];

  const reading = selected?.status === 'ready' && input.traceAt !== null ? traceReading(selected, parameters, input.traceAt, input.features.byLine[selectedLine]?.asymptotes) : null;
  const trace = reading === null || input.traceAt === null ? null
    : { x: to.x(reading.x), y: to.y(reading.y), line: selectedLine, at: input.traceAt, words: reading.words };

  let ray: string | null = null;
  if (input.playAngle !== null && selected?.status === 'ready' && selected.drawable.kind === 'polar') {
    const reach = Math.hypot(view.widthPx, view.heightPx);
    ray = segment(to.x(0), to.y(0), to.x(0) + reach * Math.cos(input.playAngle), to.y(0) - reach * Math.sin(input.playAngle));
  }

  const requests: { request: LabelRequest; line: number | null; kind: SceneLabel['kind'] }[] = [];
  if (trace !== null && reading !== null) {
    requests.push({ request: { id: 'trace', anchors: [{ x: trace.x, y: trace.y }], texts: reading.labels, side: 'above-right', isImportant: true }, line: selectedLine, kind: 'trace' });
  }
  requests.push(...marked.requests);
  const negative = drawn.map((curve) => curve.negativeMiddle).find((place) => place !== null) ?? null;
  if (negative !== null) {
    notes.push(`Dashed: ${NEGATIVE_R_NOTE}.`);
    requests.push({ request: { id: 'negative-r', anchors: [negative], texts: [NEGATIVE_R_NOTE, 'r < 0'], side: 'above-right', isImportant: false }, line: selectedLine, kind: 'note' });
  }
  for (const request of polar?.labels ?? []) requests.push({ request, line: null, kind: 'axis' });

  const dotBoxes = marked.dots.map((dot) => ({ left: dot.x - 5, top: dot.y - 5, width: 10, height: 10 }));
  // An axis number under a dot is left out: the dot's own label says where it is.
  const tickTexts = axis.tickTexts.filter((text) => text.text === 'O' || text.text === 'x' || text.text === 'y'
    || !dotBoxes.some((dot) => rectsOverlap(dot, tickBox(text, fontPx, textWidth))));
  const tickRects = tickTexts.map((text) => tickBox(text, fontPx, textWidth));
  const placed = placeLabels(
    requests.map(({ request }) => request),
    { lines: [...outlines.map((outline) => outline.points), ...marked.asymptoteOutlines], rects: [...input.reserved, ...dotBoxes, ...tickRects], soft: axis.soft },
    { width: textWidth, height: Math.ceil(fontPx * 1.25) },
    view.widthPx, view.heightPx,
  );
  const byId = new Map(requests.map((entry) => [entry.request.id, entry]));
  const labels = placed.map((label): SceneLabel => ({ ...label, line: byId.get(label.id)?.line ?? null, kind: byId.get(label.id)?.kind ?? 'note' }));
  // A sketch keeps only the dots that have their coordinates written.
  const dots = input.isSketch ? marked.dots.filter((dot) => labels.some((label) => label.id === dot.id)) : marked.dots;

  return {
    widthPx: view.widthPx, heightPx: view.heightPx,
    grid: input.isSketch ? '' : axis.grid,
    polarGrid: polar?.grid ?? null,
    axes: axis.axes, arrows: axis.arrows, tickTexts,
    regions: drawn.flatMap((curve) => curve.regions),
    asymptotes: marked.asymptotes, curves, dots, labels, trace, ray,
    details: marked.details, outlines, notes,
  };
}
