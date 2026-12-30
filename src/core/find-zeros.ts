import { canSearchAllOf, isEmptyRange, isInRange, movementAround, scanForZeros, searchableRange, zeroAtCut, type Level } from './find-zeros-scan.ts';
import type { Interval, RealFunction } from './types.ts';

export interface Zero { readonly x: number; readonly changesSign: boolean }
/** isComplete is false when some may be missing, because the function wiggles too fast to follow. */
export interface Zeros { readonly zeros: readonly Zero[]; readonly isComplete: boolean }

/** The cost of one value is not known here, so it is taken to be that of a short expression. */
const COST_OF_VALUE = 20;
const STEP_BESIDE_CUT = 1e-6;
const WORK_LIMIT = 6_000_000;

/** Steps to each side, in units of rounding, at which a function is tried to see how much it wavers. */
const WAVER_STEPS = [-3, -2, -1, 0, 1, 2, 3];
const WAVER_SPACING = 16 * Number.EPSILON;

/** How uneven the values are at points almost on top of each other. A smooth curve is straight there, so it is all rounding. */
function waverAt(f: RealFunction, x: number): number {
  const spacing = WAVER_SPACING * Math.max(Math.abs(x), 1e-3);
  let differences = WAVER_STEPS.map((step) => f(x + step * spacing));
  for (let order = 0; order < 3; order += 1) differences = differences.slice(1).map((value, index) => value - (differences[index] ?? NaN));
  const sizes = differences.map(Math.abs).filter((size) => !Number.isNaN(size));
  return sizes.length === 0 ? 0 : Math.max(...sizes);
}

/** A function whose expression is not known. Its rounding error is judged from how much it wavers. */
function levelOf(f: RealFunction): Level {
  return {
    valueAt: f,
    errorAt: (x, xError) => waverAt(f, x) + movementAround(f, x, xError),
    cost: COST_OF_VALUE,
    knownZeros: [],
  };
}

/** A pole worked out by computer has a huge value and not a gap: tan x at pi/2. A zero is lower than the curve beside it. */
function isLowPoint(f: RealFunction, x: number): boolean {
  const step = STEP_BESIDE_CUT * Math.max(1, Math.abs(x));
  return [f(x - step), f(x + step)].some((beside) => Math.abs(f(x)) < Math.abs(beside));
}

/** Every zero of f in the range, left to right, with no limit on how many. cuts are places f must not be searched across. */
export function findZeros(f: RealFunction, derivative: RealFunction, range: Interval, cuts: readonly number[]): Zeros {
  const searched = searchableRange(range);
  if (searched === null) return { zeros: [], isComplete: isEmptyRange(range) };
  const level = levelOf(f);
  const sortedCuts = [...new Set(cuts)].filter((cut) => Number.isFinite(cut)).sort((first, second) => first - second);
  const { stretches, isComplete } = scanForZeros([level, levelOf(derivative)], searched.from, searched.to, sortedCuts, WORK_LIMIT);
  const zeros = stretches.flatMap((stretch, index) => {
    const before = stretches[index - 1];
    const atCut = before === undefined || !isLowPoint(f, stretch.from) ? null : zeroAtCut(level, stretch.from, before.levels[0] ?? null, stretch.levels[0] ?? null);
    const between = (stretch.levels[0]?.zeros ?? []).filter(({ x, xError }) => isInRange(x, range, xError));
    return [...(atCut !== null && isInRange(atCut.x, range) ? [atCut] : []), ...between];
  });
  return { zeros: zeros.map(({ x, changesSign }) => ({ x, changesSign })), isComplete: isComplete && canSearchAllOf(range) };
}
