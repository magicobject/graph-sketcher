// Fills the part of the window where a relation is true, one cell at a time (spec 2.6, Regions).
import { halvesOf, quartersOf, sidesOf, type Cell, type Cells, type SideOfCell } from './sample-cells.ts';
import { isInsideWindow, nameOf, pointAt, squareOf, valueAt, type Field, type Squares } from './sample-field.ts';
import { pointOfMark, type SideMark } from './sample-sides.ts';
import { distancePx } from './sample-trace.ts';
import type { Point } from './types.ts';

export interface Filling {
  readonly field: Field;
  readonly cells: Cells;
  /** Whether the relation is true where left - right has this value. Never true of NaN. */
  readonly isTrue: (difference: number) => boolean;
}

/** A point on the way round a cell: a corner where the relation is true, or where it starts or stops being true. */
interface OutlinePoint { readonly point: Point; readonly kind: 'corner' | 'starts' | 'ends' }

interface Place { readonly point: Point; readonly value: number }

const HALVINGS_TO_AN_EDGE = 30;
const TOUCHING_PX = 1e-3;

/** Where the relation stops being true between two points, by halving. */
function edgeOfTruth({ field, isTrue }: Filling, trueEnd: Point, falseEnd: Point): Point {
  let [inside, outside] = [trueEnd, falseEnd];
  for (let step = 0; step < HALVINGS_TO_AN_EDGE; step += 1) {
    const middle = { x: (inside.x + outside.x) / 2, y: (inside.y + outside.y) / 2 };
    if (isTrue(field.difference.valueOf(middle.x, middle.y))) inside = middle;
    else outside = middle;
  }
  return inside;
}

/** The cell of the same size on the far side of a side. */
function beyond({ place: { across, up, isUpright, size }, isBackwards }: SideOfCell): Cell {
  if (isUpright) return { across: isBackwards ? across - size : across, up, size };
  return { across, up: isBackwards ? up : up - size, size };
}

const isCutBeyond = ({ field, cells }: Filling, side: SideOfCell): boolean => {
  const cell = beyond(side);
  return isInsideWindow(field, cell.across, cell.up) && cells.isCut(cell);
};

/** The parts of a side as the cells beyond it have cut it, in the order they are met. */
function partsOfSide(filling: Filling, side: SideOfCell): readonly SideOfCell[] {
  if (!isCutBeyond(filling, side)) return [side];
  const halves = halvesOf(side.place).map((place) => partsOfSide(filling, { place, isBackwards: side.isBackwards }));
  return (side.isBackwards ? halves.reverse() : halves).flat();
}

/** What happens to the relation between two places with no break between them. */
function changeBetween(filling: Filling, from: Place, to: Place, crossing: Point | null): readonly OutlinePoint[] {
  const [wasTrue, isNowTrue] = [filling.isTrue(from.value), filling.isTrue(to.value)];
  if (wasTrue === isNowTrue) return [];
  // The curve is not always the edge: |x| > x stops being true at 0 with no change of sign.
  const point = crossing ?? (wasTrue ? edgeOfTruth(filling, from.point, to.point) : edgeOfTruth(filling, to.point, from.point));
  return [{ point, kind: isNowTrue ? 'starts' : 'ends' }];
}

/** The outline along one side, the corner it starts from included. */
function outlineAlong(filling: Filling, { place, isBackwards }: SideOfCell): readonly OutlinePoint[] {
  const { field, cells, isTrue } = filling;
  const { across, up, isUpright, size } = place;
  const placeAt = (atAcross: number, atUp: number): Place => ({ point: pointAt(field, atAcross, atUp), value: valueAt(field, field.difference, atAcross, atUp) });
  const start = placeAt(across, up);
  const end = isUpright ? placeAt(across, up + size) : placeAt(across + size, up);
  const [first, last] = isBackwards ? [end, start] : [start, end];
  const outline: OutlinePoint[] = isTrue(first.value) ? [{ point: first.point, kind: 'corner' }] : [];
  let passed = first;
  let crossing: Point | null = null;
  const { marks } = cells.sideAt(place);
  const inOrder: readonly SideMark[] = isBackwards ? [...marks].reverse() : marks;
  for (const mark of inOrder) {
    if (mark.kind === 'crossing') {
      crossing = pointOfMark(mark);
      continue;
    }
    const [near, far] = isBackwards ? [mark.after, mark.before] : [mark.before, mark.after];
    outline.push(...changeBetween(filling, passed, { point: mark.point, value: near }, crossing));
    if (isTrue(near) !== isTrue(far)) outline.push({ point: mark.point, kind: isTrue(far) ? 'starts' : 'ends' });
    passed = { point: mark.point, value: far };
    crossing = null;
  }
  outline.push(...changeBetween(filling, passed, last, crossing));
  return outline;
}

/** The way round a cell without the places where the relation stops being true only at one point, such as a corner on the curve. */
function withoutTouches({ field: { screen } }: Filling, outline: readonly OutlinePoint[]): readonly OutlinePoint[] {
  const isTouch = (one: OutlinePoint | undefined, next: OutlinePoint | undefined): boolean =>
    one?.kind === 'ends' && next?.kind === 'starts' && distancePx(one.point, next.point, screen) < TOUCHING_PX;
  return outline.filter((here, index) => !isTouch(here, outline[(index + 1) % outline.length]) && !isTouch(outline.at(index - 1), here));
}

/** The bends of the curve in a cell on the way from one end of it to the other, both left out. */
function bendsBetween({ cells }: Filling, cell: Cell, from: Point | undefined, to: Point | undefined): readonly Point[] {
  for (const line of cells.linesByCell.get(cells.keyOf(cell)) ?? []) {
    if (line[0] === from && line.at(-1) === to) return line.slice(1, -1);
    if (line[0] === to && line.at(-1) === from) return line.slice(1, -1).reverse();
  }
  return [];
}

/** Whether a cell is the same all over, or null if that takes a closer look. */
function isTrueAllOver({ field, cells, isTrue }: Filling, cell: Cell, isBesideCut: boolean): boolean | null {
  if (isBesideCut || cells.linesByCell.has(cells.keyOf(cell))) return null;
  const { across, up, size } = cell;
  const isTrueAt = (atAcross: number, atUp: number): boolean => isTrue(valueAt(field, field.difference, atAcross, atUp));
  const first = isTrueAt(across, up);
  const isSame = isTrueAt(across + size, up) === first && isTrueAt(across, up + size) === first && isTrueAt(across + size, up + size) === first;
  return isSame ? first : null;
}

/** The true parts of a cell, or 'all' of it. */
function truePartsOf(filling: Filling, cell: Cell): readonly (readonly Point[])[] | 'all' {
  const { field, isTrue } = filling;
  const sides = sidesOf(cell);
  const isWhole = isTrueAllOver(filling, cell, sides.some((side) => isCutBeyond(filling, side)));
  if (isWhole !== null) return isWhole ? 'all' : [];
  const outline = withoutTouches(filling, sides.flatMap((side) => partsOfSide(filling, side)).flatMap((side) => outlineAlong(filling, side)));
  const firstStart = outline.findIndex(({ kind }) => kind === 'starts');
  // One corner alone is where the relation is true only at that point.
  if (firstStart === -1) return outline.length > 1 ? 'all' : [];
  const parts: Point[][] = [];
  for (const { point, kind } of [...outline.slice(firstStart), ...outline.slice(0, firstStart)]) {
    if (kind === 'starts') parts.push([]);
    parts.at(-1)?.push(point);
  }
  const [only, ...others] = parts;
  if (only !== undefined && others.length === 0) return [[...only, ...bendsBetween(filling, cell, only.at(-1), only[0])]];
  const middle = pointAt(field, cell.across + cell.size / 2, cell.up + cell.size / 2);
  // Two corners joined through the middle, or one part at each.
  return isTrue(field.difference.valueOf(middle.x, middle.y)) ? [parts.flat()] : parts;
}

/** The corners of a rectangle on the net, given in parts. */
const rectangleOf = (field: Field, left: number, right: number, bottom: number, top: number): readonly Point[] =>
  [pointAt(field, left, bottom), pointAt(field, right, bottom), pointAt(field, right, top), pointAt(field, left, top)];

/** Cells of one size, side by side in a row, as one rectangle each. */
function joinedInRows(field: Field, cells: readonly Cell[]): readonly (readonly Point[])[] {
  const inOrder = cells.map((cell) => ({ ...cell, name: nameOf(field, cell.across, cell.up) })).sort((one, other) => one.name - other.name);
  const rectangles: (readonly Point[])[] = [];
  let first = inOrder[0];
  for (const [index, cell] of inOrder.entries()) {
    const next = inOrder[index + 1];
    if (next?.name === cell.name + cell.size || first === undefined) continue;
    const [left, right, bottom, top] = [first.across, cell.across + cell.size, cell.up, cell.up + cell.size];
    rectangles.push(rectangleOf(field, left, right, bottom, top));
    first = next;
  }
  return rectangles;
}

/** The squares passed over where the relation is true, side by side in a row as one rectangle each. */
function emptySquaresWhere({ field, cells, isTrue }: Filling, { across, up, cellsPerSide, empty }: Squares): readonly (readonly Point[])[] {
  const { columns, rows, cellParts } = field;
  const squareParts = cellsPerSide * cellParts;
  const isFilled = (square: number): boolean => cells.emptySquares.has(square) && isTrue(empty.get(square)?.[0] ?? NaN);
  const rectangles: (readonly Point[])[] = [];
  for (let row = 0; row < up; row += 1) {
    let first = 0;
    for (let column = 0; column <= across; column += 1) {
      if (column < across && isFilled(row * across + column)) continue;
      if (column > first) {
        // The window may end part of the way across the last square in a row or a column.
        const [left, right] = [first * squareParts, Math.min(columns * cellParts, column * squareParts)];
        const [bottom, top] = [row * squareParts, Math.min(rows * cellParts, (row + 1) * squareParts)];
        rectangles.push(rectangleOf(field, left, right, bottom, top));
      }
      first = column + 1;
    }
  }
  return rectangles;
}

/** Polygons that cover the part of the window where the relation is true. */
export function fillWhere(filling: Filling): readonly (readonly Point[])[] {
  const { field, cells } = filling;
  const { columns, rows, cellParts, squares } = field;
  const polygons: (readonly Point[])[] = [];
  const wholeCells = new Map<number, Cell[]>();
  const fill = (cell: Cell): void => {
    if (cells.isCut(cell)) {
      quartersOf(cell).forEach(fill);
      return;
    }
    const parts = truePartsOf(filling, cell);
    if (parts !== 'all') polygons.push(...parts);
    else if (wholeCells.get(cell.size)?.push(cell) === undefined) wholeCells.set(cell.size, [cell]);
  };
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const isInEmptySquare = squares !== null && cells.emptySquares.has(squareOf(squares, column, row));
      if (!isInEmptySquare) fill({ across: column * cellParts, up: row * cellParts, size: cellParts });
    }
  }
  if (squares !== null) polygons.push(...emptySquaresWhere(filling, squares));
  return [...polygons, ...[...wholeCells.values()].flatMap((some) => joinedInRows(field, some))];
}
