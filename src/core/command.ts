import { constantValue } from './parse.ts';
import type { Tool, TransformStep } from './types.ts';

/** What the entry box and the terminal command both understand (docs/spec/3-tools.md, section 8). */
export type Command =
  | { readonly kind: 'draw'; readonly text: string }
  | { readonly kind: 'use-tool'; readonly tool: Tool }
  | { readonly kind: 'set-window'; readonly left: number; readonly right: number }
  | { readonly kind: 'fit' }
  | { readonly kind: 'clear' }
  /** The first word is a command but the rest cannot be used. The message is for the student. */
  | { readonly kind: 'not-understood'; readonly message: string };

const MAX_STRIPS = 100;
const MIN_WINDOW_WIDTH = 1e-6;
const MAX_WINDOW_WIDTH = 1e7;

/** Anything that is not a command word is something to draw. A command with a word missing or a value it cannot use is drawn too. */
export function parseCommand(text: string): Command {
  const words = text.trim().toLowerCase().split(/\s+/);
  return commandFromWords(words) ?? { kind: 'draw', text };
}

/** Null when the words are not a complete command. */
function commandFromWords(words: readonly string[]): Command | null {
  const [first = '', ...rest] = words;
  if (words.length === 1 && first === 'fit') return { kind: 'fit' };
  if (words.length === 1 && first === 'clear') return { kind: 'clear' };
  if (words.length === 1 && first === 'inverse') return { kind: 'use-tool', tool: { kind: 'inverse', stretchAt: null } };
  if (first === 'area') return areaCommand(rest);
  if (first === 'gradient' && rest.length === 2 && rest[0] === 'at') {
    const at = commandNumber(rest[1]);
    return at === null ? null : { kind: 'use-tool', tool: { kind: 'gradient', at, chord: null } };
  }
  if (first === 'translate' && rest.length === 2) {
    const right = commandNumber(rest[0]);
    const up = commandNumber(rest[1]);
    return right === null || up === null ? null : { kind: 'use-tool', tool: transformWith({ kind: 'translate', right, up }) };
  }
  if (first === 'window' && rest.length === 3 && rest[1] === 'to') return windowCommand(rest[0], rest[2]);
  return null;
}

/** "0 to 3", "from 0 to 2pi", "0 to 2 with 4 strips" (rest is what follows the word "area"). */
function areaCommand(rest: readonly string[]): Command | null {
  const body = rest[0] === 'from' ? rest.slice(1) : rest;
  const [fromText = '', toWord = '', toText = '', ...tail] = body;
  if (toWord !== 'to') return null;
  const from = commandNumber(fromText);
  const to = commandNumber(toText);
  if (from === null || to === null) return null;
  let strips: number | null = null;
  if (tail.length !== 0) {
    const [withWord = '', stripsText = '', stripsWord = ''] = tail;
    const stripCount = commandNumber(stripsText);
    if (tail.length !== 3 || withWord !== 'with' || (stripsWord !== 'strips' && stripsWord !== 'strip')) return null;
    if (stripCount === null || !Number.isInteger(stripCount) || stripCount < 1 || stripCount > MAX_STRIPS) return null;
    strips = stripCount;
  }
  return { kind: 'use-tool', tool: { kind: 'area', from, to, strips, against: null } };
}

function windowCommand(leftText: string | undefined, rightText: string | undefined): Command | null {
  const left = commandNumber(leftText);
  const right = commandNumber(rightText);
  if (left === null || right === null || !(left < right)) return null;
  const width = right - left;
  if (width < MIN_WINDOW_WIDTH || width > MAX_WINDOW_WIDTH) return null;
  return { kind: 'set-window', left, right };
}

function transformWith(step: TransformStep): Tool {
  return { kind: 'transform', steps: [step] };
}

/** A number typed in a command: "3", "-1.5", "2pi", "3/2". Null when it is not one. */
function commandNumber(text: string | undefined): number | null {
  if (text === undefined) return null;
  const value = constantValue(text);
  return value !== null && Number.isFinite(value) ? value : null;
}
