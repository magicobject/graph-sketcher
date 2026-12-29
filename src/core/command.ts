import { isWindowSideUsable } from './link.ts';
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

const MAX_NUMBER = 1e6;
const MAX_STRIPS = 100;

const AREA_HELP = 'Type an area like this: area 0 to 3, or area 0 to 3 with 6 strips.';
const GRADIENT_HELP = 'Type a gradient like this: gradient at 2.';
const TRANSLATE_HELP = 'Type a translation like this: translate 3 -2.';
const WINDOW_HELP = 'Type a window like this: window -5 to 5.';
const STRIPS_HELP = 'Use from 1 to 100 strips.';
const TOO_BIG_MESSAGE = 'That number is too big for me. Use numbers from -1000000 to 1000000.';
const WINDOW_SIZE_MESSAGE = 'That window is too wide or too narrow for me.';

type NumberReading =
  | { readonly kind: 'value'; readonly value: number }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'too-big' };

/** Anything that is not a command word is something to draw. A first word that is a command, with the rest unusable, says how to type it. */
export function parseCommand(text: string): Command {
  const normalised = text.trim().toLowerCase();
  const words = normalised.split(/\s+/);
  const [first = '', ...rest] = words;
  const argumentsText = normalised.slice(first.length).trim();
  if (words.length === 1 && first === 'fit') return { kind: 'fit' };
  if (words.length === 1 && first === 'clear') return { kind: 'clear' };
  if (words.length === 1 && first === 'inverse') return { kind: 'use-tool', tool: { kind: 'inverse', stretchAt: null } };
  if (first === 'area') return parseArea(wordsWithoutAxisLabels(rest));
  if (first === 'gradient') return parseGradient(wordsWithoutAxisLabels(rest));
  if (first === 'translate') return parseTranslate(argumentsText);
  if (first === 'window') return parseWindow(rest);
  return { kind: 'draw', text };
}

/** "area x = 0 to 3" and "gradient at x = 2" may write "x =" before a number. */
function wordsWithoutAxisLabels(words: readonly string[]): string[] {
  return words.join(' ').replace(/\bx\s*=\s*/g, ' ').split(/\s+/).filter((word) => word !== '');
}

/** "0 to 3", "from 0 to 2pi", "0 to 2 with 4 strips". Numbers may have spaces inside: "0 to ln 3". */
function parseArea(words: readonly string[]): Command {
  const body = words[0] === 'from' ? words.slice(1) : words;
  const toIndex = body.indexOf('to');
  if (toIndex < 1) return notUnderstood(AREA_HELP);
  const afterTo = body.slice(toIndex + 1);
  const withIndex = afterTo.indexOf('with');
  const fromReading = readLimitedNumber(body.slice(0, toIndex).join(' '));
  const toReading = readLimitedNumber((withIndex < 0 ? afterTo : afterTo.slice(0, withIndex)).join(' '));
  if (fromReading.kind === 'too-big' || toReading.kind === 'too-big') return notUnderstood(TOO_BIG_MESSAGE);
  if (fromReading.kind === 'unreadable' || toReading.kind === 'unreadable') return notUnderstood(AREA_HELP);
  const strips = withIndex < 0 ? null : readStrips(afterTo.slice(withIndex + 1));
  if (strips === 'malformed') return notUnderstood(AREA_HELP);
  if (strips === 'out-of-range') return notUnderstood(STRIPS_HELP);
  return { kind: 'use-tool', tool: { kind: 'area', from: fromReading.value, to: toReading.value, strips, against: null } };
}

/** The words after "with": a whole number from 1 to 100, then "strips" (or "strip"). */
function readStrips(words: readonly string[]): number | 'malformed' | 'out-of-range' {
  const lastWord = words[words.length - 1];
  if (lastWord !== 'strips' && lastWord !== 'strip') return 'malformed';
  const reading = readNumberText(words.slice(0, -1).join(' '));
  if (reading.kind === 'unreadable') return 'malformed';
  if (reading.kind === 'too-big' || !Number.isInteger(reading.value) || reading.value < 1 || reading.value > MAX_STRIPS) return 'out-of-range';
  return reading.value;
}

function parseGradient(words: readonly string[]): Command {
  if (words[0] !== 'at') return notUnderstood(GRADIENT_HELP);
  const reading = readLimitedNumber(words.slice(1).join(' '));
  if (reading.kind === 'too-big') return notUnderstood(TOO_BIG_MESSAGE);
  if (reading.kind === 'unreadable') return notUnderstood(GRADIENT_HELP);
  return { kind: 'use-tool', tool: { kind: 'gradient', at: reading.value, chord: null } };
}

/** "translate 3 -2", "translate 3, -2" and "translate (3, -2)". With a comma, each number may have spaces inside. */
function parseTranslate(argumentsText: string): Command {
  const withoutBrackets = argumentsText.replace(/[()]/g, ' ').trim();
  const numberTexts = withoutBrackets.includes(',') ? withoutBrackets.split(',').map((part) => part.trim()) : withoutBrackets.split(/\s+/);
  const [rightText = '', upText = ''] = numberTexts;
  if (numberTexts.length !== 2 || rightText === '' || upText === '') return notUnderstood(TRANSLATE_HELP);
  const right = readLimitedNumber(rightText);
  const up = readLimitedNumber(upText);
  if (right.kind === 'too-big' || up.kind === 'too-big') return notUnderstood(TOO_BIG_MESSAGE);
  if (right.kind === 'unreadable' || up.kind === 'unreadable') return notUnderstood(TRANSLATE_HELP);
  const step: TransformStep = { kind: 'translate', right: right.value, up: up.value };
  return { kind: 'use-tool', tool: { kind: 'transform', steps: [step] } };
}

/** "window -5 to 5": the x range. Its width and its distance from 0 follow the same limits as a link (docs/spec/5-architecture.md). */
function parseWindow(words: readonly string[]): Command {
  const toIndex = words.indexOf('to');
  if (toIndex < 1) return notUnderstood(WINDOW_HELP);
  const leftReading = readNumberText(words.slice(0, toIndex).join(' '));
  const rightReading = readNumberText(words.slice(toIndex + 1).join(' '));
  if (leftReading.kind === 'unreadable' || rightReading.kind === 'unreadable') return notUnderstood(WINDOW_HELP);
  if (leftReading.kind === 'too-big' || rightReading.kind === 'too-big') return notUnderstood(WINDOW_SIZE_MESSAGE);
  const left = leftReading.value;
  const right = rightReading.value;
  if (!(left < right)) return notUnderstood(WINDOW_HELP);
  if (!isWindowSideUsable(right - left, Math.max(Math.abs(left), Math.abs(right)))) return notUnderstood(WINDOW_SIZE_MESSAGE);
  return { kind: 'set-window', left, right };
}

function notUnderstood(message: string): Command {
  return { kind: 'not-understood', message };
}

/** A number typed in a command: "3", "-1.5", "2pi", "3/2", "ln 3". Unreadable text and values that are not finite are reported apart. */
function readNumberText(text: string): NumberReading {
  const value = constantValue(text);
  if (value === null) return { kind: 'unreadable' };
  if (!Number.isFinite(value)) return { kind: 'too-big' };
  return { kind: 'value', value };
}

/** A number for an area, a gradient or a translation: from -1000000 to 1000000. */
function readLimitedNumber(text: string): NumberReading {
  const reading = readNumberText(text);
  if (reading.kind === 'value' && Math.abs(reading.value) > MAX_NUMBER) return { kind: 'too-big' };
  return reading;
}
