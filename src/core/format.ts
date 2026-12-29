import type { ExactValue, Expr } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

/** MathML as plain data. The interface builds elements from it, so typed text never becomes HTML. */
export interface MathNode { readonly tag: MathTag; readonly text?: string; readonly children?: readonly MathNode[] }
export type MathTag = 'mrow' | 'mi' | 'mn' | 'mo' | 'mfrac' | 'msup' | 'msub' | 'msqrt' | 'mroot';

/** In the site's notation, and typed back in it gives the same function: "2x^2 - 3x + 1", "sin^-1(x)". */
export function toPlainText(_expr: Expr): string {
  return notBuiltYet('WP4');
}

export function toMathNode(_expr: Expr): MathNode {
  return notBuiltYet('WP4');
}

/** For a screen reader: "x squared minus 3 x plus 1". */
export function toSpokenText(_expr: Expr): string {
  return notBuiltYet('WP4');
}

/** Only values that really are of a listed form (spec 2.7). null means: show a rounded decimal with an "approximately" sign. */
export function recogniseExact(_value: number): ExactValue | null {
  return notBuiltYet('WP4');
}
