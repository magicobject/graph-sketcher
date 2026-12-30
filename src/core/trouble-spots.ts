import { canSearchAllOf, isEmptyRange, isInRange } from './find-zeros-scan.ts';
import { surveyOf } from './trouble-spots-survey.ts';
import type { Expr, Interval, ParameterValues } from './types.ts';

/** 'edge': the curve has a value on one side only. 'smooth': nothing is wrong here after all. */
export type TroubleKind = 'asymptote' | 'hole' | 'jump' | 'corner' | 'edge' | 'smooth';
export interface TroubleSpot { readonly x: number; readonly kind: TroubleKind }

/** isComplete is false when some may be missing, because the curve breaks too often to follow. The ones given are not all of them. */
export interface TroubleSpots { readonly spots: readonly TroubleSpot[]; readonly isComplete: boolean }

/** Found from the expression, never from the picture (spec 2.5). Left to right, with no limit on how many. */
export function findTroubleSpots(expr: Expr, parameters: ParameterValues, range: Interval): TroubleSpots {
  const survey = surveyOf(expr, parameters, range, 1);
  // A curve that still names another cannot be looked at. An empty range has nothing in it.
  if (survey === null) return { spots: [], isComplete: isEmptyRange(range) };
  const spots = survey.spots.filter(({ x }) => isInRange(x, range)).map(({ x, kind }) => ({ x, kind }));
  return { spots, isComplete: survey.isComplete && canSearchAllOf(range) };
}

/**
 * The parts of the range where the curve has a value, left to right. A single missing point does not split a stretch.
 * findTroubleSpots tells whether every break was found. If not, these may be wrong as well.
 */
export function stretchesWithValues(expr: Expr, parameters: ParameterValues, range: Interval): readonly Interval[] {
  const survey = surveyOf(expr, parameters, range, 1);
  if (survey === null) return [];
  const joined: { from: number; to: number }[] = [];
  for (const { from, to } of survey.valued) {
    const last = joined.at(-1);
    if (last !== undefined && last.to === from) last.to = to;
    else joined.push({ from, to });
  }
  const hasValueAt = (x: number): boolean => survey.levels[0]?.read(x, 4 * Number.EPSILON * Math.abs(x)).gap === null;
  return joined.flatMap((stretch) => {
    const from = Math.max(stretch.from, survey.from);
    const to = Math.min(stretch.to, survey.to);
    if (from >= to) return [];
    return [{
      from,
      to,
      includesFrom: hasValueAt(from) && (from > range.from || range.includesFrom),
      includesTo: hasValueAt(to) && (to < range.to || range.includesTo),
    }];
  });
}
