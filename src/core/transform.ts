import type { Expr, Point, StepDescription, TransformStep } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

/** The equation after every step, in order, simplified. Takes the expression before normaliseAngles. Numbers with an exact form keep it: π/6, not 0.5236. */
export function applySteps(_expr: Expr, _steps: readonly TransformStep[]): Expr {
  return notBuiltYet('WP8');
}

/** Where a point of y = f(x) goes. null when it disappears (f(|x|) drops x < 0, and 1/f(x) drops the roots). */
export function movePoint(_point: Point, _step: TransformStep): Point | null {
  return notBuiltYet('WP8');
}

export function describeStep(_step: TransformStep): StepDescription {
  return notBuiltYet('WP8');
}
