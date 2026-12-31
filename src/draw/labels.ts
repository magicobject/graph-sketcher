// Where the labels go (spec 3, K3): never on each other, never on a curve. A label that has to move away from its
// point is joined to it by a thin line.

export interface Rect { readonly left: number; readonly top: number; readonly width: number; readonly height: number }
export interface Place { readonly x: number; readonly y: number }

export type Side = 'above' | 'below' | 'left' | 'right' | 'above-right' | 'above-left' | 'below-right' | 'below-left';

export interface LabelRequest {
  readonly id: string;
  /** Where the label may hang from, best first. More than one for something long, such as an asymptote. */
  readonly anchors: readonly Place[];
  /** What it may say, best first: shorter words are tried when the longer do not fit. */
  readonly texts: readonly string[];
  readonly side: Side;
  /** A label that must be shown goes further to find room. */
  readonly isImportant: boolean;
}

export interface PlacedLabel {
  readonly id: string;
  readonly text: string;
  readonly rect: Rect;
  /** The thin line back to the point, when the label had to move away. */
  readonly leader: readonly [Place, Place] | null;
}

export interface Obstacles {
  /** Curves: a label never covers them. */
  readonly lines: readonly (readonly Place[])[];
  /** Buttons, axis numbers and the like. */
  readonly rects: readonly Rect[];
  /** Axes: covered only when there is nowhere else. */
  readonly soft: readonly Rect[];
}

export interface LabelSize {
  readonly width: (text: string) => number;
  readonly height: number;
}

const CELL_PX = 64;
const EDGE_PX = 3;
/** Clear space kept round a curve, which is 3 pixels thick. */
const CURVE_CLEARANCE_PX = 2.5;
const NEAR_PX = [7, 14];
const LEADER_AFTER_PX = 18;
const FAR_PX = [30, 48];
// No further than this: a longer line crosses other curves and says less than a tap on the dot does.
const FURTHEST_PX = [66];

const DIRECTIONS: Readonly<Record<Side, readonly [number, number]>> = {
  above: [0, -1], below: [0, 1], left: [-1, 0], right: [1, 0],
  'above-right': [1, -1], 'above-left': [-1, -1], 'below-right': [1, 1], 'below-left': [-1, 1],
};

const ORDER: Readonly<Record<Side, readonly Side[]>> = {
  above: ['above', 'above-right', 'above-left', 'right', 'left', 'below-right', 'below-left', 'below'],
  below: ['below', 'below-right', 'below-left', 'right', 'left', 'above-right', 'above-left', 'above'],
  left: ['left', 'above-left', 'below-left', 'above', 'below', 'above-right', 'below-right', 'right'],
  right: ['right', 'above-right', 'below-right', 'above', 'below', 'above-left', 'below-left', 'left'],
  'above-right': ['above-right', 'below-right', 'above-left', 'right', 'above', 'left', 'below-left', 'below'],
  'above-left': ['above-left', 'below-left', 'above-right', 'left', 'above', 'right', 'below-right', 'below'],
  'below-right': ['below-right', 'above-right', 'below-left', 'right', 'below', 'left', 'above-left', 'above'],
  'below-left': ['below-left', 'above-left', 'below-right', 'left', 'below', 'right', 'above-right', 'above'],
};

export function rectsOverlap(first: Rect, second: Rect): boolean {
  return first.left < second.left + second.width && second.left < first.left + first.width
    && first.top < second.top + second.height && second.top < first.top + first.height;
}

/** Whether a straight segment passes through a rectangle (Liang-Barsky). */
export function segmentCrosses(from: Place, to: Place, rect: Rect): boolean {
  let enters = 0;
  let leaves = 1;
  const clip = (direction: number, distance: number): boolean => {
    if (direction === 0) return distance >= 0;
    const share = distance / direction;
    if (direction < 0) enters = Math.max(enters, share);
    else leaves = Math.min(leaves, share);
    return enters <= leaves;
  };
  const acrossX = to.x - from.x;
  const acrossY = to.y - from.y;
  return clip(-acrossX, from.x - rect.left) && clip(acrossX, rect.left + rect.width - from.x)
    && clip(-acrossY, from.y - rect.top) && clip(acrossY, rect.top + rect.height - from.y);
}

interface Segment { readonly from: Place; readonly to: Place }

/** The segments of the curves, filed by where they are, so that each label looks only at those nearby. */
function segmentIndex(lines: readonly (readonly Place[])[], bounds: Rect): (rect: Rect) => boolean {
  const cells = new Map<string, Segment[]>();
  const cellRange = (low: number, high: number): readonly [number, number] => [Math.floor(low / CELL_PX), Math.floor(high / CELL_PX)];
  for (const points of lines) {
    for (let index = 1; index < points.length; index += 1) {
      const from = points[index - 1];
      const to = points[index];
      if (from === undefined || to === undefined) continue;
      const box = { left: Math.min(from.x, to.x), top: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) };
      if (!rectsOverlap({ ...box, width: box.width + 1, height: box.height + 1 }, bounds)) continue;
      const [firstColumn, lastColumn] = cellRange(Math.max(box.left, bounds.left), Math.min(box.left + box.width, bounds.width));
      const [firstRow, lastRow] = cellRange(Math.max(box.top, bounds.top), Math.min(box.top + box.height, bounds.height));
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        for (let row = firstRow; row <= lastRow; row += 1) {
          const key = `${column},${row}`;
          const cell = cells.get(key);
          if (cell === undefined) cells.set(key, [{ from, to }]);
          else cell.push({ from, to });
        }
      }
    }
  }
  return (rect) => {
    const wide = { left: rect.left - CURVE_CLEARANCE_PX, top: rect.top - CURVE_CLEARANCE_PX, width: rect.width + 2 * CURVE_CLEARANCE_PX, height: rect.height + 2 * CURVE_CLEARANCE_PX };
    const [firstColumn, lastColumn] = cellRange(wide.left, wide.left + wide.width);
    const [firstRow, lastRow] = cellRange(wide.top, wide.top + wide.height);
    for (let column = firstColumn; column <= lastColumn; column += 1) {
      for (let row = firstRow; row <= lastRow; row += 1) {
        if (cells.get(`${column},${row}`)?.some(({ from, to }) => segmentCrosses(from, to, wide))) return true;
      }
    }
    return false;
  };
}

function rectAt(anchor: Place, side: Side, distance: number, width: number, height: number): Rect {
  const [across, down] = DIRECTIONS[side];
  // Diagonals are a little closer, so that the gap looks the same.
  const reach = across !== 0 && down !== 0 ? distance * 0.75 : distance;
  const left = anchor.x + across * reach - (across < 0 ? width : across === 0 ? width / 2 : 0);
  const top = anchor.y + down * reach - (down < 0 ? height : down === 0 ? height / 2 : 0);
  return { left, top, width, height };
}

/** The nearest point of the label's box to the anchor, where the leader line ends. */
function nearestOf(rect: Rect, anchor: Place): Place {
  return { x: Math.max(rect.left, Math.min(anchor.x, rect.left + rect.width)), y: Math.max(rect.top, Math.min(anchor.y, rect.top + rect.height)) };
}

/** Places the labels in the order given, so put the ones that matter most first. One with no room anywhere is left out. */
export function placeLabels(requests: readonly LabelRequest[], obstacles: Obstacles, size: LabelSize, widthPx: number, heightPx: number): readonly PlacedLabel[] {
  const bounds: Rect = { left: 0, top: 0, width: widthPx, height: heightPx };
  const crossesCurve = segmentIndex(obstacles.lines, bounds);
  const placed: PlacedLabel[] = [];
  const isFree = (rect: Rect, avoidsSoft: boolean): boolean =>
    rect.left >= EDGE_PX && rect.top >= EDGE_PX && rect.left + rect.width <= widthPx - EDGE_PX && rect.top + rect.height <= heightPx - EDGE_PX
    && !obstacles.rects.some((other) => rectsOverlap(rect, other))
    && !placed.some((other) => rectsOverlap(rect, other.rect))
    && !(avoidsSoft && obstacles.soft.some((other) => rectsOverlap(rect, other)))
    && !crossesCurve(rect);

  const find = (request: LabelRequest): PlacedLabel | null => {
    const passes: readonly (readonly number[])[] = [NEAR_PX, FAR_PX, ...(request.isImportant ? [FURTHEST_PX] : [])];
    for (const distances of passes) {
      for (const text of request.texts) {
        const width = size.width(text);
        for (const avoidsSoft of [true, false]) {
          for (const distance of distances) {
            for (const anchor of request.anchors) {
              for (const side of ORDER[request.side]) {
                const rect = rectAt(anchor, side, distance, width, size.height);
                if (!isFree(rect, avoidsSoft)) continue;
                const end = nearestOf(rect, anchor);
                const isAway = Math.hypot(end.x - anchor.x, end.y - anchor.y) > LEADER_AFTER_PX;
                return { id: request.id, text, rect, leader: isAway ? [anchor, end] : null };
              }
            }
          }
        }
      }
    }
    return null;
  };

  for (const request of requests) {
    const found = find(request);
    if (found !== null) placed.push(found);
  }
  return placed;
}
