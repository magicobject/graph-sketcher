import type { Interval, RealFunction } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

export interface Zero { readonly x: number; readonly changesSign: boolean }

/** Every zero of f in the range, left to right, with no limit on how many. cuts are places f must not be searched across. */
export function findZeros(_f: RealFunction, _derivative: RealFunction, _range: Interval, _cuts: readonly number[]): readonly Zero[] {
  return notBuiltYet('WP5');
}
