// Finds where an equation repeats so quickly on the screen that whole loops of its curve could fall between the corners
// of the usual first cells, and which parts of the window can be passed over without a closer look (spec 2.6).
import { containsVariable } from './differentiate.ts';
import { compile, compileInXAndY } from './evaluate.ts';
import type { Screen } from './sample-trace.ts';
import { innerParts } from './trouble-spots-reading.ts';
import type { Expr, FunctionName, Point } from './types.ts';

/** How much of a turn, in radians, the waves of an expression go through between two points close together. */
type Turning = (from: Point, to: Point) => number;

const WAVES: ReadonlySet<FunctionName> = new Set<FunctionName>(['sin', 'cos', 'tan', 'sec', 'cosec', 'cot']);
/** These repeat twice in each full turn. */
const REPEATS_EACH_HALF_TURN: ReadonlySet<FunctionName> = new Set<FunctionName>(['tan', 'cot']);
/** The waves are measured in one place in each square of this size. */
const MEASURING_SQUARE_PX = 32;
/** Waves shorter than this cannot be shown on a screen, whatever the size of the cells. */
const SHORTEST_DRAWN_PX = 4;
/**
 * The steps from one place in a square to the next, as shares of its width and height: the golden ratio and the square
 * root of 2, less 1. However many waves there are across a square, no few steps come to nearly a whole number of them.
 */
const STEP_ACROSS_SHARE = 0.6180339887498949;
const STEP_UP_SHARE = 0.4142135623730951;
/** How far past the values found in a part of the window others there may go, as a share of the range of those found. */
const SPARE_SHARE = 1;

/** The share of the way across and up a square of the place with this number. Any run of them is spread evenly. */
export const spreadShares = (index: number): Point => ({ x: (0.5 + index * STEP_ACROSS_SHARE) % 1, y: (0.5 + index * STEP_UP_SHARE) % 1 });

/** How often a power repeats for each time what is inside it does: sin^2 x repeats twice as often as sin x. */
function repeatsOfPower(exponent: Expr): number {
  const power = containsVariable(exponent) ? 1 : Math.abs(compile(exponent, 'x', {})(0));
  return Number.isInteger(power) ? Math.max(1, power) : 1;
}

/** null if there are no waves in the expression. */
function turningOf(expr: Expr): Turning | null {
  const inside = innerParts(expr).flatMap((part) => turningOf(part) ?? []);
  if (expr.kind === 'call' && WAVES.has(expr.name) && containsVariable(expr.argument)) {
    const angle = compileInXAndY(expr.argument, {});
    const repeats = REPEATS_EACH_HALF_TURN.has(expr.name) ? 2 : 1;
    return (from, to) => Math.max(repeats * Math.abs(angle(to.x, to.y) - angle(from.x, from.y)) || 0, ...inside.map((turning) => turning(from, to)));
  }
  if (inside.length === 0) return null;
  // Waves multiplied together make shorter ones: sin x cos x is half of sin 2x. Added together they do not.
  const isProduct = expr.kind === 'binary' && (expr.operator === 'multiply' || expr.operator === 'divide');
  const isModulus = expr.kind === 'call' && expr.name === 'abs';
  const repeats = isModulus ? 2 : expr.kind === 'binary' && expr.operator === 'power' ? repeatsOfPower(expr.right) : 1;
  return (from, to) => {
    const turns = inside.map((turning) => turning(from, to));
    return repeats * (isProduct ? turns.reduce((sum, turn) => sum + turn, 0) : Math.max(...turns));
  };
}

/** The length in pixels, across or up, of the shortest waves in the window that a screen can show. null if there are none. */
export function shortestWavePx(expr: Expr, { view, widthPx, heightPx, unitsPerPxAcross, unitsPerPxUp }: Screen): number | null {
  const turning = turningOf(expr);
  if (turning === null) return null;
  let shortestPx = Infinity;
  let index = 0;
  for (let upPx = 0; upPx < heightPx; upPx += MEASURING_SQUARE_PX) {
    for (let acrossPx = 0; acrossPx < widthPx; acrossPx += MEASURING_SQUARE_PX, index += 1) {
      const share = spreadShares(index);
      const x = view.left + Math.min(widthPx, acrossPx + share.x * MEASURING_SQUARE_PX) * unitsPerPxAcross;
      const y = view.bottom + Math.min(heightPx, upPx + share.y * MEASURING_SQUARE_PX) * unitsPerPxUp;
      const turnPerPx = Math.max(turning({ x, y }, { x: x + unitsPerPxAcross, y }), turning({ x, y }, { x, y: y + unitsPerPxUp }));
      const lengthPx = (2 * Math.PI) / turnPerPx;
      if (lengthPx >= SHORTEST_DRAWN_PX && lengthPx < shortestPx) shortestPx = lengthPx;
    }
  }
  return shortestPx === Infinity ? null : shortestPx;
}

/** The value nearest to 0 of those found in a part of the window, or null if others there may be 0 or have no value. */
export function valueIfNeverZero(values: readonly number[]): number | null {
  const [lowest, highest] = [Math.min(...values), Math.max(...values)];
  const spare = SPARE_SHARE * (highest - lowest);
  if (lowest - spare > 0) return lowest;
  return highest + spare < 0 ? highest : null;
}
