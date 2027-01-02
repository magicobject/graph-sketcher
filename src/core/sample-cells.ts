// Cuts the window into square cells, small wherever a larger one cannot be trusted to show the curve (spec 2.6).
import { firstIndex, isInsideWindow, isPositive, nameOf, pointAt, squareOf, type Field, type Layer } from './sample-field.ts';
import { lineBetween, placesBesideMiddle } from './sample-lines.ts';
import { isCrowded, pointOfMark, sideFinder, type Side, type SideFinder, type SideMark, type SidePlace } from './sample-sides.ts';
import { TOLERANCE_PX } from './sample-trace.ts';
import type { Point } from './types.ts';

/** A square of the net: its bottom left corner and the length of its sides, in parts. */
export interface Cell { readonly across: number; readonly up: number; readonly size: number }

export interface Cells {
  readonly sideAt: SideFinder;
  /** The lines of the curve in each cell that has any, by the cell's key. */
  readonly linesByCell: ReadonlyMap<number, readonly (readonly Point[])[]>;
  /** Whether a cell has been cut into four. */
  readonly isCut: (cell: Cell) => boolean;
  readonly keyOf: (cell: Cell) => number;
  /** The squares judged to be empty, and in which no cell has been cut or has a line since. */
  readonly emptySquares: ReadonlySet<number>;
}

/** The work of looking at a cell, besides finding values. */
const STEPS_PER_CELL = 100;
/** About how many values it takes to cut a cell and look at its four parts. */
const VALUES_PER_CUT = 8;
/** The same to find the two ends of a line and check that it is on the curve. */
const VALUES_PER_LINE = 10;
/** In a cell this small, a pixel, a straight line between two crossings is close enough. */
const LARGEST_UNCHECKED_PARTS = 2;

/** One side of a cell, met on the way round it anticlockwise. */
export interface SideOfCell { readonly place: SidePlace; readonly isBackwards: boolean }

export function sidesOf({ across, up, size }: Cell): readonly SideOfCell[] {
  return [
    { place: { across, up, isUpright: false, size }, isBackwards: false },
    { place: { across: across + size, up, isUpright: true, size }, isBackwards: false },
    { place: { across, up: up + size, isUpright: false, size }, isBackwards: true },
    { place: { across, up, isUpright: true, size }, isBackwards: true },
  ];
}

export function quartersOf({ across, up, size }: Cell): readonly Cell[] {
  const half = size / 2;
  return [
    { across, up, size: half }, { across: across + half, up, size: half },
    { across, up: up + half, size: half }, { across: across + half, up: up + half, size: half },
  ];
}

export function halvesOf({ across, up, isUpright, size }: SidePlace): readonly SidePlace[] {
  const half = size / 2;
  return [{ across, up, isUpright, size: half }, { across: isUpright ? across : across + half, up: isUpright ? up + half : up, isUpright, size: half }];
}

const isCrossing = ({ kind }: SideMark): boolean => kind === 'crossing';
const crossingCount = ({ marks }: Side): number => (marks.length === 0 ? 0 : marks.filter(isCrossing).length);

/** The first cells with a side that is crossed, or that may be crossed more often than its ends show, or that breaks. */
function cellsToLookAt(field: Field): readonly Cell[] {
  const { columns, rows, cellParts, squares } = field;
  const isWanted = new Uint8Array(columns * rows);
  const isQuiet = ({ first }: Layer, start: number, step: number): boolean => {
    const [value, next] = [first[start] ?? NaN, first[start + step] ?? NaN];
    // Two ends with no value have a break between them only if some suspect shows it.
    if (Number.isNaN(value) || Number.isNaN(next)) return Number.isNaN(value) && Number.isNaN(next);
    return isPositive(value) === isPositive(next) && !isCrowded(first[start - step] ?? NaN, value, next, first[start + 2 * step] ?? NaN);
  };
  const layers = [field.difference, ...field.suspects];
  const mark = (column: number, row: number): void => {
    if (column >= 0 && row >= 0 && column < columns && row < rows) isWanted[row * columns + column] = 1;
  };
  for (let row = 0; row <= rows; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      if (squares?.empty.has(squareOf(squares, column, row)) === true) continue;
      const start = firstIndex(field, column, row);
      if (column < columns && !layers.every((layer) => isQuiet(layer, start, 1))) {
        mark(column, row);
        mark(column, row - 1);
      }
      if (row < rows && !layers.every((layer) => isQuiet(layer, start, columns + 3))) {
        mark(column, row);
        mark(column - 1, row);
      }
    }
  }
  const cells: Cell[] = [];
  for (const [index, wanted] of isWanted.entries()) {
    if (wanted === 1) cells.push({ across: (index % columns) * cellParts, up: Math.floor(index / columns) * cellParts, size: cellParts });
  }
  return cells;
}

/** What is met on the way round a cell, and whether every side can be trusted. */
interface Outline { readonly marks: readonly SideMark[]; readonly isTrusted: boolean }

function outlineOf(sideAt: SideFinder, cell: Cell): Outline {
  const marks: SideMark[] = [];
  let isTrusted = true;
  for (const { place, isBackwards } of sidesOf(cell)) {
    const side = sideAt(place);
    isTrusted &&= side.isTrusted;
    if (side.marks.length > 0) marks.push(...(isBackwards ? [...side.marks].reverse() : side.marks));
  }
  return { marks, isTrusted };
}

/** Whether the relation of a region can be true at one of two values and not at the other. */
const isEdgeBetween = (one: number, other: number): boolean => Number.isNaN(one) !== Number.isNaN(other) || (!Number.isNaN(one) && Math.sign(one) !== Math.sign(other));

/** Whether the edges of a region that are breaks and not the curve are one straight line across a cell, or there are none. */
function isBreakStraight(field: Field, { across, up, size }: Cell, marks: readonly SideMark[]): boolean {
  const { screen, difference: { valueOf } } = field;
  const edges = marks.filter((mark) => mark.kind === 'break').filter(({ before, after }) => isEdgeBetween(before, after));
  const [start, end] = edges;
  if (start === undefined) return true;
  if (end === undefined || edges.length > 2 || marks.some(isCrossing)) return false;
  // Where only one of them has a value of 0 beside it, the curve runs along that side too.
  const [hasZeroAtStart, hasZeroAtEnd] = [start, end].map(({ before, after }) => before === 0 || after === 0);
  if (hasZeroAtStart !== hasZeroAtEnd) return false;
  const [lowest, highest] = [pointAt(field, across, up), pointAt(field, across + size, up + size)];
  const isAlong = (one: number, other: number, low: number, high: number): boolean => one === other && (one === low || one === high);
  if (isAlong(start.point.x, end.point.x, lowest.x, highest.x) || isAlong(start.point.y, end.point.y, lowest.y, highest.y)) return true;
  const besideMiddle = placesBesideMiddle(start.point, end.point, screen);
  const [left, right] = [besideMiddle(TOLERANCE_PX), besideMiddle(-TOLERANCE_PX)];
  return isEdgeBetween(valueOf(left.x, left.y), valueOf(right.x, right.y));
}

/** Each two neighbours in a list: the first with the second, the third with the fourth. */
const inPairs = (points: readonly Point[]): readonly (readonly Point[])[] =>
  points.flatMap((point, index) => {
    const next = points[index + 1];
    return index % 2 === 0 && next !== undefined ? [[point, next]] : [];
  });

/** The best lines there are for a cell that is not going to be cut: the smallest, or one the allowance has no room for. */
function linesAsTheyAre(field: Field, cell: Cell, marks: readonly SideMark[]): readonly (readonly Point[])[] {
  const [one, other] = marks;
  if (one?.kind === 'crossing' && other?.kind === 'crossing' && marks.length === 2) return [[pointOfMark(one), pointOfMark(other)]];
  const firstBreak = marks.findIndex((mark) => !isCrossing(mark));
  if (firstBreak === -1) {
    const points = marks.map(pointOfMark);
    if (points.length !== 4) return inPairs(points);
    // Two branches. The value in the middle says which corners are joined, and the others are cut off.
    const { across, up, size } = cell;
    const { x, y } = pointAt(field, across + size / 2, up + size / 2);
    const corner = field.difference.valueOf(pointAt(field, across, up).x, pointAt(field, across, up).y);
    const isCornerJoined = isPositive(corner) === isPositive(field.difference.valueOf(x, y));
    const [direct, turned] = [inPairs(points), inPairs([...points.slice(1), ...points.slice(0, 1)])];
    // A line from a point to itself is where two branches cross a side too close to tell apart: they run on across the cell.
    const isAcross = (lines: readonly (readonly Point[])[]): boolean => lines.every(([start, end]) => start !== end);
    const [likely, other] = isCornerJoined ? [direct, turned] : [turned, direct];
    return isAcross(likely) || !isAcross(other) ? likely : other;
  }
  // The curve does not run across a break. What is left over on the two sides of one is less than a cell apart.
  const lines: (readonly Point[])[] = [];
  const leftOver: Point[] = [];
  let sinceBreak: Point[] = [];
  for (const mark of [...marks.slice(firstBreak + 1), ...marks.slice(0, firstBreak + 1)]) {
    if (isCrossing(mark)) {
      sinceBreak.push(pointOfMark(mark));
      continue;
    }
    lines.push(...inPairs(sinceBreak));
    leftOver.push(...sinceBreak.slice(sinceBreak.length - (sinceBreak.length % 2)));
    sinceBreak = [];
  }
  return [...lines, ...inPairs(leftOver)];
}

/** At even intervals, as many of a list as there is room for. */
function evenly<Item>(items: readonly Item[], most: number): ReadonlySet<Item> {
  if (items.length <= most) return new Set(items);
  return new Set(Array.from({ length: Math.max(0, Math.floor(most)) }, (_, index) => items[Math.floor((index * items.length) / most)]).flatMap((item) => item ?? []));
}

/** Which cells have been cut into four. */
interface CutTree {
  readonly keyOf: (cell: Cell) => number;
  readonly isCut: (cell: Cell) => boolean;
  readonly cut: (cell: Cell) => void;
  /** The uncut cell, at least as large as a side, on the far side of it. null if that is cut smaller, or if there is none in view. */
  readonly beyond: (side: SideOfCell) => Cell | null;
}

function cutTree(field: Field): CutTree {
  const cutKeys = new Set<number>();
  const keyOf = ({ across, up, size }: Cell): number => nameOf(field, across, up) * 32 + Math.log2(size);
  const isCut = (cell: Cell): boolean => cutKeys.has(keyOf(cell));
  const beyond = ({ place: { across, up, isUpright, size }, isBackwards }: SideOfCell): Cell | null => {
    const outwards = isBackwards === isUpright ? -0.5 : 0.5;
    const [x, y] = isUpright ? [across + outwards, up + size / 2] : [across + size / 2, up + outwards];
    if (!isInsideWindow(field, x, y)) return null;
    const holding = (cellSize: number): Cell => ({ across: Math.floor(x / cellSize) * cellSize, up: Math.floor(y / cellSize) * cellSize, size: cellSize });
    let cell = holding(field.cellParts);
    while (isCut(cell) && cell.size > size) cell = holding(cell.size / 2);
    return isCut(cell) ? null : cell;
  };
  return { keyOf, isCut, cut: (cell) => cutKeys.add(keyOf(cell)), beyond };
}

/** The larger cells beside a cell that is cut that have not seen every crossing on the side they share. */
function neighboursMissingSome(tree: CutTree, sideAt: SideFinder, cell: Cell): readonly Cell[] {
  return sidesOf(cell).flatMap((side) => {
    const onHalves = halvesOf(side.place).reduce((sum, half) => sum + crossingCount(sideAt(half)), 0);
    const neighbour = onHalves === crossingCount(sideAt(side.place)) ? null : tree.beyond(side);
    return neighbour === null || neighbour.size === 1 ? [] : [neighbour];
  });
}

/**
 * All the cells, cut a size at a time over the whole window, for as long as the allowance lasts. isForFill: what lies
 * between the lines matters too, not only the lines.
 */
export function cutIntoCells(field: Field, isForFill: boolean): Cells {
  const { work, stepsPerPlace, squares } = field;
  const isForWaves = squares !== null;
  const sideAt = sideFinder(field);
  const tree = cutTree(field);
  const { keyOf, isCut } = tree;
  const stepsPerLine = STEPS_PER_CELL + VALUES_PER_LINE * stepsPerPlace;
  const linesByCell = new Map<number, readonly (readonly Point[])[]>();
  /** The cells still to be looked at, by size, and those that something other than their outline has shown must be cut. */
  const waiting = new Map<number, Cell[]>([[field.cellParts, [...cellsToLookAt(field)]]]);
  const mustCut = new Set<number>();
  const emptySquares = new Set(squares?.empty.keys());
  let round = 1;
  /** The cells that will not be cut, whose lines are still to be worked out. isChecked: the line must be on the curve. */
  let undrawn: { readonly cell: Cell; readonly marks: readonly SideMark[]; readonly isChecked: boolean }[] = [];

  /** The cells that should have been cut, if there had been work for it. */
  const postponed: Cell[] = [];

  const addWaiting = (cell: Cell): void => {
    const others = waiting.get(cell.size);
    if (others === undefined) waiting.set(cell.size, [cell]);
    else others.push(cell);
  };
  const cutLater = (cell: Cell): void => {
    if (mustCut.has(keyOf(cell))) return;
    mustCut.add(keyOf(cell));
    addWaiting(cell);
  };
  const markNotEmpty = ({ across, up }: Cell): void => {
    if (squares !== null) emptySquares.delete(squareOf(squares, Math.floor(across / field.cellParts), Math.floor(up / field.cellParts)));
  };
  const cutUp = (cell: Cell): void => {
    if (isCut(cell)) return;
    tree.cut(cell);
    markNotEmpty(cell);
    linesByCell.delete(keyOf(cell));
    quartersOf(cell).forEach(addWaiting);
    neighboursMissingSome(tree, sideAt, cell).forEach(cutLater);
  };

  /** Cuts the cells of one size that need it, and as many as there is work for if that is not all. Gives how many. */
  const cutSize = (size: number): number => {
    const cells = (waiting.get(size) ?? []).filter((cell) => !isCut(cell));
    waiting.delete(size);
    work.left -= cells.length * STEPS_PER_CELL;
    const untrusted: { readonly cell: Cell; readonly marks: readonly SideMark[] }[] = [];
    for (const cell of cells) {
      const { marks, isTrusted } = outlineOf(sideAt, cell);
      const count = marks.filter(isCrossing).length;
      const isEdgeKnown = !isForFill || size <= LARGEST_UNCHECKED_PARTS || isBreakStraight(field, cell, marks);
      if (size > 1 && (!isTrusted || !isEdgeKnown || (count !== 0 && count !== 2) || mustCut.has(keyOf(cell)))) untrusted.push({ cell, marks });
      else if (count > 0) undrawn.push({ cell, marks, isChecked: count === 2 && size > LARGEST_UNCHECKED_PARTS });
    }
    // Every cell not cut has its line drawn in the end, and a cell that is cut becomes about three with a line. Cells
    // with nothing to draw need no work kept back, nor do those drawn in an earlier round.
    const undrawnCount = undrawn.length + untrusted.filter(({ cell, marks }) => !isForWaves || (marks.some(isCrossing) && !linesByCell.has(keyOf(cell)))).length;
    const forDrawing = undrawnCount * stepsPerLine;
    const stepsPerCut = VALUES_PER_CUT * stepsPerPlace + 4 * STEPS_PER_CELL + 2 * stepsPerLine;
    // Cut as small as they go, all along a line through them, these may cost more than there is. Then those the curve is
    // known to cross come first, and the others get what that leaves.
    const isShort = isForWaves && round === 1 && untrusted.length * size * stepsPerCut > work.left - forDrawing;
    const first = isShort ? untrusted.filter(({ cell, marks }) => mustCut.has(keyOf(cell)) || marks.some(isCrossing)) : untrusted;
    const affordable = evenly(first, (work.left - forDrawing) / stepsPerCut);
    for (const kept of untrusted) {
      if (affordable.has(kept)) cutUp(kept.cell);
      else {
        if (!isForWaves || kept.marks.some(isCrossing)) undrawn.push({ ...kept, isChecked: false });
        postponed.push(kept.cell);
      }
    }
    return affordable.size;
  };

  /** Works out the lines in the cells that are left. One whose line turns out not to be on the curve is cut after all. */
  const drawLines = (): void => {
    const cells = undrawn;
    undrawn = [];
    for (const { cell, marks, isChecked } of cells) {
      if (isCut(cell)) continue;
      const lines = linesAsTheyAre(field, cell, marks);
      if (lines.length === 0) continue;
      markNotEmpty(cell);
      const [start, end] = lines[0] ?? [];
      const line = isChecked && work.left > 0 && start !== undefined && end !== undefined ? lineBetween(field, start, end) : [];
      if (line === null) cutLater(cell);
      linesByCell.set(keyOf(cell), start === undefined || line === null || line.length === 0 ? lines : [[start, ...line]]);
    }
  };

  // Drawing often takes less than was kept back for it, so then the cells there was no work for are tried again: always
  // after the first drawing, and after that for as long as some are cut. A cell can only be cut so small, so it ends.
  for (let cutCount = 0; round === 1 || cutCount > 0 || (isForWaves && round === 2); postponed.splice(0).forEach(addWaiting), round += 1) {
    cutCount = 0;
    while (waiting.size > 0 || undrawn.length > 0) {
      if (waiting.size > 0) cutCount += cutSize(Math.max(...waiting.keys()));
      else drawLines();
    }
  }
  return { sideAt, linesByCell, isCut, keyOf, emptySquares };
}
