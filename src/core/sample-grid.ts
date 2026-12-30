// Curves and regions given by x and y together, found on a grid of small cells: marching squares (spec 2.6).
import { compileInXAndY } from './evaluate.ts';
import { closeInOnZero } from './find-zeros-scan.ts';
import { CELL_CORNERS, findCrossings, PARTS_PER_CELL, splitCells, type Square } from './sample-crossings.ts';
import { POINT_LIMIT, screenOf, TOLERANCE_PX, type Screen } from './sample-trace.ts';
import type { CurvePiece, Expr, ParameterValues, Point, Relation, Viewport } from './types.ts';

export interface RegionDrawing { readonly inside: readonly (readonly Point[])[]; readonly boundary: readonly CurvePiece[] }

const CELL_PX = 8;
const MOST_CELLS_ALONG = 512;
const DEEPEST_REFINEMENT = 8;
/** Distances, in pixels, at which the curve is looked for beside the middle of a segment. */
const OFFSETS_PX = [0.5, 1, 2, 4, 8];
const BISECTIONS_TO_AN_EDGE = 30;
/** At a real zero the value is at most this share of the values either side. At a jump across zero it is not. */
const LARGEST_SHARE_AT_A_ZERO = 1e-3;
/** A cell of this many parts (a pixel) or fewer is too small for its segments to need refining. */
const LARGEST_UNREFINED_PARTS = 2;

type TwoVariables = (x: number, y: number) => number;

interface Grid {
  readonly columns: number;
  readonly rows: number;
  readonly screen: Screen;
  /** The place of a corner. Columns and rows count from the bottom left. */
  readonly corner: (column: number, row: number) => Point;
}

function gridOver(screen: Screen): Grid {
  const { view } = screen;
  const columns = Math.min(MOST_CELLS_ALONG, Math.ceil(view.widthPx / CELL_PX));
  const rows = Math.min(MOST_CELLS_ALONG, Math.ceil(view.heightPx / CELL_PX));
  const corner = (column: number, row: number): Point => ({
    x: view.left + ((view.right - view.left) * column) / columns,
    y: view.bottom + ((view.top - view.bottom) * row) / rows,
  });
  return { columns, rows, screen, corner };
}

/** A value at every corner, row by row. */
function valuesAtCorners<Value>(grid: Grid, valueAt: (point: Point) => Value): readonly (readonly Value[])[] {
  return Array.from({ length: grid.rows + 1 }, (_, row) => Array.from({ length: grid.columns + 1 }, (_, column) => valueAt(grid.corner(column, row))));
}

interface CellCorner<Value> { readonly point: Point; readonly value: Value; readonly column: number; readonly row: number }

function cornersOfCell<Value>(grid: Grid, values: readonly (readonly Value[])[], column: number, row: number, missing: Value): readonly CellCorner<Value>[] {
  return CELL_CORNERS.map(([across, up]) => ({
    column: column + across,
    row: row + up,
    point: grid.corner(column + across, row + up),
    value: values[row + up]?.[column + across] ?? missing,
  }));
}

/** The point a share of the way from one point to another. */
const along = (from: Point, to: Point, share: number): Point => ({ x: from.x + share * (to.x - from.x), y: from.y + share * (to.y - from.y) });

/** Where g is 0 between two points, or null if it changes sign only by jumping, through infinity or otherwise. */
function zeroOnLine(g: TwoVariables, from: Point, to: Point): Point | null {
  const valueAt = (part: number): number => {
    const point = along(from, to, part);
    return g(point.x, point.y);
  };
  const share = closeInOnZero(valueAt, 0, 1);
  const isZero = share !== null && Math.abs(valueAt(share)) <= LARGEST_SHARE_AT_A_ZERO * Math.max(Math.abs(valueAt(0)), Math.abs(valueAt(1)));
  return share !== null && isZero ? along(from, to, share) : null;
}

const isPositive = (value: number): boolean => value >= 0;

/** A place on the outline of a square. name is its own, shared by every square that touches it. */
interface OutlinePlace { readonly name: number; readonly point: Point; readonly value: number }

/** Everything needed to march: the values, the sides already crossed, and the corners of the small squares. */
interface March {
  readonly g: TwoVariables;
  readonly placeAt: (across: number, up: number) => OutlinePlace;
  readonly nameOf: (across: number, up: number) => number;
  /** Corners of the split cells, which larger squares beside them must use too, so that the curve joins up. */
  readonly corners: ReadonlySet<number>;
  readonly crossedSides: Map<string, Point | null>;
}

/** The places round a square, anticlockwise from the bottom left. isBesideSplit: look for smaller neighbours' corners. */
function outlineOf({ across, up, size }: Square, march: March, isBesideSplit: boolean): readonly OutlinePlace[] {
  const sides = [[across, up, 1, 0], [across + size, up, 0, 1], [across + size, up + size, -1, 0], [across, up + size, 0, -1]] as const;
  const outline: OutlinePlace[] = [];
  for (const [fromAcross, fromUp, stepAcross, stepUp] of sides) {
    outline.push(march.placeAt(fromAcross, fromUp));
    for (let step = 1; isBesideSplit && step < size; step += 1) {
      const [atAcross, atUp] = [fromAcross + step * stepAcross, fromUp + step * stepUp];
      if (march.corners.has(march.nameOf(atAcross, atUp))) outline.push(march.placeAt(atAcross, atUp));
    }
  }
  return outline;
}

/** The segments of the curve in one square, or none if any side shows that the sign changes by a jump. */
function segmentsInSquare(march: March, outline: readonly OutlinePlace[], centre: () => Point): readonly (readonly [Point, Point])[] {
  const crossings: { readonly isPositiveAfter: boolean; readonly point: Point }[] = [];
  for (const [side, first] of outline.entries()) {
    const second = outline[(side + 1) % outline.length] ?? first;
    if (Number.isNaN(first.value) || Number.isNaN(second.value) || isPositive(first.value) === isPositive(second.value)) continue;
    const [start, end] = first.name < second.name ? [first, second] : [second, first];
    const name = `${start.name},${end.name}`;
    let point = march.crossedSides.get(name);
    if (point === undefined) {
      point = zeroOnLine(march.g, start.point, end.point);
      march.crossedSides.set(name, point);
    }
    if (point === null) return [];
    crossings.push({ isPositiveAfter: isPositive(second.value), point });
  }
  const [first, second] = crossings;
  if (first === undefined || second === undefined) return [];
  if (crossings.length < 4 || crossings.length % 2 === 1) return [[first.point, second.point]];
  // A saddle: the value in the middle says which corners are joined. Each stretch of outline unlike it is cut off.
  const middle = centre();
  const middleValue = march.g(middle.x, middle.y);
  if (Number.isNaN(middleValue)) return [];
  return crossings.flatMap((crossing, index): (readonly [Point, Point])[] => {
    const next = crossings[(index + 1) % crossings.length] ?? crossing;
    return crossing.isPositiveAfter === isPositive(middleValue) ? [] : [[crossing.point, next.point]];
  });
}

/** The point of the curve beside the middle of a segment, looking at right angles to it. */
function curveBeside(g: TwoVariables, start: Point, end: Point, screen: Screen): Point | null {
  const middle = along(start, end, 0.5);
  const alongX = (end.x - start.x) / screen.unitsPerPxAcross;
  const alongY = (end.y - start.y) / screen.unitsPerPxUp;
  const length = Math.hypot(alongX, alongY);
  const middleValue = g(middle.x, middle.y);
  if (length === 0 || Number.isNaN(middleValue) || middleValue === 0) return null;
  for (const offset of OFFSETS_PX) {
    for (const signedOffset of [offset, -offset]) {
      const beside = {
        x: middle.x - (alongY / length) * signedOffset * screen.unitsPerPxAcross,
        y: middle.y + (alongX / length) * signedOffset * screen.unitsPerPxUp,
      };
      const value = g(beside.x, beside.y);
      if (!Number.isNaN(value) && isPositive(value) !== isPositive(middleValue)) return zeroOnLine(g, middle, beside);
    }
  }
  return null;
}

/** The points from start to end that stay on the curve, without the start. */
function refined(g: TwoVariables, start: Point, end: Point, screen: Screen, depth: number): readonly Point[] {
  const onCurve = depth < DEEPEST_REFINEMENT ? curveBeside(g, start, end, screen) : null;
  if (onCurve === null) return [end];
  const middle = along(start, end, 0.5);
  const awayPx = Math.hypot((onCurve.x - middle.x) / screen.unitsPerPxAcross, (onCurve.y - middle.y) / screen.unitsPerPxUp);
  if (awayPx <= TOLERANCE_PX) return [end];
  return [...refined(g, start, onCurve, screen, depth + 1), ...refined(g, onCurve, end, screen, depth + 1)];
}

const nameOfPoint = ({ x, y }: Point): string => `${x},${y}`;

/** Joins segments that share an end into as few lines as they make. */
function joined(segments: readonly (readonly [Point, Point])[]): readonly (readonly Point[])[] {
  const neighbours = new Map<string, { readonly point: Point; readonly next: Map<string, Point> }>();
  const link = (from: Point, to: Point): void => {
    const name = nameOfPoint(from);
    const entry = neighbours.get(name) ?? { point: from, next: new Map<string, Point>() };
    entry.next.set(nameOfPoint(to), to);
    neighbours.set(name, entry);
  };
  for (const [start, end] of segments) {
    if (nameOfPoint(start) === nameOfPoint(end)) continue;
    link(start, end);
    link(end, start);
  }
  const lines: (readonly Point[])[] = [];
  const walk = (startName: string): void => {
    let name = startName;
    const line: Point[] = [];
    for (;;) {
      const entry = neighbours.get(name);
      const [step] = entry?.next ?? [];
      if (entry === undefined || step === undefined) break;
      const [nextName, nextPoint] = step;
      if (line.length === 0) line.push(entry.point);
      line.push(nextPoint);
      entry.next.delete(nextName);
      neighbours.get(nextName)?.next.delete(name);
      name = nextName;
    }
    if (line.length > 1) lines.push(line);
  };
  // Lines with ends first, from an end, then whatever is left, which are loops.
  for (const [name, { next }] of neighbours) if (next.size % 2 === 1) walk(name);
  for (const [name, { next }] of neighbours) while (next.size > 0) walk(name);
  return lines;
}

/** g is NaN wherever either side has no value. */
function difference(left: Expr, right: Expr, parameters: ParameterValues): TwoVariables {
  return compileInXAndY({ kind: 'binary', operator: 'subtract', left, right }, parameters);
}

/** The values on the grid, and what is needed to march over its cells and their parts. */
function marchOver(g: TwoVariables, grid: Grid, values: readonly (readonly number[])[], split: ReadonlyMap<number, readonly Square[]>): March {
  const partsAcross = grid.columns * PARTS_PER_CELL + 1;
  const smallValues = new Map<number, number>();
  const nameOf = (across: number, up: number): number => up * partsAcross + across;
  const placeAt = (across: number, up: number): OutlinePlace => {
    const name = nameOf(across, up);
    const point = grid.corner(across / PARTS_PER_CELL, up / PARTS_PER_CELL);
    let value = values[up / PARTS_PER_CELL]?.[across / PARTS_PER_CELL] ?? smallValues.get(name);
    if (value === undefined) {
      value = g(point.x, point.y);
      smallValues.set(name, value);
    }
    return { name, point, value };
  };
  const corners = new Set<number>();
  for (const { across, up, size } of [...split.values()].flat()) {
    for (const [right, above] of CELL_CORNERS) corners.add(nameOf(across + right * size, up + above * size));
  }
  return { g, placeAt, nameOf, corners, crossedSides: new Map() };
}

/** False if all four corners of a cell are on the same side of the curve, or have no value. */
function hasChangeOfSign(values: readonly (readonly number[])[], column: number, row: number): boolean {
  const [below, above] = [values[row], values[row + 1]];
  if (below === undefined || above === undefined) return false;
  const corners = [below[column] ?? NaN, below[column + 1] ?? NaN, above[column] ?? NaN, above[column + 1] ?? NaN];
  return corners.some((value) => value >= 0) && corners.some((value) => value < 0);
}

/** The curve left = right, by marching squares, with the cells cut smaller where the curve crosses itself. */
export function sampleImplicit(left: Expr, right: Expr, parameters: ParameterValues, view: Viewport): readonly CurvePiece[] {
  const screen = screenOf(view);
  if (screen === null) return [];
  const g = difference(left, right, parameters);
  const grid = gridOver(screen);
  const values = valuesAtCorners(grid, ({ x, y }) => g(x, y));
  const valueOnGrid = (column: number, row: number): number => {
    const { x, y } = grid.corner(column, row);
    return g(x, y);
  };
  const split = splitCells(valueOnGrid, grid.columns, grid.rows, findCrossings(valueOnGrid, values));
  const march = marchOver(g, grid, values, split);
  const isSplit = (column: number, row: number): boolean => column >= 0 && column < grid.columns && split.has(row * grid.columns + column);
  const segments: (readonly [Point, Point])[] = [];
  let pointCount = 0;
  for (let row = 0; row < grid.rows; row += 1) {
    for (let column = 0; column < grid.columns; column += 1) {
      const isBesideSplit = split.size > 0 && [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([across = 0, up = 0]) => isSplit(column + across, row + up));
      // Most cells have the curve nowhere in them, and no smaller neighbours to bring it in.
      if (!isBesideSplit && !hasChangeOfSign(values, column, row)) continue;
      const whole = { across: column * PARTS_PER_CELL, up: row * PARTS_PER_CELL, size: PARTS_PER_CELL };
      for (const square of split.get(row * grid.columns + column) ?? [whole]) {
        const centre = (): Point => grid.corner((square.across + square.size / 2) / PARTS_PER_CELL, (square.up + square.size / 2) / PARTS_PER_CELL);
        for (const [start, end] of segmentsInSquare(march, outlineOf(square, march, isBesideSplit), centre)) {
          // Past the limit every cell still has its segment: the curve is drawn less finely, not cut off.
          const isRefined = pointCount < POINT_LIMIT && square.size > LARGEST_UNREFINED_PARTS;
          let previous = start;
          for (const point of isRefined ? refined(g, start, end, screen, 0) : [end]) {
            segments.push([previous, point]);
            previous = point;
            pointCount += 1;
          }
        }
      }
    }
  }
  return joined(segments).map((points) => ({ points, part: 'normal' }));
}

const IS_TRUE_OF_DIFFERENCE: Readonly<Record<Relation, (difference: number) => boolean>> = {
  less: (value) => value < 0,
  lessOrEqual: (value) => value <= 0,
  greater: (value) => value > 0,
  greaterOrEqual: (value) => value >= 0,
};

/** Where an inequality stops being true along a side, by halving: this works across a pole and the edge of a domain too. */
function edgeOfTruth(isTrueAt: (point: Point) => boolean, trueEnd: Point, falseEnd: Point): Point {
  let [inside, outside] = [trueEnd, falseEnd];
  for (let step = 0; step < BISECTIONS_TO_AN_EDGE; step += 1) {
    const middle = along(inside, outside, 0.5);
    if (isTrueAt(middle)) inside = middle;
    else outside = middle;
  }
  return inside;
}

/** The true part of a cell that is not all one thing. */
function cutCell(isTrueAt: (point: Point) => boolean, corners: readonly CellCorner<boolean>[]): readonly (readonly Point[])[] {
  const outline: { readonly point: Point; readonly isCorner: boolean }[] = [];
  for (const [side, first] of corners.entries()) {
    const second = corners[(side + 1) % corners.length] ?? first;
    if (first.value) outline.push({ point: first.point, isCorner: true });
    if (first.value !== second.value) {
      const [trueEnd, falseEnd] = first.value ? [first, second] : [second, first];
      outline.push({ point: edgeOfTruth(isTrueAt, trueEnd.point, falseEnd.point), isCorner: false });
    }
  }
  const [bottomLeft, bottomRight, topRight] = corners;
  const isDiagonal = bottomLeft !== undefined && bottomRight !== undefined && topRight !== undefined &&
    bottomLeft.value === topRight.value && bottomLeft.value !== bottomRight.value && corners[3]?.value === bottomRight.value;
  if (!isDiagonal || isTrueAt(along(bottomLeft.point, topRight.point, 0.5))) return [outline.map(({ point }) => point)];
  // Two opposite corners, not joined through the middle: a triangle at each.
  const firstCorner = outline.findIndex(({ isCorner }) => isCorner);
  const turned = [...outline.slice(firstCorner), ...outline.slice(0, firstCorner)].map(({ point }) => point);
  return [[turned[5], turned[0], turned[1]], [turned[2], turned[3], turned[4]]].map((triangle) => triangle.flatMap((point) => point ?? []));
}

/** The side of a boundary that is true, as polygons to fill. */
export function sampleRegion(left: Expr, relation: Relation, right: Expr, parameters: ParameterValues, view: Viewport): RegionDrawing {
  const screen = screenOf(view);
  if (screen === null) return { inside: [], boundary: [] };
  const g = difference(left, right, parameters);
  const isTrueAt = ({ x, y }: Point): boolean => IS_TRUE_OF_DIFFERENCE[relation](g(x, y));
  const grid = gridOver(screen);
  const truths = valuesAtCorners(grid, isTrueAt);
  const inside: (readonly Point[])[] = [];
  for (let row = 0; row < grid.rows; row += 1) {
    let runStart: number | null = null;
    // Whole cells side by side are filled as one rectangle.
    const endRun = (column: number): void => {
      if (runStart === null) return;
      inside.push([grid.corner(runStart, row), grid.corner(column, row), grid.corner(column, row + 1), grid.corner(runStart, row + 1)]);
      runStart = null;
    };
    for (let column = 0; column < grid.columns; column += 1) {
      const corners = cornersOfCell(grid, truths, column, row, false);
      const trueCount = corners.filter(({ value }) => value).length;
      if (trueCount === corners.length) {
        runStart ??= column;
        continue;
      }
      endRun(column);
      if (trueCount > 0) inside.push(...cutCell(isTrueAt, corners));
    }
    endRun(grid.columns);
  }
  return { inside, boundary: sampleImplicit(left, right, parameters, view) };
}
