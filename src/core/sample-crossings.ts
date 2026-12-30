// Finds where an implicit curve crosses itself, the places where the value and both gradients are 0, and cuts the cells
// there into smaller squares (spec 2.6).

/** A place on the grid, counted in cells from its bottom left corner. */
export interface GridPlace { readonly column: number; readonly row: number }

/** The value of left - right at a place on the grid, whole or not. */
export type ValueOnGrid = (column: number, row: number) => number;

/** Step, in cells, used to measure gradients. */
const GRADIENT_STEP = 1e-3;
const MOST_NEWTON_STEPS = 30;
/** A step this small, in cells, has arrived: a small part of a pixel. */
const SETTLED_STEP = 0.01;
/** How far from the middle of the cell it started in a crossing may be found. */
const FURTHEST_FROM_START = 1.5;
/** The value at a crossing is at most this share of the values around it. Branches that nearly meet pass as well. */
const LARGEST_SHARE_AT_CROSSING = 0.1;
/** A value this small a share of those around it is 0: the place is on the curve. */
const SHARE_THAT_IS_ZERO = 1e-9;
const SAME_CROSSING = 0.25;
/** A curve with more crossings than this has them looked into only as far as this. */
const MOST_CROSSINGS = 200;

type Corners = readonly (readonly number[])[];

/** Parts along each side of a cell where the curve crosses itself: down to half a pixel. */
export const PARTS_PER_CELL = 16;
/**
 * Where two branches share a cell, all of it is cut down: to one part (half a pixel) beside a crossing, and to two
 * further along.
 */
const PARTS_WHERE_CROWDED_BESIDE = 1;
const PARTS_WHERE_CROWDED_BEYOND = 2;
/** The most cells followed outwards from crossings while the branches stay that close. */
const MOST_FOLLOWED_CELLS = 600;

/** A square of the grid. Its place and size are in parts, PARTS_PER_CELL to a whole cell. */
export interface Square { readonly across: number; readonly up: number; readonly size: number }

/** The corners of a cell, anticlockwise from the bottom left. Side n runs from corner n to the next. */
export const CELL_CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;

/** Whether the numbers are on both sides of 0, or on it. */
const spansZero = (numbers: readonly number[]): boolean => Math.min(...numbers) <= 0 && Math.max(...numbers) >= 0;

/** Whether the curve is near a cell: the values at the corners around it are not all on one side of 0. */
function isCurveNear(values: Corners, column: number, row: number): boolean {
  let hasNegative = false;
  let hasPositive = false;
  for (let up = row - 1; up <= row + 2; up += 1) {
    const line = values[up];
    if (line === undefined) continue;
    for (let across = column - 1; across <= column + 2; across += 1) {
      const value = line[across] ?? NaN;
      if (value <= 0) hasNegative = true;
      if (value >= 0) hasPositive = true;
    }
  }
  return hasNegative && hasPositive;
}

/** Whether both gradients change sign across a cell, judged from the values already at the corners around it. */
function mayTurnBothWays(values: Corners, column: number, row: number): boolean {
  const at = (across: number, up: number): number => {
    const line = values[Math.min(values.length - 1, Math.max(0, up))];
    return line?.[Math.min(line.length - 1, Math.max(0, across))] ?? NaN;
  };
  let leastAcross = Infinity;
  let mostAcross = -Infinity;
  let leastUp = Infinity;
  let mostUp = -Infinity;
  for (let up = row; up <= row + 1; up += 1) {
    for (let across = column; across <= column + 1; across += 1) {
      const gradientAcross = at(across + 1, up) - at(across - 1, up);
      const gradientUp = at(across, up + 1) - at(across, up - 1);
      leastAcross = Math.min(leastAcross, gradientAcross);
      mostAcross = Math.max(mostAcross, gradientAcross);
      leastUp = Math.min(leastUp, gradientUp);
      mostUp = Math.max(mostUp, gradientUp);
    }
  }
  return leastAcross <= 0 && mostAcross >= 0 && leastUp <= 0 && mostUp >= 0;
}

/** The sizes of the values at the grid corners around a place. */
function sizesAround(values: Corners, { column, row }: GridPlace): readonly number[] {
  const around: number[] = [];
  for (let up = Math.floor(row) - 1; up <= Math.floor(row) + 2; up += 1) {
    for (let across = Math.floor(column) - 1; across <= Math.floor(column) + 2; across += 1) {
      const value = values[up]?.[across];
      if (value !== undefined && Number.isFinite(value)) around.push(Math.abs(value));
    }
  }
  return around;
}

/** Newton's method on the two gradients: where the surface is flat, or null if that cannot be found nearby. */
function flatPlaceNear(g: ValueOnGrid, start: GridPlace): GridPlace | null {
  let { column, row } = start;
  const h = GRADIENT_STEP;
  for (let step = 0; step < MOST_NEWTON_STEPS; step += 1) {
    const centre = g(column, row);
    const [right, left, above, below] = [g(column + h, row), g(column - h, row), g(column, row + h), g(column, row - h)];
    const gradientAcross = (right - left) / (2 * h);
    const gradientUp = (above - below) / (2 * h);
    const curveAcross = (right - 2 * centre + left) / (h * h);
    const curveUp = (above - 2 * centre + below) / (h * h);
    const twist = (g(column + h, row + h) - g(column - h, row + h) - g(column + h, row - h) + g(column - h, row - h)) / (4 * h * h);
    const determinant = curveAcross * curveUp - twist * twist;
    const moveAcross = (twist * gradientUp - curveUp * gradientAcross) / determinant;
    const moveUp = (twist * gradientAcross - curveAcross * gradientUp) / determinant;
    if (!Number.isFinite(moveAcross) || !Number.isFinite(moveUp)) return null;
    column += moveAcross;
    row += moveUp;
    if (Math.abs(column - start.column) > FURTHEST_FROM_START || Math.abs(row - start.row) > FURTHEST_FROM_START) return null;
    if (Math.hypot(moveAcross, moveUp) < SETTLED_STEP) return { column, row };
  }
  return null;
}

/**
 * Where the value is 0 the place is on the curve, even if every corner nearby is on one side, as in the narrow angle
 * between two lines. Where it is only small, the curve has to be seen nearby.
 */
function isOnCurve(g: ValueOnGrid, values: Corners, place: GridPlace): boolean {
  const share = Math.abs(g(place.column, place.row)) / Math.max(...sizesAround(values, place));
  if (share <= SHARE_THAT_IS_ZERO) return true;
  return share <= LARGEST_SHARE_AT_CROSSING && isCurveNear(values, Math.floor(place.column), Math.floor(place.row));
}

/** The crossings of the curve. values holds the value at every grid corner, row by row. */
export function findCrossings(g: ValueOnGrid, values: Corners): readonly GridPlace[] {
  const crossings: GridPlace[] = [];
  const columns = (values[0]?.length ?? 1) - 1;
  for (let row = 0; row < values.length - 1; row += 1) {
    for (let column = 0; column < columns && crossings.length < MOST_CROSSINGS; column += 1) {
      if (!mayTurnBothWays(values, column, row)) continue;
      const place = flatPlaceNear(g, { column: column + 0.5, row: row + 0.5 });
      if (place === null || !isOnCurve(g, values, place)) continue;
      const isNew = crossings.every((other) => Math.hypot(other.column - place.column, other.row - place.row) > SAME_CROSSING);
      if (isNew) crossings.push(place);
    }
  }
  return crossings;
}

/** A square cut into smaller ones: all down to largest, and further, to one part, around a crossing. */
function squaresAround(square: Square, crossings: readonly GridPlace[], largest: number): readonly Square[] {
  const { across, up, size } = square;
  const isNearCrossing = crossings.some(({ column, row }) =>
    Math.max(across - column * PARTS_PER_CELL, column * PARTS_PER_CELL - across - size) < size &&
    Math.max(up - row * PARTS_PER_CELL, row * PARTS_PER_CELL - up - size) < size);
  if (size === 1 || (size <= largest && !isNearCrossing)) return [square];
  const half = size / 2;
  return [[0, 0], [half, 0], [0, half], [half, half]].flatMap(([right = 0, above = 0]) =>
    squaresAround({ across: across + right, up: up + above, size: half }, crossings, largest));
}

/** Whether two branches may be too close for a whole cell to tell apart: a side that the curve crosses twice. */
function isCrowded(g: ValueOnGrid, column: number, row: number): boolean {
  const corners = CELL_CORNERS.map(([across, up]) => [column + across, row + up] as const);
  return corners.some(([fromColumn, fromRow], side) => {
    const [toColumn, toRow] = corners[(side + 1) % corners.length] ?? [fromColumn, fromRow];
    let changesOnSide = 0;
    let wasPositive: boolean | null = null;
    for (let step = 0; step <= PARTS_PER_CELL; step += 1) {
      const share = step / PARTS_PER_CELL;
      const value = g(fromColumn + share * (toColumn - fromColumn), fromRow + share * (toRow - fromRow));
      if (Number.isNaN(value)) continue;
      if (wasPositive !== null && wasPositive !== value >= 0) changesOnSide += 1;
      wasPositive = value >= 0;
    }
    return changesOnSide > 1;
  });
}

/**
 * The cells that are cut up, by number (row by row), with their squares: those around each crossing, and then outwards
 * for as long as the branches are too close together for whole cells to tell apart.
 */
export function splitCells(g: ValueOnGrid, columns: number, rows: number, crossings: readonly GridPlace[]): ReadonlyMap<number, readonly Square[]> {
  const split = new Map<number, readonly Square[]>();
  const seen = new Set<number>();
  const waiting: GridPlace[] = [];
  const visit = (column: number, row: number, isBesideCrossing: boolean): void => {
    const number = row * columns + column;
    if (column < 0 || row < 0 || column >= columns || row >= rows || seen.has(number)) return;
    seen.add(number);
    const isShared = isCrowded(g, column, row);
    if (!isShared && !isBesideCrossing) return;
    // Only a crossing this close can cut a cell further.
    const near = crossings.filter((other) => Math.abs(other.column - column - 0.5) < 2 && Math.abs(other.row - row - 0.5) < 2);
    const cell = { across: column * PARTS_PER_CELL, up: row * PARTS_PER_CELL, size: PARTS_PER_CELL };
    const crowdedParts = isBesideCrossing ? PARTS_WHERE_CROWDED_BESIDE : PARTS_WHERE_CROWDED_BEYOND;
    split.set(number, squaresAround(cell, near, isShared ? crowdedParts : PARTS_PER_CELL));
    if (isShared) waiting.push({ column, row });
  };
  const visitAround = ({ column, row }: GridPlace, isBesideCrossing: boolean): void => {
    for (let up = -1; up <= 1; up += 1) {
      for (let across = -1; across <= 1; across += 1) visit(column + across, row + up, isBesideCrossing);
    }
  };
  for (const crossing of crossings) visitAround({ column: Math.floor(crossing.column), row: Math.floor(crossing.row) }, true);
  const mostCells = split.size + MOST_FOLLOWED_CELLS;
  for (let next = waiting.shift(); next !== undefined && split.size < mostCells; next = waiting.shift()) visitAround(next, false);
  return split;
}
