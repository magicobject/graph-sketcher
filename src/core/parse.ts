import type { ParseResult } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

/** Turns one typed line into a statement. Never throws. Rules: docs/spec/1-input-language.md. */
export function parseStatement(_text: string): ParseResult {
  return notBuiltYet('WP1');
}

/** The value of text with no letters in it but pi and e: "2pi", "-3/2", "ln 3". null when it is anything else, or not finite. */
export function constantValue(_text: string): number | null {
  return notBuiltYet('WP1');
}
