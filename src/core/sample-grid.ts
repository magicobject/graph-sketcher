// Curves and regions given by x and y together, from the same cells, so that a fill and its edge agree (spec 2.6).
import { cutIntoCells, type Cells } from './sample-cells.ts';
import { fieldOver, type Field } from './sample-field.ts';
import { fillWhere } from './sample-fill.ts';
import { joined, withinPointLimit } from './sample-lines.ts';
import { screenOf } from './sample-trace.ts';
import type { CurvePiece, Expr, ParameterValues, Point, Relation, Viewport } from './types.ts';

export interface RegionDrawing { readonly inside: readonly (readonly Point[])[]; readonly boundary: readonly CurvePiece[] }

function curveIn(field: Field, { linesByCell }: Cells): readonly CurvePiece[] {
  const pieces = joined([...linesByCell.values()].flat()).map((points): CurvePiece => ({ points, part: 'normal' }));
  return withinPointLimit(pieces, field.screen);
}

/** The curve left = right. */
export function sampleImplicit(left: Expr, right: Expr, parameters: ParameterValues, view: Viewport): readonly CurvePiece[] {
  const screen = screenOf(view);
  if (screen === null) return [];
  const field = fieldOver(left, right, parameters, screen);
  return curveIn(field, cutIntoCells(field, false));
}

const IS_TRUE_OF_DIFFERENCE: Readonly<Record<Relation, (difference: number) => boolean>> = {
  less: (value) => value < 0,
  lessOrEqual: (value) => value <= 0,
  greater: (value) => value > 0,
  greaterOrEqual: (value) => value >= 0,
};

/** The side of a boundary that is true, as polygons to fill, and the boundary. */
export function sampleRegion(left: Expr, relation: Relation, right: Expr, parameters: ParameterValues, view: Viewport): RegionDrawing {
  const screen = screenOf(view);
  if (screen === null) return { inside: [], boundary: [] };
  const field = fieldOver(left, right, parameters, screen);
  const cells = cutIntoCells(field, true);
  return { inside: fillWhere({ field, cells, isTrue: IS_TRUE_OF_DIFFERENCE[relation] }), boundary: curveIn(field, cells) };
}
