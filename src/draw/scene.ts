// Turns the curves, the window and the features into everything there is to draw, in pixels (spec 5.1). Pure: no page,
// so it is tested in node. render.ts puts a scene on the screen.
import { sampleCartesian, sampleImplicit, sampleParametric, samplePolar, sampleRegion, sampleSideways } from '../core/sample.ts';
import { axisTicks, type Tick } from '../core/view.ts';
import { compile, compileInXAndY } from '../core/evaluate.ts';
import type { AngleUnit, CurvePiece, Expr, ParameterValues, Point, Relation, Viewport } from '../core/types.ts';
import type { AsymptoteLine, FeatureSet, Spot } from './features.ts';
import { crossingsOf, placeLabels, rectsOverlap, segmentCrosses, type LabelRequest, type Place, type PlacedLabel, type Rect, type Side } from './labels.ts';
import { hasWaves, visit, type PreparedLine } from './prepare.ts';
import { createMemory } from './remember.ts';
import { traceReading } from './trace.ts';
import { equationOf } from './words.ts';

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

/** In an exam the line style is the answer (spec 4.4): solid for \u2264 and \u2265, long dashes for < and >. */
export type RegionEdge = 'boundary' | 'boundary-strict';
export const edgeOf = (relation: Relation): RegionEdge => (relation === 'less' || relation === 'greater' ? 'boundary-strict' : 'boundary');

export interface TickText { readonly x: number; readonly y: number; readonly text: string; readonly anchor: 'start' | 'middle' | 'end' }
export interface CurvePath { readonly line: number; readonly d: string; readonly look: 'curve' | 'negative-r' | RegionEdge }
export interface Dot { readonly x: number; readonly y: number; readonly line: number; readonly hollow: boolean; readonly id: string }

export interface SceneLabel extends PlacedLabel {
  readonly line: number | null;
  readonly kind: 'feature' | 'asymptote' | 'trace' | 'equation' | 'note' | 'axis';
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
  /** True when a label had no room: the page says so (spec 3, K3). */
  readonly hasUnlabelledPoints: boolean;
}

export const NEGATIVE_R_NOTE = 'r is negative here: the point is on the opposite side';

/** At least this far apart, so that the numbers on the axes never crowd. */
const X_MARK_GAP_PX = 64;
const Y_MARK_GAP_PX = 44;
const CLOSER_GAP_SHARE = 0.55;
/** An axis with one number on it has no scale. */
const LEAST_NUMBERS = 2;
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

/** True for sin(\u03c0x) and the like, which reach 0 at whole numbers or simple fractions of one, not at multiples of \u03c0. */
function hasWholeRoots(expr: Expr, parameters: ParameterValues): boolean {
  let isWhole = true;
  visit(expr, (part) => {
    // The wave itself, not something with a wave inside it.
    if (part.kind !== 'call' || !hasWaves(part) || hasWaves(part.argument)) return;
    const angle = compile(part.argument, 'x', parameters);
    const twelfthTurns = ((angle(1) - angle(0)) / Math.PI) * 12;
    isWhole &&= Math.abs(twelfthTurns) >= 1 && Math.abs(twelfthTurns - Math.round(twelfthTurns)) < 1e-9;
  });
  return isWhole;
}

/** The marks along x: multiples of \u03c0 or of 90 degrees when there are waves to mark. */
function xStyle(lines: readonly PreparedLine[], unit: AngleUnit, parameters: ParameterValues): 'decimal' | 'pi' | 'degrees' {
  const waves = lines.flatMap((line) => (line.status === 'ready' && line.drawable.kind === 'cartesian' && hasWaves(line.drawable.expr) ? [line.drawable.expr] : []));
  if (waves.length === 0) return 'decimal';
  if (unit === 'degrees') return 'degrees';
  return waves.every((wave) => hasWholeRoots(wave, parameters)) ? 'decimal' : 'pi';
}

const inRealMinus = (label: string): string => label.replace('-', '\u2212');

/** A number or letter by an axis, with the places it may go, best first. */
interface AxisText {
  /** Its point on the axis; null for the letters x and y. */
  readonly point: Place | null;
  readonly places: readonly TickText[];
  /** The letters of a sketch are always there; a number with no clear place is left out, but for the last two on its axis. */
  readonly isAlwaysShown: boolean;
  /** The axis it is a number on; null for letters, and for the 0 that both axes share. */
  readonly axis: 'x' | 'y' | null;
}

interface AxisParts {
  readonly grid: string;
  readonly axes: string;
  readonly arrows: string;
  readonly texts: readonly AxisText[];
  readonly lines: readonly Rect[];
}

/** 0 is written once, where the axes cross. */
const isNumbered = (tick: Tick): boolean => Math.abs(tick.value) > 1e-12;

function axisParts(input: SceneInput, to: Mapping, isPolar: boolean): AxisParts {
  const { view, fontPx, isSketch } = input;
  const { widthPx, heightPx } = view;
  const originX = to.x(0);
  const originY = to.y(0);
  /** Marks at the usual gap, or closer together where the buttons leave room for fewer than two numbers. */
  const marksWithRoom = (marksAt: (gapPx: number) => readonly Tick[], usualGapPx: number, placeOf: (tick: Tick) => Place): readonly Tick[] => {
    const hasRoom = (tick: Tick): boolean => {
      const { x, y } = placeOf(tick);
      return isNumbered(tick) && x > fontPx && x < widthPx - fontPx && y > fontPx && y < heightPx - fontPx
        && !input.reserved.some((button) => rectsOverlap(button, { left: x - fontPx, top: y - fontPx, width: 2 * fontPx, height: 2 * fontPx }));
    };
    const usual = marksAt(usualGapPx);
    return usual.filter(hasRoom).length >= LEAST_NUMBERS ? usual : marksAt(usualGapPx * CLOSER_GAP_SHARE);
  };
  const xTicks = isSketch ? [] : marksWithRoom((gapPx) => axisTicks(view.left, view.right, widthPx, xStyle(input.lines, input.angleUnit, input.parameters), gapPx), X_MARK_GAP_PX,
    (tick) => ({ x: to.x(tick.value), y: Math.max(fontPx, Math.min(originY + fontPx, heightPx - fontPx)) }));
  const yTicks = isSketch ? [] : marksWithRoom((gapPx) => axisTicks(view.bottom, view.top, heightPx, 'decimal', gapPx), Y_MARK_GAP_PX,
    (tick) => ({ x: Math.max(fontPx, Math.min(originX - fontPx, widthPx - fontPx)), y: to.y(tick.value) }));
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
  const below = originY + fontPx + 3;
  const above = originY - 7;
  const labelY = Math.max(fontPx, Math.min(below, heightPx - 6));
  const isPinnedLeft = originX < 3 * fontPx;
  const labelX = Math.max(6, Math.min(isPinnedLeft ? originX + 7 : originX - 7, widthPx - 6));
  const texts: AxisText[] = [
    ...xTicks.filter(isNumbered).map((tick): AxisText => {
      const text: TickText = { x: to.x(tick.value), y: labelY, text: inRealMinus(tick.label), anchor: 'middle' };
      return { point: { x: text.x, y: originY }, places: [text, ...(labelY === below ? [{ ...text, y: above }] : [])], isAlwaysShown: false, axis: 'x' };
    }).filter(({ point }) => point !== null && point.x > 12 && point.x < widthPx - 12),
    ...yTicks.filter(isNumbered).map((tick): AxisText => {
      const text: TickText = { x: labelX, y: to.y(tick.value) + fontPx * 0.33, text: inRealMinus(tick.label), anchor: isPinnedLeft ? 'start' : 'end' };
      const otherSide = labelX === originX - 7 ? [{ ...text, x: originX + 7, anchor: 'start' as const }] : [];
      return { point: { x: originX, y: to.y(tick.value) }, places: [text, ...otherSide], isAlwaysShown: false, axis: 'y' };
    }).filter(({ places }) => places.every((place) => place.y > fontPx && place.y < heightPx - 4)),
  ];
  if (hasXAxis && hasYAxis) {
    const text = isSketch ? 'O' : '0';
    texts.push({
      point: { x: originX, y: originY }, isAlwaysShown: isSketch, axis: null,
      places: [
        { x: originX - 7, y: below, text, anchor: 'end' }, { x: originX + 7, y: below, text, anchor: 'start' },
        { x: originX - 7, y: above, text, anchor: 'end' }, { x: originX + 7, y: above, text, anchor: 'start' },
      ],
    });
  }
  if (isSketch) {
    const nameX = { x: widthPx - 8, y: originY + fontPx + 6, text: 'x', anchor: 'end' as const };
    const nameY = { x: originX + 10, y: fontPx, text: 'y', anchor: 'start' as const };
    if (hasXAxis) texts.push({ point: null, places: [nameX, { ...nameX, y: originY - 10 }], isAlwaysShown: true, axis: null });
    if (hasYAxis) texts.push({ point: null, places: [nameY, { ...nameY, x: originX - 10, anchor: 'end' }], isAlwaysShown: true, axis: null });
  }
  const axisLines: Rect[] = [];
  if (hasXAxis) axisLines.push({ left: 0, top: originY - 2, width: widthPx, height: 4 });
  if (hasYAxis) axisLines.push({ left: originX - 2, top: 0, width: 4, height: heightPx });
  return { grid, axes, arrows, texts, lines: axisLines };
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
      // All the polygons go in one path, or the edges between them would show.
      const d = inside.map((polygon) => `${pathThrough(onScreen(polygon))}Z`).join('');
      return { ...fromPieces(boundary, edgeOf(drawable.relation)), regions: d === '' ? [] : [{ line, d }] };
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

const SKETCH_KINDS = new Set(['root', 'y-intercept', 'turning-point', 'corner', 'hole']);
/** Labels are placed in this order (spec 3, K3), those of the chosen curve before those of the others. */
const RANKS = { turningPoint: 0, yIntercept: 1, root: 2, asymptote: 3, otherFeature: 4, meeting: 5 } as const;
const OTHER_CURVES_RANK = 10;

interface MarkedSpot { readonly spot: Spot; readonly id: string; readonly isMeeting: boolean }

const isSamePlace = (first: Point, second: Point): boolean =>
  Math.abs(first.x - second.x) <= 1e-9 * Math.max(1, Math.abs(first.x)) && Math.abs(first.y - second.y) <= 1e-9 * Math.max(1, Math.abs(first.y));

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

  /** Everything marked, one group for each place: a place that belongs to two curves has one dot and one label. */
  const groups: MarkedSpot[][] = [];
  const addSpot = (marked: MarkedSpot): void => {
    if (isSketch && !marked.spot.kinds.some((kind) => SKETCH_KINDS.has(kind))) return;
    if (!isOnScreen({ x: to.x(marked.spot.x), y: to.y(marked.spot.y) })) return;
    const group = groups.find(([first]) => first !== undefined && isSamePlace(first.spot, marked.spot));
    if (group === undefined) groups.push([marked]);
    else group.push(marked);
  };
  const markGroup = (group: readonly MarkedSpot[]): void => {
    const main = group.find(({ spot }) => spot.line === selectedLine && spot.kinds.length > 0) ?? group.find(({ isMeeting }) => isMeeting) ?? group[0];
    if (main === undefined) return;
    const { spot, id } = main;
    const place = { x: to.x(spot.x), y: to.y(spot.y) };
    dots.push({ ...place, line: spot.line, hollow: spot.hollow, id });
    details.set(id, [...new Set(group.map((member) => member.spot.full))].join('. '));
    const isSelected = spot.line === selectedLine && !main.isMeeting;
    // The other curves have dots alone, except where they meet another (spec 3, E6). An exam sketch gives them all (K2).
    if (!isSketch && !isSelected && !main.isMeeting) return;
    const where = group.map((member) => member.spot.where).find((words) => !words.includes('\u2248')) ?? spot.where;
    // Coordinates alone in a sketch, without "max" or "min".
    const texts = isSelected && !isSketch && spot.short !== spot.where ? [spot.short, where] : [where];
    const kinds = new Set(group.flatMap((member) => member.spot.kinds));
    const rank = kinds.has('turning-point') ? RANKS.turningPoint : kinds.has('y-intercept') ? RANKS.yIntercept : kinds.has('root') ? RANKS.root
      : main.isMeeting ? RANKS.meeting : RANKS.otherFeature;
    requests.push({ request: { id, anchors: [place], texts, side: sideFor(spot), isImportant: true, mayCoverGuides: kinds.has('turning-point') }, line: spot.line, kind: 'feature', rank: rank + (isSelected || main.isMeeting ? 0 : OTHER_CURVES_RANK) });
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
      requests.push({ request: { id, anchors, texts: [asymptote.equation], side: isUpright ? 'right' : 'above', isImportant: true }, line, kind: 'asymptote', rank: RANKS.asymptote + (isSelected ? 0 : OTHER_CURVES_RANK) });
    });
    found.spots.forEach((spot, index) => addSpot({ spot, id: `spot-${line}-${index}`, isMeeting: false }));
  });
  if (!isSketch) features.meetings.forEach((spot, index) => addSpot({ spot, id: `meeting-${index}`, isMeeting: true }));
  groups.forEach(markGroup);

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
    requests.push({ request: { id, anchors: [place], texts: [reading.where], side: 'above-right', isImportant: true }, line, kind: 'feature', rank: RANKS.root });
  });

  requests.sort((first, second) => first.rank - second.rank);
  return { dots, requests, details, asymptotes, asymptoteOutlines };
}

const drawnBefore = createMemory<Drawn>();
const SUPERSCRIPTS = '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079';
/** "x^2 + y^2 = 9" with its powers raised, where they are whole numbers, and a real minus sign. */
const asWritten = (text: string): string =>
  text.replaceAll('-', '\u2212').replace(/\^(\d+)(?![\d./])/g, (_, digits: string) => [...digits].map((digit) => SUPERSCRIPTS.charAt(Number(digit))).join(''));

/** How finely the graph is searched for a place to write the equation of a region. */
const REGION_COLUMNS = 20;
const REGION_ROWS = 16;
/** An equation this far inside the edge of its region reads as belonging to it. */
const REGION_LABEL_DEPTH_PX = 45;
/** Towards the middle is better than against an edge or a button, by this much for each pixel. */
const OFF_CENTRE_COST = 0.2;
const CURVE_LABEL_PLACES = 24;

/** Places inside a region for its equation: in as few other regions as possible, then near its own edge. */
function regionAnchors(line: number, input: SceneInput, to: Mapping, edge: readonly Place[]): readonly Place[] {
  const { view, lines, parameters } = input;
  const insideTests = lines.map((prepared) => {
    if (prepared.status !== 'ready' || prepared.drawable.kind !== 'region') return null;
    const { left, relation, right } = prepared.drawable;
    const [leftSide, rightSide] = [compileInXAndY(left, parameters), compileInXAndY(right, parameters)];
    const wantsMore = relation === 'greater' || relation === 'greaterOrEqual';
    return (x: number, y: number): boolean => {
      const difference = leftSide(x, y) - rightSide(x, y);
      return wantsMore ? difference > 0 : difference < 0;
    };
  });
  const places: { readonly place: Place; readonly score: number }[] = [];
  for (let row = 1; row < REGION_ROWS; row += 1) {
    for (let column = 1; column < REGION_COLUMNS; column += 1) {
      const place = { x: (view.widthPx * column) / REGION_COLUMNS, y: (view.heightPx * row) / REGION_ROWS };
      const [x, y] = [to.plotX(place.x), to.plotY(place.y)];
      if (insideTests[line]?.(x, y) !== true) continue;
      const others = insideTests.filter((test, other) => other !== line && test?.(x, y) === true).length;
      const depthPx = edge.reduce((least, point) => Math.min(least, Math.hypot(point.x - place.x, point.y - place.y)), view.widthPx);
      places.push({ place, score: others * 10_000 + Math.abs(depthPx - REGION_LABEL_DEPTH_PX) + OFF_CENTRE_COST * Math.hypot(place.x - view.widthPx / 2, place.y - view.heightPx / 2) });
    }
  }
  return places.sort((first, second) => first.score - second.score).map(({ place }) => place);
}

/** The equations written on the graph: of circles, regions and the other kinds that have no key features (spec 3). */
function equationRequests(input: SceneInput, to: Mapping, outlines: Scene['outlines']): readonly { readonly request: LabelRequest; readonly line: number }[] {
  const { view } = input;
  return input.lines.flatMap((prepared, line) => {
    if (prepared.status !== 'ready' || !['implicit', 'region', 'sideways', 'parametric', 'polar-line'].includes(prepared.drawable.kind)) return [];
    const isRegion = prepared.drawable.kind === 'region';
    const points = outlines.filter((outline) => outline.line === line).flatMap((outline) => outline.points)
      .filter(({ x, y }) => x > 0 && x < view.widthPx && y > 0 && y < view.heightPx);
    const every = Math.max(1, Math.floor(points.length / CURVE_LABEL_PLACES));
    // Towards the top right, where a curve usually has its name.
    const alongCurve = points.filter((_, index) => index % every === 0).sort((first, second) => (second.x - second.y) - (first.x - first.y));
    const request: LabelRequest = {
      id: `equation-${line}`, anchors: isRegion ? regionAnchors(line, input, to, points) : alongCurve,
      texts: [asWritten(equationOf(prepared.statement).plain)], side: 'above-right', isImportant: false, isCentred: isRegion, mayCoverGuides: isRegion,
    };
    return [{ request, line }];
  });
}

/** Closer than this, a number and a dot are at the same point of the axis. */
const SAME_POINT_PX = 1.5;

/** A number or letter by an axis, and which of its places it was given. */
interface ChosenText { readonly from: AxisText; readonly text: TickText }

const numbersOn = (axis: 'x' | 'y', chosen: readonly ChosenText[]): number => chosen.filter(({ from }) => from.axis === axis).length;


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
    requests.push({ request: { id: 'trace', anchors: [{ x: trace.x, y: trace.y }], texts: reading.labels, side: 'above-right', isImportant: true, isAlwaysShown: true }, line: selectedLine, kind: 'trace' });
  }
  requests.push(...marked.requests);
  const negative = drawn.map((curve) => curve.negativeMiddle).find((place) => place !== null) ?? null;
  if (negative !== null) {
    notes.push(`Dashed: ${NEGATIVE_R_NOTE}.`);
    requests.push({ request: { id: 'negative-r', anchors: [negative], texts: [NEGATIVE_R_NOTE, 'r < 0'], side: 'above-right', isImportant: false }, line: selectedLine, kind: 'note' });
  }
  for (const { request, line } of equationRequests(input, to, outlines)) requests.push({ request, line, kind: 'equation' });
  for (const request of polar?.labels ?? []) requests.push({ request, line: null, kind: 'axis' });

  const curveCrossings = crossingsOf(outlines.map((outline) => outline.points), view.widthPx, view.heightPx);
  const asymptoteCrossings = crossingsOf(marked.asymptoteOutlines, view.widthPx, view.heightPx);
  const dotBoxes = marked.dots.map((dot) => ({ left: dot.x - 5, top: dot.y - 5, width: 10, height: 10 }));
  if (trace !== null) dotBoxes.push({ left: trace.x - 11, top: trace.y - 11, width: 22, height: 22 });

  const boxOf = (text: TickText): Rect => tickBox(text, fontPx, textWidth);
  const spotRequests = marked.requests.filter(({ kind }) => kind === 'feature').map(({ request }) => request);
  const [originX, originY] = [to.x(0), to.y(0)];
  const fromOriginPx = ({ point }: AxisText): number => (point === null ? 0 : Math.hypot(point.x - originX, point.y - originY));

  /**
   * A number is left out where a label already gives its point. Otherwise it goes on whichever side of the axis is
   * clear. An axis left with fewer than two is given those nearest to 0, over a curve or beside a label if need be.
   */
  const chooseTicks = (labels: readonly PlacedLabel[], labelled: readonly LabelRequest[]): readonly ChosenText[] => {
    const chosen: ChosenText[] = [];
    const isClear = (place: TickText): boolean => {
      const box = boxOf(place);
      return ![...input.reserved, ...dotBoxes, ...chosen.map(({ text }) => boxOf(text))].some((other) => rectsOverlap(box, other))
        && !labels.some(({ rect, leader }) => rectsOverlap(box, rect) || (leader !== null && segmentCrosses(...leader, box)));
    };
    const isClearOfCurves = (place: TickText): boolean => !curveCrossings.withRect(boxOf(place)) && !asymptoteCrossings.withRect(boxOf(place));
    const isLabelled = ({ point, isAlwaysShown }: AxisText): boolean => point !== null && !isAlwaysShown
      && labelled.some(({ anchors }) => anchors.some((anchor) => Math.hypot(anchor.x - point.x, anchor.y - point.y) < SAME_POINT_PX));
    const add = (from: AxisText, place: TickText | undefined): void => {
      if (place !== undefined) chosen.push({ from, text: { ...place, x: round(place.x), y: round(place.y) } });
    };
    for (const from of axis.texts.filter((text) => !isLabelled(text))) {
      add(from, from.places.find((place) => isClearOfCurves(place) && isClear(place)) ?? (from.isAlwaysShown ? from.places[0] : undefined));
    }
    for (const name of ['x', 'y'] as const) {
      const others = axis.texts.filter((text) => text.axis === name && !chosen.some(({ from }) => from === text)).sort((first, second) => fromOriginPx(first) - fromOriginPx(second));
      for (const from of others) {
        if (numbersOn(name, chosen) < LEAST_NUMBERS) add(from, from.places.find(isClear));
      }
    }
    return chosen;
  };

  /** The names of the axes stay where they are. A number may make way for a label, and so may the O of a sketch, unless it is kept. */
  const placeAll = (around: readonly ChosenText[], kept: (text: ChosenText) => boolean): readonly PlacedLabel[] => {
    const isFixed = (chosen: ChosenText): boolean => chosen.text.text === 'x' || chosen.text.text === 'y' || kept(chosen);
    return placeLabels(
      requests.map(({ request }) => request),
      {
        curves: curveCrossings, asymptotes: asymptoteCrossings, axes: axis.lines, buttons: input.reserved,
        rects: [...dotBoxes, ...around.filter(isFixed).map(({ text }) => boxOf(text))],
        numbers: around.filter((text) => !isFixed(text)).map(({ text }) => boxOf(text)),
      },
      { width: textWidth, height: Math.ceil(fontPx * 1.25) },
      view.widthPx, view.heightPx,
    );
  };
  // Once more round the labels: one may have needed the room, and one that had no room leaves its number showing.
  const ticksAround = (labels: readonly PlacedLabel[]): readonly ChosenText[] => {
    const ids = new Set(labels.map((label) => label.id));
    return chooseTicks(labels, spotRequests.filter(({ id }) => ids.has(id)));
  };
  const ticksAlone = chooseTicks([], spotRequests);
  let placed = placeAll(ticksAlone, () => false);
  let ticks = ticksAround(placed);
  const hasLostO = ticks.some(({ text }) => text.text === 'O' && placed.some(({ rect, leader }) => rectsOverlap(boxOf(text), rect) || (leader !== null && segmentCrosses(...leader, boxOf(text)))));
  const shortAxes = input.isSketch ? [] : (['x', 'y'] as const).filter((name) => numbersOn(name, ticks) < Math.min(LEAST_NUMBERS, numbersOn(name, ticksAlone)));
  // O, or the last two numbers on an axis, found nowhere to go, so the labels go round them instead.
  if (hasLostO || shortAxes.length > 0) {
    const keptNumbers = new Set(shortAxes.flatMap((name) => ticksAlone.filter(({ from }) => from.axis === name)
      .sort((first, second) => fromOriginPx(first.from) - fromOriginPx(second.from)).slice(0, LEAST_NUMBERS)));
    placed = placeAll(ticksAlone, (chosen) => (hasLostO && chosen.text.text === 'O') || keptNumbers.has(chosen));
    ticks = ticksAround(placed);
  }
  const placedIds = new Set(placed.map((label) => label.id));
  const byId = new Map(requests.map((entry) => [entry.request.id, entry]));
  const labels = placed.map((label): SceneLabel => ({ ...label, line: byId.get(label.id)?.line ?? null, kind: byId.get(label.id)?.kind ?? 'note' }));

  return {
    widthPx: view.widthPx, heightPx: view.heightPx,
    grid: input.isSketch ? '' : axis.grid,
    polarGrid: polar?.grid ?? null,
    axes: axis.axes, arrows: axis.arrows, tickTexts: ticks.map(({ text }) => text),
    regions: drawn.flatMap((curve) => curve.regions),
    asymptotes: marked.asymptotes, curves, dots: marked.dots, labels, trace, ray,
    details: marked.details, outlines, notes,
    hasUnlabelledPoints: marked.requests.some(({ request }) => !placedIds.has(request.id)),
  };
}
