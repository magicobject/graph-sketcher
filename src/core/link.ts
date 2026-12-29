import type { AppState } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

/** The part of the address after "#". It is never sent to a server. */
export function encodeState(_state: AppState): string {
  return notBuiltYet('WP10');
}

/** Treats the text as untrusted: a part that is wrong falls back to its default, and it never throws. */
export function decodeState(_hash: string): AppState {
  return notBuiltYet('WP10');
}

export function defaultState(): AppState {
  return notBuiltYet('WP10');
}
