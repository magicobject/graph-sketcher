// The two sides of an equation in x and y, taken away from each other and looked at on a net of places half a pixel
// apart, inside one allowance of work for the whole drawing (spec 2.6).
import { compileInXAndY } from './evaluate.ts';
import { substituteParameters } from './references.ts';
import type { Screen } from './sample-trace.ts';
import { shortestWavePx, spreadShares, valueIfNeverZero } from './sample-waves.ts';
import { innerParts } from './trouble-spots-reading.ts';
import { suspectsIn } from './trouble-spots-suspects.ts';
import type { Expr, ParameterValues, Point } from './types.ts';

export type TwoVariables = (x: number, y: number) => number;

/** The smallest cell is half a pixel: one part. Every place on the net is a whole number of parts from the bottom left. */
const PARTS_PER_PX = 2;
/** Cells are 8 pixels to start with, unless there would be too many of them, the curve is in nearly all of them or it repeats too quickly. */
const USUAL_FIRST_CELL_PARTS = 16;
const SMALLEST_FIRST_CELL_PARTS = 4;
/** With this many first cells to a wave, a loop of the curve cannot fall between their corners unseen. */
const FIRST_CELLS_PER_WAVE = 4;
/** Where first cells are smaller than usual, the window is gone over in squares of this size first, at this many places in each. */
const SQUARE_PARTS = 64;
const PLACES_PER_SQUARE = 16;
/**
 * The work allowed for one drawing. One unit is about one step of arithmetic, so a long equation gets fewer places
 * than a short one, and both take about as long.
 */
const ALLOWANCE = 4_000_000;
/** The same where waves need smaller first cells, which make more lines to work out. Too little would cut off the ends of loops. */
const ALLOWANCE_FOR_WAVES = 8_000_000;
/** The share of the allowance that the values on the first grid may use. */
const SHARE_FOR_FIRST_GRID = 0.3;
/** With more crossings than this on the first grid the curve is too fine for the screen, whatever the size of the cells. */
const MOST_FIRST_CROSSINGS = 16_000;
/** The same where waves need smaller first cells. Any more loops than this lets through would need more points than there are. */
const MOST_FIRST_CROSSINGS_FOR_WAVES = 32_000;
/** With more than this for each cell, the curve is in nearly every cell. */
const DENSE_CROSSINGS_PER_CELL = 0.6;
/** Finding the places where the equation breaks may use this share, at about this many values of everything for each. */
const SHARE_FOR_BREAKS = 0.5;
const VALUES_PER_BREAK = 8;
/** What it takes to look a value up and store it, whatever the equation. */
const STEPS_PER_VALUE = 8;
/** What it takes besides to store and look up a value that is not on the first grid. */
const STEPS_PER_STORED_VALUE = 30;
const STEPS_PER_FUNCTION = 4;

/** What is left of the allowance. It may go a little below 0. */
export interface Work { left: number }

/** A function's values on the net. */
export interface Layer {
  readonly valueOf: TwoVariables;
  /** The corners of the first cells, and one more all round the window, row by row. */
  readonly first: Float64Array;
  /** The other places looked at, by name. */
  readonly others: Map<number, number>;
}

/** The first cells, which cover the whole view. */
export interface Net {
  readonly screen: Screen;
  readonly columns: number;
  readonly rows: number;
  /** The side of a first cell. A power of 2. */
  readonly cellParts: number;
}

export interface Field extends Net {
  /** left - right. NaN wherever either side has no value. */
  readonly difference: Layer;
  /** The equation can only have a gap, a jump or a corner where one of these is 0. */
  readonly suspects: readonly Layer[];
  readonly work: Work;
  /** The work it takes to find one value of everything. */
  readonly stepsPerPlace: number;
}

function stepsIn(expr: Expr): number {
  const own = expr.kind === 'call' || expr.kind === 'log' || expr.kind === 'root' || (expr.kind === 'binary' && expr.operator === 'power') ? STEPS_PER_FUNCTION : 1;
  return innerParts(expr).reduce((sum, part) => sum + stepsIn(part), own);
}

/** The point at a place on the net, or between places. */
export function pointAt({ screen, columns, rows, cellParts }: Net, across: number, up: number): Point {
  const { view } = screen;
  return {
    x: view.left + ((view.right - view.left) * across) / (columns * cellParts),
    y: view.bottom + ((view.top - view.bottom) * up) / (rows * cellParts),
  };
}

/** A place's own number. Places up to one first cell outside the window have one too. */
export const nameOf = ({ columns, cellParts }: Field, across: number, up: number): number =>
  (up + cellParts) * ((columns + 2) * cellParts + 1) + across + cellParts;

/** Whether the cell with this bottom left corner is one of those that are drawn. */
export const isInsideWindow = ({ columns, rows, cellParts }: Field, across: number, up: number): boolean =>
  across >= 0 && up >= 0 && across < columns * cellParts && up < rows * cellParts;

/** Where in first the corner of a first cell is. Column and row may be -1, and one more than there are. */
export const firstIndex = ({ columns }: Pick<Net, 'columns'>, column: number, row: number): number => (row + 1) * (columns + 3) + column + 1;

export function valueAt(field: Field, layer: Layer, across: number, up: number): number {
  const { cellParts } = field;
  if (across % cellParts === 0 && up % cellParts === 0) return layer.first[firstIndex(field, across / cellParts, up / cellParts)] ?? NaN;
  const name = nameOf(field, across, up);
  const known = layer.others.get(name);
  if (known !== undefined) return known;
  const { x, y } = pointAt(field, across, up);
  const value = layer.valueOf(x, y);
  field.work.left -= STEPS_PER_STORED_VALUE;
  layer.others.set(name, value);
  return value;
}

export const isPositive = (value: number): boolean => value >= 0;

/** How many neighbouring corners of the first cells have the curve, or a jump, between them. */
function countSignChanges({ first }: Layer, corners: number): number {
  let count = 0;
  for (let index = corners; index < first.length; index += 1) {
    const value = first[index] ?? NaN;
    const before = first[index - 1] ?? NaN;
    const below = first[index - corners] ?? NaN;
    if (value >= 0 ? before < 0 : value < 0 && before >= 0) count += 1;
    if (value >= 0 ? below < 0 : value < 0 && below >= 0) count += 1;
  }
  return count;
}

function sizeOf(screen: Screen, cellParts: number): { readonly columns: number; readonly rows: number } {
  return { columns: Math.ceil((screen.widthPx * PARTS_PER_PX) / cellParts), rows: Math.ceil((screen.heightPx * PARTS_PER_PX) / cellParts) };
}

function isOneCell(screen: Screen, cellParts: number): boolean {
  const { columns, rows } = sizeOf(screen, cellParts);
  return columns === 1 && rows === 1;
}

/** A square of the window without the curve or a break anywhere in it has one value of each function, right in its sign. */
type EmptySquares = ReadonlyMap<number, readonly number[]>;

const NO_EMPTY_SQUARES: EmptySquares = new Map();

/** The number of the square that a corner is in. Those outside the window go with the nearest square. */
function squareOf({ columns, rows, cellParts }: Net, column: number, row: number): number {
  const cellsPerSquare = SQUARE_PARTS / cellParts;
  const across = Math.floor(Math.min(columns - 1, Math.max(0, column)) / cellsPerSquare);
  const up = Math.floor(Math.min(rows - 1, Math.max(0, row)) / cellsPerSquare);
  return up * Math.ceil(columns / cellsPerSquare) + across;
}

/** The squares that have neither the curve nor a break, judged from a few places in each. */
function emptySquaresIn(net: Net, functions: readonly TwoVariables[]): EmptySquares {
  const { columns, rows, cellParts } = net;
  const cellsPerSquare = SQUARE_PARTS / cellParts;
  const empty = new Map<number, readonly number[]>();
  for (let row = 0; row < rows; row += cellsPerSquare) {
    for (let column = 0; column < columns; column += cellsPerSquare) {
      const places = Array.from({ length: PLACES_PER_SQUARE }, (_, index) => {
        const share = spreadShares(index);
        return pointAt(net, column * cellParts + share.x * SQUARE_PARTS, row * cellParts + share.y * SQUARE_PARTS);
      });
      const values: number[] = [];
      for (const valueOf of functions) {
        const value = valueIfNeverZero(places.map(({ x, y }) => valueOf(x, y)));
        if (value === null) break;
        values.push(value);
      }
      if (values.length === functions.length) empty.set(squareOf(net, column, row), values);
    }
  }
  return empty;
}

/** The values of one of the functions at the corners of the first cells. */
function layerOf(valueOf: TwoVariables, index: number, net: Net, emptySquares: EmptySquares): Layer {
  const { columns, rows, cellParts } = net;
  const first = new Float64Array((columns + 3) * (rows + 3));
  for (let row = -1; row <= rows + 1; row += 1) {
    for (let column = -1; column <= columns + 1; column += 1) {
      const known = emptySquares.size === 0 ? undefined : emptySquares.get(squareOf(net, column, row))?.[index];
      const { x, y } = pointAt(net, column * cellParts, row * cellParts);
      first[firstIndex(net, column, row)] = known ?? valueOf(x, y);
    }
  }
  return { valueOf, first, others: new Map() };
}

/** Whether there are more crossings or breaks on the first grid than can be followed, or would be with this many times as many. */
function isTooFine({ difference, suspects, columns, stepsPerPlace }: Field, times: number, mostCrossings = MOST_FIRST_CROSSINGS): boolean {
  const breakCount = times * suspects.reduce((sum, suspect) => sum + countSignChanges(suspect, columns + 3), 0);
  const crossingCount = times * countSignChanges(difference, columns + 3);
  return crossingCount > mostCrossings || breakCount * VALUES_PER_BREAK * stepsPerPlace > ALLOWANCE * SHARE_FOR_BREAKS;
}

/** Whether the curve is in nearly every one of the first cells. */
const isDense = ({ difference, columns, rows }: Field): boolean =>
  countSignChanges(difference, columns + 3) > DENSE_CROSSINGS_PER_CELL * columns * rows;

/** left - right over the whole view. The first cells are larger than 8 pixels if those alone would use up the allowance, and smaller for fine waves. */
export function fieldOver(left: Expr, right: Expr, parameters: ParameterValues, screen: Screen): Field {
  const expr = substituteParameters({ kind: 'binary', operator: 'subtract', left, right }, parameters);
  const suspects = suspectsIn(expr);
  const work: Work = { left: ALLOWANCE };
  const counted = (part: Expr): TwoVariables => {
    const steps = stepsIn(part) + STEPS_PER_VALUE;
    const valueOf = compileInXAndY(part, {});
    return (x, y) => {
      work.left -= steps;
      return valueOf(x, y);
    };
  };
  const functions = [expr, ...suspects].map(counted);
  const stepsPerPlace = [expr, ...suspects].reduce((sum, part) => sum + stepsIn(part) + STEPS_PER_VALUE, 0);
  const placeCount = (cellParts: number): number => {
    const { columns, rows } = sizeOf(screen, cellParts);
    return (columns + 3) * (rows + 3);
  };
  const hasRoomFor = (cellParts: number): boolean => placeCount(cellParts) * stepsPerPlace <= ALLOWANCE * SHARE_FOR_FIRST_GRID;
  const fieldOf = (cellParts: number, emptySquares = NO_EMPTY_SQUARES): Field => {
    const net = { screen, cellParts, ...sizeOf(screen, cellParts) };
    const [difference, ...rest] = functions.map((valueOf, index) => layerOf(valueOf, index, net, emptySquares));
    if (difference === undefined) throw new Error('A field always has its own function');
    return { ...net, difference, suspects: rest, work, stepsPerPlace };
  };
  /** Smaller first cells, where waves need them and there is work for them. null if the usual ones will do, or have to. */
  const fieldForWaves = (): Field | null => {
    const largestParts = ((shortestWavePx(expr, screen) ?? Infinity) * PARTS_PER_PX) / FIRST_CELLS_PER_WAVE;
    let cellParts = USUAL_FIRST_CELL_PARTS;
    while (cellParts > largestParts && cellParts > SMALLEST_FIRST_CELL_PARTS) cellParts /= 2;
    for (; cellParts < USUAL_FIRST_CELL_PARTS; cellParts *= 2) {
      const net = { screen, cellParts, ...sizeOf(screen, cellParts) };
      const emptySquares = emptySquaresIn(net, functions);
      const squareCount = Math.ceil((net.columns * cellParts) / SQUARE_PARTS) * Math.ceil((net.rows * cellParts) / SQUARE_PARTS);
      const placesNeeded = placeCount(cellParts) * (1 - emptySquares.size / squareCount);
      if (placesNeeded * stepsPerPlace > ALLOWANCE_FOR_WAVES * SHARE_FOR_FIRST_GRID) continue;
      const field = fieldOf(cellParts, emptySquares);
      if (isTooFine(field, 1, MOST_FIRST_CROSSINGS_FOR_WAVES)) continue;
      work.left += ALLOWANCE_FOR_WAVES - ALLOWANCE;
      return field;
    }
    // The usual first cells get the whole of their allowance, whatever has been tried.
    work.left = ALLOWANCE;
    return null;
  };
  let cellParts = USUAL_FIRST_CELL_PARTS;
  while (!hasRoomFor(cellParts) && !isOneCell(screen, cellParts)) cellParts *= 2;
  let field = fieldForWaves() ?? fieldOf(cellParts);
  // Smaller cells for waves have been looked at already, and may have more crossings.
  while (field.cellParts >= USUAL_FIRST_CELL_PARTS && isTooFine(field, 1) && !isOneCell(screen, field.cellParts)) field = fieldOf(2 * field.cellParts);
  // Where the curve is nearly everywhere, nearly every cell would be cut, so all of them are at once. Half the size has twice the crossings.
  while (field.cellParts > SMALLEST_FIRST_CELL_PARTS && hasRoomFor(field.cellParts / 2) && isDense(field) && !isTooFine(field, 2)) field = fieldOf(field.cellParts / 2);
  return field;
}
