import { notBuiltYet } from '../src/core/not-built-yet.ts';

export type CliRequest =
  | { readonly kind: 'open' | 'print'; readonly url: string }
  | { readonly kind: 'help'; readonly message: string }
  | { readonly kind: 'mistake'; readonly message: string };

/** Turns the words after "sketch" into an address. Pure, so it is tested without opening a browser (docs/spec/3-tools.md, section 9). */
export function requestFromArguments(_words: readonly string[], _liveUrl: string, _localUrl: string): CliRequest {
  return notBuiltYet('WP11');
}
