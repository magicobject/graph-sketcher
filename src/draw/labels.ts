// Where the labels go (spec 3, K3): never on each other, an axis or a curve. A label that has to move away from its
// point is joined to it by a thin line, which crosses no other label, no other thin line and no curve.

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
  /** True where a label over an axis or an asymptote is better than none: a turning point that is not written misleads. */
  readonly mayCoverGuides?: boolean;
  /** True for words that go on top of a place, such as the equation of a region: no gap and no thin line. */
  readonly isCentred?: boolean;
  /** True for a label that is never left out, such as the coordinates of the dot: with no room it goes on a white plate. */
  readonly isAlwaysShown?: boolean;
}

export interface PlacedLabel {
  readonly id: string;
  readonly text: string;
  readonly rect: Rect;
  /** The thin line back to the point, when the label had to move away. */
  readonly leader: readonly [Place, Place] | null;
  /** True when it lies over the curves, on a white plate. */
  readonly hasPlate: boolean;
}

export interface Obstacles {
  /** Neither a label nor its thin line ever crosses a curve. */
  readonly curves: Crossings;
  /** Asymptotes: a thin line crosses one only when there is no other room, and a label only where its request allows. */
  readonly asymptotes: Crossings;
  /** Buttons and notes on the graph, which would hide a label. */
  readonly buttons: readonly Rect[];
  /** Dots and the letters of a sketch: only a plate may cover them. */
  readonly rects: readonly Rect[];
  /** The numbers on the axes: crossed only when there is nowhere else, and the number then has to go. */
  readonly numbers: readonly Rect[];
  /** The axes: a thin line may cross them, and a label only where its request allows. */
  readonly axes: readonly Rect[];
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
const FAR_PX = [22, 28];
/** Only on a wide screen: on a phone a longer line says less than a tap on the dot does. */
const FURTHER_PX = [38, 48];
const FURTHEST_PX = [66];
const NARROW_SCREEN_PX = 600;
/** A thin line starts at the edge of its dot, so what it crosses is looked for from here. */
const DOT_EDGE_PX = 6;
/** Clear space kept between a thin line and a label. */
const LEADER_CLEARANCE_PX = 2;
/** From the level of a point to the edge of a label beside it. The last lets one fit between a curve and an axis close by. */
const LEVEL_GAPS_PX = [5, 0, -3];
/** From the middle of a point to a white plate above or below it: next to the dot, then further, to be clear of a button. */
const PLATE_DISTANCES_PX = [14, 28, 42, 56, 70];
/** A label this near a point that has none may be moved to make room. */
const MOVABLE_WITHIN_PX = 40;
/** After the eight sides: above and below, slid along so that this share of the label is to the left. */
const SLIDES = [0.4, 0.6, 0.25, 0.75, 0.1, 0.9].flatMap((share) => [{ down: -1, share }, { down: 1, share }]);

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

function segmentsCross(first: Segment, second: Segment): boolean {
  const turn = (a: Place, b: Place, c: Place): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return turn(first.from, first.to, second.from) * turn(first.from, first.to, second.to) <= 0
    && turn(second.from, second.to, first.from) * turn(second.from, second.to, first.to) <= 0;
}

export const grown = ({ left, top, width, height }: Rect, byPx: number): Rect => ({ left: left - byPx, top: top - byPx, width: width + 2 * byPx, height: height + 2 * byPx });

/** Asks whether a box or a straight line touches any of the curves. */
export interface Crossings {
  readonly withRect: (rect: Rect) => boolean;
  readonly withSegment: (from: Place, to: Place) => boolean;
}

/** The segments of the curves, filed by where they are, so that each label looks only at those nearby. */
export function crossingsOf(lines: readonly (readonly Place[])[], widthPx: number, heightPx: number): Crossings {
  const bounds: Rect = { left: 0, top: 0, width: widthPx, height: heightPx };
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
  const isAnyNear = (rect: Rect, test: (segment: Segment) => boolean): boolean => {
    const [firstColumn, lastColumn] = cellRange(rect.left, rect.left + rect.width);
    const [firstRow, lastRow] = cellRange(rect.top, rect.top + rect.height);
    for (let column = firstColumn; column <= lastColumn; column += 1) {
      for (let row = firstRow; row <= lastRow; row += 1) {
        if (cells.get(`${column},${row}`)?.some(test)) return true;
      }
    }
    return false;
  };
  return {
    withRect(rect) {
      const wide = grown(rect, CURVE_CLEARANCE_PX);
      return isAnyNear(wide, (segment) => segmentCrosses(segment.from, segment.to, wide));
    },
    withSegment(from, to) {
      const box = { left: Math.min(from.x, to.x), top: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) };
      return isAnyNear(box, (segment) => segmentsCross(segment, { from, to }));
    },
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

/** Every box to try at one distance from an anchor, best first. */
function rectsAround(anchor: Place, side: Side, distance: number, width: number, height: number): readonly Rect[] {
  return [
    ...ORDER[side].map((tried) => rectAt(anchor, tried, distance, width, height)),
    // Just above or below the level of the point, clear of an axis it stands on.
    ...[-1, 1].flatMap((across) => LEVEL_GAPS_PX.flatMap((gap) => [-1, 1].map((down) => ({ left: anchor.x + across * distance - (across < 0 ? width : 0), top: anchor.y + down * gap - (down < 0 ? height : 0), width, height })))),
    ...SLIDES.map(({ down, share }) => ({ left: anchor.x - width * share, top: anchor.y + down * distance - (down < 0 ? height : 0), width, height })),
  ];
}

/** What a label must keep off on one try. Each try asks for less than the one before. */
interface Attempt {
  readonly solid: readonly Rect[];
  /** The thin line may cross an asymptote, though the label may not. */
  readonly leaderCrossesAsymptotes: boolean;
  /** The label itself may lie over an axis or an asymptote. */
  readonly coversGuides: boolean;
}

const contains = (rect: Rect, place: Place): boolean =>
  place.x >= rect.left && place.x <= rect.left + rect.width && place.y >= rect.top && place.y <= rect.top + rect.height;

/** Places the labels in the order given, so put the ones that matter most first. One with no room anywhere is left out. */
export function placeLabels(requests: readonly LabelRequest[], obstacles: Obstacles, size: LabelSize, widthPx: number, heightPx: number): readonly PlacedLabel[] {
  let placed: readonly PlacedLabel[] = [];
  const isFree = (rect: Rect, { solid, coversGuides }: Attempt): boolean =>
    rect.left >= EDGE_PX && rect.top >= EDGE_PX && rect.left + rect.width <= widthPx - EDGE_PX && rect.top + rect.height <= heightPx - EDGE_PX
    && !solid.some((other) => rectsOverlap(rect, other))
    && (coversGuides || !(obstacles.axes.some((other) => rectsOverlap(rect, other)) || obstacles.asymptotes.withRect(rect)))
    && !placed.some(({ rect: other, leader }) => rectsOverlap(rect, other) || (leader !== null && segmentCrosses(...leader, grown(rect, LEADER_CLEARANCE_PX))))
    && !obstacles.curves.withRect(rect);

  const isLeaderClear = (anchor: Place, end: Place, lengthPx: number, { solid, leaderCrossesAsymptotes }: Attempt): boolean => {
    const from = { x: anchor.x + ((end.x - anchor.x) * DOT_EDGE_PX) / lengthPx, y: anchor.y + ((end.y - anchor.y) * DOT_EDGE_PX) / lengthPx };
    return !solid.some((other) => !contains(other, anchor) && segmentCrosses(from, end, other))
      && !placed.some(({ rect, leader }) => contains(rect, anchor) || segmentCrosses(from, end, grown(rect, LEADER_CLEARANCE_PX))
        || (leader !== null && segmentsCross({ from, to: end }, { from: leader[0], to: leader[1] })))
      && !obstacles.curves.withSegment(from, end) && (leaderCrossesAsymptotes || !obstacles.asymptotes.withSegment(from, end));
  };

  const isWide = widthPx >= NARROW_SCREEN_PX;
  const find = (request: LabelRequest, attempt: Attempt): PlacedLabel | null => {
    const widths = request.texts.map((text) => ({ text, width: size.width(text) }));
    if (request.isCentred === true) {
      for (const { text, width } of widths) {
        for (const anchor of request.anchors) {
          const rect = { left: anchor.x - width / 2, top: anchor.y - size.height / 2, width, height: size.height };
          if (isFree(rect, attempt)) return { id: request.id, text, rect, leader: null, hasPlate: false };
        }
      }
      return null;
    }
    const passes: readonly (readonly number[])[] = [NEAR_PX, FAR_PX, ...(isWide ? [FURTHER_PX] : []), ...(isWide && request.isImportant ? [FURTHEST_PX] : [])];
    for (const distances of passes) {
      for (const { text, width } of widths) {
        for (const distance of distances) {
          for (const anchor of request.anchors) {
            for (const rect of rectsAround(anchor, request.side, distance, width, size.height)) {
              if (!isFree(rect, attempt)) continue;
              const end = nearestOf(rect, anchor);
              const lengthPx = Math.hypot(end.x - anchor.x, end.y - anchor.y);
              if (lengthPx <= LEADER_AFTER_PX) return { id: request.id, text, rect, leader: null, hasPlate: false };
              if (isLeaderClear(anchor, end, lengthPx, attempt)) return { id: request.id, text, rect, leader: [anchor, end], hasPlate: false };
            }
          }
        }
      }
    }
    return null;
  };

  const solidRects = [...obstacles.buttons, ...obstacles.rects];
  const attempts: readonly Attempt[] = [
    { solid: [...solidRects, ...obstacles.numbers], leaderCrossesAsymptotes: false, coversGuides: false },
    { solid: solidRects, leaderCrossesAsymptotes: false, coversGuides: false },
    { solid: solidRects, leaderCrossesAsymptotes: true, coversGuides: false },
    { solid: solidRects, leaderCrossesAsymptotes: true, coversGuides: true },
  ];
  const findAny = (request: LabelRequest): PlacedLabel | null => {
    for (const attempt of attempts) {
      if (attempt.coversGuides && request.mayCoverGuides !== true) continue;
      const found = find(request, attempt);
      if (found !== null) return found;
    }
    return request.isAlwaysShown === true ? onPlate(request) : null;
  };

  /** For the label placed first. Over the curves, with its shortest words: above the point, or below it at the top edge, and never under a button. */
  const onPlate = (request: LabelRequest): PlacedLabel | null => {
    const [anchor] = request.anchors;
    const text = request.texts.at(-1);
    if (anchor === undefined || text === undefined || !contains({ left: 0, top: 0, width: widthPx, height: heightPx }, anchor)) return null;
    const width = size.width(text);
    const { height } = size;
    const inside = (left: number): number => Math.max(EDGE_PX, Math.min(left, widthPx - EDGE_PX - width));
    const rects = PLATE_DISTANCES_PX.flatMap((distance) => [anchor.y - distance - height, anchor.y + distance]
      .flatMap((top) => [0.5, 0.25, 0.75, 0, 1].map((share): Rect => ({ left: inside(anchor.x - width * share), top, width, height }))))
      .filter(({ top }) => top >= EDGE_PX && top + height <= heightPx - EDGE_PX);
    const isClearOf = (solid: readonly Rect[]) => (rect: Rect): boolean => !solid.some((other) => rectsOverlap(rect, other));
    const rect = rects.find(isClearOf([...solidRects, ...obstacles.numbers])) ?? rects.find(isClearOf(solidRects)) ?? rects.find(isClearOf(obstacles.buttons)) ?? rects[0];
    if (rect === undefined) return null;
    const end = nearestOf(rect, anchor);
    return { id: request.id, text, rect, leader: Math.hypot(end.x - anchor.x, end.y - anchor.y) > LEADER_AFTER_PX ? [anchor, end] : null, hasPlate: true };
  };

  /** Where one label nearby can go somewhere else and so make room, both are placed. */
  const placeByMovingOne = (request: LabelRequest): readonly PlacedLabel[] | null => {
    const before = placed;
    const [anchor] = request.anchors;
    if (anchor === undefined) return null;
    for (const neighbour of before.filter(({ rect }) => contains(grown(rect, MOVABLE_WITHIN_PX), anchor))) {
      const itsRequest = requests.find(({ id }) => id === neighbour.id);
      if (itsRequest === undefined || itsRequest.isAlwaysShown === true) continue;
      placed = before.filter((label) => label !== neighbour);
      const found = findAny(request);
      if (found !== null) {
        placed = [...placed, found];
        const moved = findAny(itsRequest);
        if (moved !== null) return [...placed, moved];
      }
    }
    placed = before;
    return null;
  };

  for (const request of requests) {
    const found = findAny(request);
    if (found !== null) placed = [...placed, found];
    else if (request.isImportant) placed = placeByMovingOne(request) ?? placed;
  }
  return placed;
}
