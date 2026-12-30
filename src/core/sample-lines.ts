// The line of an implicit curve through one cell, and the lines of all the cells joined into as few pieces as they make.
import { closeInOnZero } from './find-zeros-scan.ts';
import { isPositive, type Field } from './sample-field.ts';
import { distanceFromLinePx, distancePx, POINT_LIMIT, TOLERANCE_PX, type Screen } from './sample-trace.ts';
import type { CurvePiece, Point } from './types.ts';

const DEEPEST_REFINEMENT = 8;
/** Distances, in pixels, at which the curve is looked for beside the middle of a line that is not on it. */
const OFFSETS_PX = [1, 2, 4, 8, 16];
/** A curve further from the middle of a line than this share of its length is better followed in smaller cells. */
const FURTHEST_SHARE = 0.3;
/** A line this short is on the curve if its ends are. */
const SHORTEST_CHECKED_PX = 1;
/** At a real zero the value is at most this share of the values either side. At a jump across zero it is not. */
const LARGEST_SHARE_AT_A_ZERO = 0.05;
/** How closely a point of the curve is found. */
const POINT_ERROR_PX = 0.01;
/** A point this close to the line between its neighbours is left out. Doubled for as long as there are too many points. */
const STRAIGHT_PX = 0.05;
const MOST_LEFT_OUT = 24;

/** The point a share of the way from one point to another. */
const along = (from: Point, to: Point, share: number): Point => ({ x: from.x + share * (to.x - from.x), y: from.y + share * (to.y - from.y) });

/** The points at any distance, to the left if it is more than 0, from the middle of a line. */
export function placesBesideMiddle(start: Point, end: Point, screen: Screen): (offsetPx: number) => Point {
  const middle = along(start, end, 0.5);
  const acrossPx = (end.x - start.x) / screen.unitsPerPxAcross;
  const upPx = (end.y - start.y) / screen.unitsPerPxUp;
  const lengthPx = Math.hypot(acrossPx, upPx);
  return (offsetPx) => ({
    x: middle.x - (upPx / lengthPx) * offsetPx * screen.unitsPerPxAcross,
    y: middle.y + (acrossPx / lengthPx) * offsetPx * screen.unitsPerPxUp,
  });
}

/** The point of the curve beside the middle of a line, or 'on-it' if that is close enough, or null if there is none. */
function curveBeside(field: Field, start: Point, end: Point): Point | 'on-it' | null {
  const { screen, difference: { valueOf } } = field;
  const lengthPx = distancePx(start, end, screen);
  const beside = placesBesideMiddle(start, end, screen);
  const valueBeside = (offsetPx: number): number => {
    const { x, y } = beside(offsetPx);
    return valueOf(x, y);
  };
  const [left, right] = [valueBeside(TOLERANCE_PX), valueBeside(-TOLERANCE_PX)];
  if (Number.isNaN(left) || Number.isNaN(right)) return null;
  if (isPositive(left) !== isPositive(right)) return 'on-it';
  let nearerPx = TOLERANCE_PX;
  for (const offsetPx of OFFSETS_PX) {
    if (offsetPx > Math.max(1, FURTHEST_SHARE * lengthPx)) return null;
    for (const direction of [1, -1]) {
      const [nearer, further] = [direction * nearerPx, direction * offsetPx];
      const value = valueBeside(further);
      if (Number.isNaN(value) || isPositive(value) === isPositive(left)) continue;
      const zeroPx = closeInOnZero(valueBeside, nearer, further, POINT_ERROR_PX);
      const largest = Math.max(Math.abs(left), Math.abs(right), Math.abs(value));
      return zeroPx !== null && Math.abs(valueBeside(zeroPx)) <= LARGEST_SHARE_AT_A_ZERO * largest ? beside(zeroPx) : null;
    }
    nearerPx = offsetPx;
  }
  return null;
}

/** The points from start to end that stay on the curve, start left out. null if the curve does not run from one to the other. */
export function lineBetween(field: Field, start: Point, end: Point, depth = 0): readonly Point[] | null {
  if (depth === DEEPEST_REFINEMENT || distancePx(start, end, field.screen) <= SHORTEST_CHECKED_PX) return [end];
  const onCurve = curveBeside(field, start, end);
  if (onCurve === null) return null;
  if (onCurve === 'on-it') return [end];
  const before = lineBetween(field, start, onCurve, depth + 1);
  const after = before === null ? null : lineBetween(field, onCurve, end, depth + 1);
  return before === null || after === null ? null : [...before, ...after];
}

/** Joins lines that share an end, which must be the very same point, into as few as they make. */
export function joined(lines: readonly (readonly Point[])[]): readonly (readonly Point[])[] {
  const neighbours = new Map<Point, Point[]>();
  const link = (from: Point, to: Point): boolean => {
    const known = neighbours.get(from);
    if (known === undefined) neighbours.set(from, [to]);
    else if (known.includes(to)) return false;
    else known.push(to);
    return true;
  };
  for (const line of lines) {
    for (const [index, end] of line.entries()) {
      const start = line[index - 1];
      if (start !== undefined && start !== end && link(start, end)) link(end, start);
    }
  }
  const pieces: (readonly Point[])[] = [];
  const walk = (start: Point): void => {
    const piece = [start];
    let from = start;
    for (let to = neighbours.get(from)?.pop(); to !== undefined; to = neighbours.get(from)?.pop()) {
      piece.push(to);
      const back = neighbours.get(to);
      back?.splice(back.indexOf(from), 1);
      from = to;
    }
    if (piece.length > 1) pieces.push(piece);
  };
  // Lines with ends first, from an end, then whatever is left, which are loops.
  for (const [point, next] of neighbours) if (next.length % 2 === 1) walk(point);
  for (const [point, next] of neighbours) while (next.length > 0) walk(point);
  return pieces;
}

/** A piece without the points that the line between their neighbours passes within a distance of. */
function straightened(piece: readonly Point[], screen: Screen, awayPx: number): readonly Point[] {
  const [first] = piece;
  if (first === undefined) return piece;
  const kept = [first];
  let from = first;
  let leftOut: Point[] = [];
  for (const [index, point] of piece.entries()) {
    const next = piece[index + 1];
    if (index === 0) continue;
    leftOut.push(point);
    const isStraight = next !== undefined && leftOut.length <= MOST_LEFT_OUT && leftOut.every((other) => distanceFromLinePx(other, from, next, screen) <= awayPx);
    if (isStraight) continue;
    kept.push(point);
    from = point;
    leftOut = [];
  }
  return kept;
}

const pointCount = (pieces: readonly CurvePiece[]): number => pieces.reduce((sum, { points }) => sum + points.length, 0);

/** Leaves out points that are not needed, and as many more as it takes to be within the limit. */
export function withinPointLimit(pieces: readonly CurvePiece[], screen: Screen): readonly CurvePiece[] {
  const thinned = (awayPx: number): readonly CurvePiece[] => pieces.map((piece) => ({ ...piece, points: straightened(piece.points, screen, awayPx) }));
  let awayPx = STRAIGHT_PX;
  let fewer = thinned(awayPx);
  while (pointCount(fewer) > POINT_LIMIT && awayPx < 1) {
    awayPx *= 2;
    fewer = thinned(awayPx);
  }
  // Only a curve too fine for the screen is in this many pieces. Every so many are left out, over the whole view.
  let shown = fewer;
  for (let stride = 2; pointCount(shown) > POINT_LIMIT; stride += 1) shown = fewer.filter((_, index) => index % stride === 0);
  return shown;
}
