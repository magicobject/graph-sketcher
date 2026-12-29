import type { Tool } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

/** What the entry box and the terminal command both understand (docs/spec/3-tools.md, section 8). */
export type Command =
  | { readonly kind: 'draw'; readonly text: string }
  | { readonly kind: 'use-tool'; readonly tool: Tool }
  | { readonly kind: 'set-window'; readonly left: number; readonly right: number }
  | { readonly kind: 'fit' }
  | { readonly kind: 'clear' };

/** Anything that is not a command word is something to draw. */
export function parseCommand(_text: string): Command {
  return notBuiltYet('WP10');
}
