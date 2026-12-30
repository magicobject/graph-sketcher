// One-to-one stretches and inverses (spec 2.9). A formula is only given after it has been checked across the stretch.
import { simplify } from './differentiate.ts';
import { compile, normaliseAngles } from './evaluate.ts';
import { candidatesFor } from './inverse-formula.ts';
import { analyseStretches, samplesBetween, type Analysis, type End, type Stretch } from './inverse-stretches.ts';
import type { AngleUnit, Expr, Interval, InverseFormula, ParameterValues, RealFunction } from './types.ts';

/** Nested two-answer steps multiply. Past this many the app says it has no formula. */
const MOST_CANDIDATES = 2_000;
const CHECKS_ON_STRETCH = 40;
/** A stretch on which fewer places than this can be checked is not vouched for. */
const LEAST_CHECKS = 3;
const TOLERANCE = 1e-9;
/** A place where rounding in y alone moves x by more than this share proves nothing either way. */
const MOST_BLUR = 1e-5;

/** Whether two ends, one the bottom of some values and one the top of others, leave a y-value in common. */
function isShared(bottom: End, top: End): boolean {
  // Nothing but an infinity, which is never a value.
  if (bottom.value === Infinity || top.value === -Infinity) return false;
  const overlap = top.value - bottom.value;
  if (overlap === Infinity) return true;
  const slack = 4 * (bottom.error + top.error) + 1e-12 * Math.max(1, Math.abs(bottom.value));
  if (overlap > slack) return true;
  if (overlap < -slack) return false;
  // Touching. The point where two stretches meet is taken once, not twice.
  return bottom.attainedAt !== null && top.attainedAt !== null && bottom.attainedAt !== top.attainedAt;
}

const sharesValue = (first: Stretch, second: Stretch): boolean => {
  const bottom = first.low.value >= second.low.value ? first.low : second.low;
  const top = first.high.value <= second.high.value ? first.high : second.high;
  return isShared(bottom, top);
};

/** The widest stretches of the range on which the function is one-to-one, left to right. None for a flat line. */
export function oneToOnePieces(expr: Expr, parameters: ParameterValues, range: Interval): readonly Interval[] {
  const analysis = analyseStretches(expr, parameters, range);
  if (analysis === null) return [];
  const groups: Stretch[][] = [];
  let group: Stretch[] | null = null;
  for (const stretch of analysis.stretches) {
    if (stretch.direction === 'level') {
      group = null;
      continue;
    }
    if (group !== null && !group.some((earlier) => sharesValue(earlier, stretch))) group.push(stretch);
    else groups.push((group = [stretch]));
  }
  const hasValueAt = (x: number): boolean => !Number.isNaN(analysis.curve.valueAt(x));
  return groups.map((members) => {
    const from = members[0]?.from ?? NaN;
    const to = members.at(-1)?.to ?? NaN;
    return {
      from,
      to,
      includesFrom: hasValueAt(from) && (from > range.from || range.includesFrom),
      includesTo: hasValueAt(to) && (to < range.to || range.includesTo),
    };
  });
}

const UNKNOWN_VALUES: Interval = { from: NaN, to: NaN, includesFrom: false, includesTo: false };

/**
 * The y-values the function takes on a one-to-one stretch: the domain of the inverse. Where the values have a gap, as
 * for 1/x across 0, this is from the lowest to the highest. Both ends are NaN when they cannot be told.
 */
export function valuesOnStretch(expr: Expr, parameters: ParameterValues, stretch: Interval): Interval {
  const stretches = analyseStretches(expr, parameters, stretch)?.stretches ?? [];
  if (stretches.length === 0) return UNKNOWN_VALUES;
  const lowest = Math.min(...stretches.map((part) => part.low.value));
  const highest = Math.max(...stretches.map((part) => part.high.value));
  const isTaken = (value: number): boolean => stretches.some((part) => [part.low, part.high].some(({ value: endValue, attainedAt }) => {
    if (endValue !== value || attainedAt === null) return false;
    return (stretch.includesFrom || attainedAt !== stretch.from) && (stretch.includesTo || attainedAt !== stretch.to);
  }));
  return { from: lowest, to: highest, includesFrom: isTaken(lowest), includesTo: isTaken(highest) };
}

/** Whether inverse takes each y of the stretch back to its x. */
function undoesOn(analysis: Analysis, f: RealFunction, inverse: RealFunction, { from, to }: Stretch): boolean {
  let checks = 0;
  for (const x of samplesBetween(from, to, CHECKS_ON_STRETCH)) {
    const { value: y, error, gap } = analysis.curve.read(x, 0);
    if (gap !== null) continue;
    // What a difference in x is measured against: on a tiny stretch, the stretch itself.
    const size = Math.max(Math.abs(x), Math.min(1, to - from));
    const step = Math.min(1e-4 * size, (to - from) / 10);
    const roundingOfY = Math.max(error, 4 * Number.EPSILON * Math.abs(y));
    // Where the curve is level to within rounding, y says nothing about x.
    if (Math.abs(f(x + (x + step < to ? step : -step)) - y) <= 4 * roundingOfY) continue;
    const answers = [y, y - roundingOfY, y + roundingOfY].map(inverse).filter((answer) => !Number.isNaN(answer));
    const back = answers[0];
    if (back === undefined) return false;
    const blur = Math.max(...answers.map((answer) => Math.abs(answer - back)));
    if (blur > MOST_BLUR * size) continue;
    if (Math.abs(back - x) > TOLERANCE * size + 4 * blur) return false;
    checks += 1;
  }
  return checks >= LEAST_CHECKS;
}

/**
 * The inverse on one stretch as a formula in x, or null when this app cannot find one.
 * Takes the expression before normaliseAngles, so that a machine in degrees says "sin", not "multiply by \u03c0/180".
 */
export function findInverseFormula(asTyped: Expr, unit: AngleUnit, parameters: ParameterValues, stretch: Interval): InverseFormula | null {
  const curve = normaliseAngles(asTyped, unit);
  const analysis = analyseStretches(curve, parameters, stretch);
  if (analysis === null) return null;
  const parts = analysis.stretches;
  if (parts.length === 0 || parts.some((part) => part.direction === 'level')) return null;
  const f = compile(curve, 'x', parameters);
  let tried = 0;
  for (const { formula, machine } of candidatesFor(asTyped, unit, parameters)) {
    if ((tried += 1) > MOST_CANDIDATES) return null;
    const written = simplify(formula);
    const inverse = compile(normaliseAngles(written, unit), 'x', parameters);
    if (parts.every((part) => undoesOn(analysis, f, inverse, part))) return { formula: written, machine };
  }
  return null;
}
