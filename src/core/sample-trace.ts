// Draws a curve given by a parameter (t, x, y or theta): a few starting points on each stretch between breaks,
// then more wherever the line between two of them leaves the curve (spec 2.6).
import type { Point, Viewport } from './types.ts';

/** Where a curve is at t. NaN coordinates: it is not anywhere. */
export type Position = (t: number) => Point;

/**
 * What is at the end of a stretch. null: nothing, the range just stops. The kinds of trouble spot break the curve and
 * are closed in on. 'zero' is where r = 0: a new piece starts there, at the pole itself.
 */
export type BreakKind = 'asymptote' | 'hole' | 'jump' | 'edge' | 'zero' | null;

export interface Stretch {
  readonly from: number;
  readonly to: number;
  readonly fromKind: BreakKind;
  readonly toKind: BreakKind;
  /** The number of evenly spread points to start with. */
  readonly startCount: number;
  /** Other places to look at, such as corners and the tops of spikes. */
  readonly seeds: readonly number[];
  /**
   * A segment this short in t is not split again. For y against x, where t is across the screen, a wave finer than this
   * is a solid band however many points it has. 0 for curves where t is not a distance on screen.
   */
  readonly narrowestStep: number;
  /** 'negative-r' for points where this says true. */
  readonly isNegativeR: (t: number) => boolean;
}

export interface TracedPiece { readonly points: readonly Point[]; readonly isNegativeR: boolean }

/** The most points in one drawing. */
export const POINT_LIMIT = 20_000;
/** A line further than this from the curve is split. */
export const TOLERANCE_PX = 0.35;
const DEEPEST_SPLIT = 12;
/** Closing in on the end of a stretch stops when the points move less than this. */
const SETTLED_PX = 0.1;
const LEAST_APPROACH_STEPS = 8;
const MOST_APPROACH_STEPS = 120;
/** Spreads starting points unevenly, so that they cannot all fall at the same place on a wave. */
const GOLDEN_SHARE = 0.6180339887498949;
const UNEVENNESS = 0.6;

/** The window, and how far beyond it a coordinate may go: one screen. */
export interface Screen {
  readonly view: Viewport;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly unitsPerPxAcross: number;
  readonly unitsPerPxUp: number;
  readonly lowestX: number;
  readonly highestX: number;
  readonly lowestY: number;
  readonly highestY: number;
}

export function screenOf(view: Viewport): Screen | null {
  const width = view.right - view.left;
  const height = view.top - view.bottom;
  const sizes = [width, height, view.widthPx, view.heightPx];
  if (!sizes.every((size) => Number.isFinite(size) && size > 0) || !Number.isFinite(view.left + view.bottom)) return null;
  return {
    view,
    widthPx: view.widthPx,
    heightPx: view.heightPx,
    unitsPerPxAcross: width / view.widthPx,
    unitsPerPxUp: height / view.heightPx,
    lowestX: view.left - width,
    highestX: view.right + width,
    lowestY: view.bottom - height,
    highestY: view.top + height,
  };
}

/** Cut back to one screen beyond the window, so that no coordinate is ever huge. Anything not finite is no point. */
function clipped({ x, y }: Point, screen: Screen): Point {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { x: NaN, y: NaN };
  return { x: Math.min(screen.highestX, Math.max(screen.lowestX, x)), y: Math.min(screen.highestY, Math.max(screen.lowestY, y)) };
}

const isClipped = ({ x, y }: Point, screen: Screen): boolean =>
  x <= screen.lowestX || x >= screen.highestX || y <= screen.lowestY || y >= screen.highestY;

export function distancePx(first: Point, second: Point, screen: Screen): number {
  return Math.hypot((second.x - first.x) / screen.unitsPerPxAcross, (second.y - first.y) / screen.unitsPerPxUp);
}

/** How far, in pixels, a point is from the straight line between two others. */
export function distanceFromLinePx(point: Point, start: Point, end: Point, screen: Screen): number {
  const alongX = (end.x - start.x) / screen.unitsPerPxAcross;
  const alongY = (end.y - start.y) / screen.unitsPerPxUp;
  const x = (point.x - start.x) / screen.unitsPerPxAcross;
  const y = (point.y - start.y) / screen.unitsPerPxUp;
  const lengthSquared = alongX * alongX + alongY * alongY;
  const share = lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, (x * alongX + y * alongY) / lengthSquared));
  return Math.hypot(x - share * alongX, y - share * alongY);
}

/**
 * Whether the three points in between are where the line says the curve is. Normally that is how far they are from the
 * line. Where breaks may be missing it is stricter: each must be that close to the place a share of the way along.
 */
function isOnLine(inside: readonly Point[], start: Point, end: Point, screen: Screen, areBreaksAllKnown: boolean): boolean {
  return inside.every((point, index) => {
    if (areBreaksAllKnown) return distanceFromLinePx(point, start, end, screen) <= TOLERANCE_PX;
    const share = (index + 1) / (inside.length + 1);
    return distancePx(point, { x: start.x + share * (end.x - start.x), y: start.y + share * (end.y - start.y) }, screen) <= TOLERANCE_PX;
  });
}

function isAllOffOneSide(points: readonly Point[], { view }: Screen): boolean {
  return points.every((point) => point.y > view.top) || points.every((point) => point.y < view.bottom) ||
    points.every((point) => point.x > view.right) || points.every((point) => point.x < view.left);
}

/** A point of the line being built. isSettled describes the segment from here to next. */
interface Node {
  readonly t: number;
  readonly point: Point;
  next: Node | null;
  isSettled: boolean;
  /** True once looked at and left as it is, so that it is not looked at again. */
  isFinished: boolean;
  /** The point halfway to next, if it has been worked out. */
  middle: Point | null;
}

const nodeAt = (t: number, point: Point): Node => ({ t, point, next: null, isSettled: false, isFinished: false, middle: null });

/** How many points may still be added to the drawing. */
interface Budget { left: number }

/** What it takes to follow one curve, the same for all of its stretches. */
interface Tracing {
  readonly position: Position;
  readonly screen: Screen;
  readonly budget: Budget;
  readonly areBreaksAllKnown: boolean;
}

/** Points closing in on a break from the inside: each half as far from it as the one before, outermost first. */
function approach(position: Position, screen: Screen, end: number, firstDistance: number, kind: Exclude<BreakKind, null>): readonly Node[] {
  const nodes: Node[] = [];
  const closest = Math.max(4 * Number.EPSILON * Math.abs(end), Number.MIN_VALUE);
  let quietSteps = 0;
  let previous: Point = { x: NaN, y: NaN };
  for (let step = 0; step < MOST_APPROACH_STEPS; step += 1) {
    const distance = firstDistance / 2 ** step;
    if (Math.abs(distance) <= closest) break;
    const point = clipped(position(end + distance), screen);
    nodes.push(nodeAt(end + distance, point));
    // Beside an asymptote, one screen height beyond the edge is far enough. A slow climb is followed all the way in.
    if (kind === 'asymptote' && isClipped(point, screen)) break;
    quietSteps = distancePx(previous, point, screen) < SETTLED_PX ? quietSteps + 1 : 0;
    if (kind !== 'asymptote' && quietSteps >= 2 && step >= LEAST_APPROACH_STEPS) break;
    previous = point;
  }
  return nodes;
}

/** The point at the very end, if the curve reaches it from this side. */
function endNode(position: Position, screen: Screen, end: number, kind: BreakKind, nearest: Node | undefined): Node | null {
  if (kind === 'zero') return nodeAt(end, { x: 0, y: 0 });
  const point = clipped(position(end), screen);
  if (Number.isNaN(point.x)) return null;
  // At the edge of its values a curve reaches its own point however steeply it gets there, as x^0.01 does at 0.
  const isReached = kind === null || kind === 'edge' || (nearest !== undefined && distancePx(point, nearest.point, screen) < 1);
  return isReached ? nodeAt(end, point) : null;
}

/** Evenly spread places strictly between two ends, nudged so that they are not regular. */
function spread(from: number, to: number, count: number): readonly number[] {
  const spacing = (to - from) / (count - 1);
  return Array.from({ length: Math.max(0, count - 2) }, (_, index) => {
    const nudge = UNEVENNESS * ((((index + 1) * GOLDEN_SHARE) % 1) - 0.5);
    return from + spacing * (index + 1 + nudge);
  });
}

function startingNodes(position: Position, screen: Screen, stretch: Stretch): readonly Node[] {
  const { from, to, fromKind, toKind, startCount } = stretch;
  const inset = Math.min((to - from) / 4, (to - from) / (startCount - 1));
  const isClosedIn = (kind: BreakKind): kind is Exclude<BreakKind, null | 'zero'> => kind !== null && kind !== 'zero';
  const before = isClosedIn(fromKind) ? approach(position, screen, from, inset, fromKind) : [];
  const after = isClosedIn(toKind) ? approach(position, screen, to, -inset, toKind) : [];
  const lowest = isClosedIn(fromKind) ? from + inset : from;
  const highest = isClosedIn(toKind) ? to - inset : to;
  const inside = [...spread(from, to, startCount), ...stretch.seeds].filter((t) => t > lowest && t < highest);
  const middle = inside.map((t) => nodeAt(t, clipped(position(t), screen)));
  const first = endNode(position, screen, from, fromKind, before.at(-1));
  const last = endNode(position, screen, to, toKind, after.at(-1));
  const all = [...(first === null ? [] : [first]), ...before, ...middle, ...after, ...(last === null ? [] : [last])];
  return all.sort((one, other) => one.t - other.t).filter((node, index, sorted) => node.t !== sorted[index - 1]?.t);
}

interface Segment { readonly node: Node; readonly end: Node; readonly narrowestStep: number }

/** Looks at the middle and the quarter points of one segment, and adds the middle if the line there is not the curve. */
function refine({ position, screen, budget, areBreaksAllKnown }: Tracing, { node, end }: Segment, canSplit: boolean): void {
  const at = (share: number): Point => clipped(position(node.t + share * (end.t - node.t)), screen);
  const t = node.t + 0.5 * (end.t - node.t);
  if (!(t > node.t && t < end.t)) {
    node.isFinished = true;
    return;
  }
  const middle = node.middle ?? at(0.5);
  const quarter = at(0.25);
  const threeQuarters = at(0.75);
  const points = [node.point, quarter, middle, threeQuarters, end.point];
  const missingCount = points.filter(({ x }) => Number.isNaN(x)).length;
  const isFollowed = missingCount === points.length || (missingCount === 0 && (isAllOffOneSide(points, screen) ||
    isOnLine([quarter, middle, threeQuarters], node.point, end.point, screen, areBreaksAllKnown)));
  if (isFollowed) {
    node.isSettled = true;
    node.isFinished = true;
  } else if (canSplit && budget.left > 0) {
    budget.left -= 1;
    const added = nodeAt(t, middle);
    added.next = end;
    added.middle = threeQuarters;
    node.next = added;
    node.middle = quarter;
  } else {
    node.isFinished = true;
  }
}

interface Traced { readonly head: Node; readonly stretch: Stretch }

/** The segments still to be looked at, along the whole curve. */
function unfinished(traced: readonly Traced[]): readonly Segment[] {
  const segments: Segment[] = [];
  for (const { head, stretch } of traced) {
    for (let node = head; node.next !== null; node = node.next) {
      if (!node.isFinished) segments.push({ node, end: node.next, narrowestStep: stretch.narrowestStep });
    }
  }
  return segments;
}

/**
 * Splits the whole curve a level at a time, so that when the points run out they have been shared along all of it. On
 * a level with more segments than points left, they are taken at even intervals and not from one end.
 */
function refineAll(traced: readonly Traced[], tracing: Tracing): void {
  for (let depth = 0; depth <= DEEPEST_SPLIT; depth += 1) {
    const segments = unfinished(traced);
    const stride = Math.max(1, Math.ceil(segments.length / Math.max(1, tracing.budget.left)));
    for (let offset = 0; offset < stride; offset += 1) {
      for (let index = offset; index < segments.length; index += stride) {
        const segment = segments[index];
        if (segment === undefined) continue;
        const { node, end, narrowestStep } = segment;
        // Where breaks may be missing a line is only drawn once checked, so there the splitting carries on.
        const canSplit = depth < DEEPEST_SPLIT && (!tracing.areBreaksAllKnown || end.t - node.t > narrowestStep);
        refine(tracing, segment, canSplit);
      }
    }
  }
}

/**
 * Whether the line from a point to the next may be drawn. Where splitting ran out, the two must be within a screen of
 * each other. If some breaks may not have been found, only a line that was checked against the curve is drawn.
 */
function isJoined(node: Node, end: Node, screen: Screen, areBreaksAllKnown: boolean): boolean {
  if (Number.isNaN(node.point.x) || Number.isNaN(end.point.x)) return false;
  if (node.isSettled) return true;
  return areBreaksAllKnown &&
    Math.abs(end.point.x - node.point.x) <= screen.widthPx * screen.unitsPerPxAcross &&
    Math.abs(end.point.y - node.point.y) <= screen.heightPx * screen.unitsPerPxUp;
}

function piecesAlong(head: Node, screen: Screen, stretch: Stretch, areBreaksAllKnown: boolean): readonly TracedPiece[] {
  const pieces: TracedPiece[] = [];
  let points: Point[] = [];
  let isNegativeR = false;
  const finish = (): void => {
    if (points.length > 1) pieces.push({ points, isNegativeR });
    points = [];
  };
  for (let node: Node | null = head; node !== null && node.next !== null; node = node.next) {
    const end: Node = node.next;
    // The middle of the segment says which side of r = 0 it is on: an end may be exactly there.
    const isNegativeHere = stretch.isNegativeR(node.t + 0.5 * (end.t - node.t));
    if (!isJoined(node, end, screen, areBreaksAllKnown)) finish();
    else {
      if (isNegativeHere !== isNegativeR) finish();
      if (points.length === 0) points.push(node.point);
      isNegativeR = isNegativeHere;
      points.push(end.point);
    }
  }
  finish();
  return pieces;
}

/** The pieces of a curve, from up to so many places on it. No piece runs across the end of a stretch. */
export function traceStretches(position: Position, screen: Screen, stretches: readonly Stretch[], areBreaksAllKnown: boolean, pointLimit = POINT_LIMIT): readonly TracedPiece[] {
  const budget: Budget = { left: pointLimit };
  const headOf = new Map<Stretch, Node>();
  // From the middle outwards: a curve with more breaks than there are points for is then left undrawn at the sides.
  const centre = ((stretches[0]?.from ?? 0) + (stretches.at(-1)?.to ?? 0)) / 2;
  const fromCentre = (stretch: Stretch): number => Math.abs((stretch.from + stretch.to) / 2 - centre);
  for (const stretch of [...stretches].sort((one, other) => fromCentre(one) - fromCentre(other))) {
    if (budget.left <= 0) break;
    const nodes = startingNodes(position, screen, stretch).slice(0, budget.left);
    budget.left -= nodes.length;
    nodes.forEach((node, index) => (node.next = nodes[index + 1] ?? null));
    const head = nodes[0];
    if (head !== undefined) headOf.set(stretch, head);
  }
  const traced = stretches.flatMap((stretch) => {
    const head = headOf.get(stretch);
    return head === undefined ? [] : [{ head, stretch }];
  });
  refineAll(traced, { position, screen, budget, areBreaksAllKnown });
  return traced.flatMap(({ head, stretch }) => piecesAlong(head, screen, stretch, areBreaksAllKnown));
}
