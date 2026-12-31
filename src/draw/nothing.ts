// Why a line that reads perfectly well draws nothing (spec 3, E9): it has no real values, or none for this slider.
import { compile } from '../core/evaluate.ts';
import { toPlainText } from '../core/format.ts';
import { sampleImplicit, sampleRegion } from '../core/sample.ts';
import type { Interval, ParameterValues, RealFunction, Statement, Viewport } from '../core/types.ts';
import { segmentCrosses } from './labels.ts';
import type { PreparedLine } from './prepare.ts';
import type { Scene } from './scene.ts';
import { equationOf, parameterWords } from './words.ts';

type Ready = Extract<PreparedLine, { status: 'ready' }>;

const PLACES = 2000;
/** From close in to as far out as the app goes. */
const REACHES = [1, 10, 1000, 1e6] as const;
const LOOK_PX = 200;
/** What a slider is tried at, to see whether it is to blame. */
const OTHER_VALUES = [1, 2, -1, 0.5, 3] as const;

function hasValueIn(range: Interval, functions: readonly RealFunction[]): boolean {
  const reaches = Number.isFinite(range.from) && Number.isFinite(range.to) ? [null] : REACHES;
  return reaches.some((reach) => {
    const from = reach === null ? range.from : Math.max(range.from, Math.min(-reach, range.to - 2 * reach));
    const to = reach === null ? range.to : Math.min(range.to, Math.max(reach, range.from + 2 * reach));
    return Array.from({ length: PLACES + 1 }, (_, index) => from + ((to - from) * index) / PLACES).some((input) => functions.every((value) => Number.isFinite(value(input))));
  });
}

const EVERYWHERE: Interval = { from: -Infinity, to: Infinity, includesFrom: false, includesTo: false };

function hasPoints({ drawable, statement }: Ready, parameters: ParameterValues): boolean {
  const isInSomeBox = (hasSome: (view: Viewport) => boolean): boolean =>
    [10, 100, 1000].some((reach) => hasSome({ left: -reach, right: reach, bottom: -reach, top: reach, widthPx: LOOK_PX, heightPx: LOOK_PX }));
  switch (drawable.kind) {
    case 'cartesian': return hasValueIn((statement.kind === 'cartesian' ? statement.domain : null) ?? EVERYWHERE, [compile(drawable.expr, 'x', parameters)]);
    case 'sideways': return hasValueIn(drawable.domain ?? EVERYWHERE, [compile(drawable.expr, 'y', parameters)]);
    case 'polar': return hasValueIn(drawable.range, [compile(drawable.expr, 'theta', parameters)]);
    case 'parametric': return hasValueIn(drawable.range, [compile(drawable.x, 't', parameters), compile(drawable.y, 't', parameters)]);
    case 'point': return Number.isFinite(drawable.x) && Number.isFinite(drawable.y);
    case 'polar-line': return Number.isFinite(drawable.angle);
    case 'implicit': return isInSomeBox((view) => sampleImplicit(drawable.left, drawable.right, parameters, view).length > 0);
    case 'region': return isInSomeBox((view) => sampleRegion(drawable.left, drawable.relation, drawable.right, parameters, view).inside.length > 0);
    default: {
      const unreachable: never = drawable;
      return unreachable;
    }
  }
}

const nameOf = (statement: Statement): string =>
  (statement.kind === 'cartesian' || statement.kind === 'sideways' || statement.kind === 'polar' ? toPlainText(statement.body) : equationOf(statement).plain);

/** One sentence saying why nothing is drawn, or null when there is a curve to draw somewhere. */
export function whyNothingDrawn(prepared: Ready, parameters: ParameterValues): string | null {
  if (hasPoints(prepared, parameters)) return null;
  const name = nameOf(prepared.statement);
  const isEquation = prepared.drawable.kind === 'implicit' || prepared.drawable.kind === 'region';
  const says = (when: string): string => (isEquation ? `No points fit ${name}${when}.` : `${name} has no ${when === '' ? 'real values' : 'value'}${when}.`);
  // A point and a half-line have their numbers worked out already, so any letter in them may be to blame.
  const isFixed = prepared.drawable.kind === 'point' || prepared.drawable.kind === 'polar-line';
  const toBlame = prepared.parameters.filter((letter) => isFixed || OTHER_VALUES.some((value) => hasPoints(prepared, { ...parameters, [letter]: value })));
  return says(toBlame.length === 0 ? '' : ` when ${parameterWords([{ ...prepared, parameters: toBlame }], parameters).join(' and ')}`);
}

/** Whether any of a line is inside the picture. */
export function isInView({ outlines, regions, dots, widthPx, heightPx }: Pick<Scene, 'outlines' | 'regions' | 'dots' | 'widthPx' | 'heightPx'>, line: number): boolean {
  const picture = { left: 0, top: 0, width: widthPx, height: heightPx };
  return regions.some((region) => region.line === line)
    || dots.some((dot) => dot.line === line)
    || outlines.some((outline) => outline.line === line && outline.points.some((point, index) => {
      const next = outline.points[index + 1];
      return next !== undefined && segmentCrosses(point, next, picture);
    }));
}
