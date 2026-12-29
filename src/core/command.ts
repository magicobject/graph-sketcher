import { constantValue } from './parse.ts';
import { isWidthWithinZoomLimits } from './view.ts';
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

/** The command word, which may run straight into a bracket: "translate(3, -2)". */
const COMMAND_WORD = /^(area|gradient|translate|window|fit|clear|inverse)(?=[\s(]|$)/;

const AREA_HELP = 'Type an area like this: area 0 to 3, or area 0 to 3 with 6 strips.';
const GRADIENT_HELP = 'Type a gradient like this: gradient at 2.';
const TRANSLATE_HELP = 'Type a translation like this: translate 3 -2.';
const WINDOW_HELP = 'Type a window like this: window -5 to 5.';
const STRIPS_HELP = 'Use from 1 to 100 strips.';
const TOO_BIG_MESSAGE = 'That number is too big for me. Use numbers from -1000000 to 1000000.';
const WINDOW_SIZE_MESSAGE = 'That window is too wide or too narrow for me.';

/** A number for an area, a gradient or a translation. A number too big for a computer to hold is unreadable, so it gets that command's own help. */
type LimitedNumber =
  | { readonly kind: 'value'; readonly value: number }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'too-big' };

/** Anything that is not a command word is something to draw. A command word with the rest unusable says how to type it. */
export function parseCommand(text: string): Command {
  const normalised = text.trim().toLowerCase();
  const commandWord = COMMAND_WORD.exec(normalised)?.[1];
  if (commandWord === undefined) return { kind: 'draw', text };
  const argumentsText = normalised.slice(commandWord.length).trim();
  if (commandWord === 'fit') return argumentsText === '' ? { kind: 'fit' } : { kind: 'draw', text };
  if (commandWord === 'clear') return argumentsText === '' ? { kind: 'clear' } : { kind: 'draw', text };
  if (commandWord === 'inverse') return argumentsText === '' ? { kind: 'use-tool', tool: { kind: 'inverse', stretchAt: null } } : { kind: 'draw', text };
  if (commandWord === 'area') return parseArea(argumentsText);
  if (commandWord === 'gradient') return parseGradient(argumentsText);
  if (commandWord === 'translate') return parseTranslate(argumentsText);
  return parseWindow(argumentsText);
}

/** "0 to 3", "from 0 to 2pi", "0 to 2 with 4 strips", "(0 to 3)". Numbers may have spaces inside: "0 to ln 3". */
function parseArea(argumentsText: string): Command {
  const words = wordsOf(argumentsText);
  if (words === null) return notUnderstood(AREA_HELP);
  const body = words[0] === 'from' ? words.slice(1) : words;
  const toIndex = body.indexOf('to');
  if (toIndex < 1) return notUnderstood(AREA_HELP);
  const afterTo = body.slice(toIndex + 1);
  const withIndex = afterTo.indexOf('with');
  const from = readLimitedNumber(withoutAxisLabel(body.slice(0, toIndex).join(' ')));
  const to = readLimitedNumber(withoutAxisLabel((withIndex < 0 ? afterTo : afterTo.slice(0, withIndex)).join(' ')));
  if (from.kind === 'too-big' || to.kind === 'too-big') return notUnderstood(TOO_BIG_MESSAGE);
  if (from.kind === 'unreadable' || to.kind === 'unreadable') return notUnderstood(AREA_HELP);
  const strips = withIndex < 0 ? null : readStrips(afterTo.slice(withIndex + 1));
  if (strips === 'malformed') return notUnderstood(AREA_HELP);
  if (strips === 'out-of-range') return notUnderstood(STRIPS_HELP);
  return { kind: 'use-tool', tool: { kind: 'area', from: from.value, to: to.value, strips, against: null } };
}

/** The words after "with": a whole number from 1 to 100, then "strips" (or "strip"). */
function readStrips(words: readonly string[]): number | 'malformed' | 'out-of-range' {
  const lastWord = words[words.length - 1];
  if (lastWord !== 'strips' && lastWord !== 'strip') return 'malformed';
  const count = readNumberText(words.slice(0, -1).join(' '));
  if (count === null) return 'malformed';
  if (!Number.isInteger(count) || count < 1 || count > MAX_STRIPS) return 'out-of-range';
  return count;
}

/** "gradient at 2", "gradient at x = 2", "gradient(at 2)". */
function parseGradient(argumentsText: string): Command {
  const words = wordsOf(argumentsText);
  if (words === null || words[0] !== 'at') return notUnderstood(GRADIENT_HELP);
  const at = readLimitedNumber(withoutAxisLabel(words.slice(1).join(' ')));
  if (at.kind === 'too-big') return notUnderstood(TOO_BIG_MESSAGE);
  if (at.kind === 'unreadable') return notUnderstood(GRADIENT_HELP);
  return { kind: 'use-tool', tool: { kind: 'gradient', at: at.value, chord: null } };
}

/** "translate 3 -2", "translate 3, -2", "translate(3, -2)" and "translate (1+2)/3, 1". Brackets outside everything are read as a number's own. */
function parseTranslate(argumentsText: string): Command {
  const inside = withoutOuterBrackets(argumentsText);
  const commaPieces = splitOutsideBrackets(inside, isComma);
  if (commaPieces === null) return notUnderstood(TRANSLATE_HELP);
  const numberTexts = commaPieces.length > 1 ? commaPieces : splitAtSpaces(inside);
  if (numberTexts === null || numberTexts.length !== 2) return notUnderstood(TRANSLATE_HELP);
  const [rightText = '', upText = ''] = numberTexts;
  if (rightText === '' || upText === '') return notUnderstood(TRANSLATE_HELP);
  const right = readLimitedNumber(rightText);
  const up = readLimitedNumber(upText);
  if (right.kind === 'too-big' || up.kind === 'too-big') return notUnderstood(TOO_BIG_MESSAGE);
  if (right.kind === 'unreadable' || up.kind === 'unreadable') return notUnderstood(TRANSLATE_HELP);
  const step: TransformStep = { kind: 'translate', right: right.value, up: up.value };
  return { kind: 'use-tool', tool: { kind: 'transform', steps: [step] } };
}

/** "window -5 to 5": the x range, with the zoom limits of spec 2.10. */
function parseWindow(argumentsText: string): Command {
  const words = wordsOf(argumentsText);
  if (words === null) return notUnderstood(WINDOW_HELP);
  const toIndex = words.indexOf('to');
  if (toIndex < 1) return notUnderstood(WINDOW_HELP);
  const left = readNumberText(words.slice(0, toIndex).join(' '));
  const right = readNumberText(words.slice(toIndex + 1).join(' '));
  if (left === null || right === null || !(left < right)) return notUnderstood(WINDOW_HELP);
  if (!isWidthWithinZoomLimits(right - left, Math.max(Math.abs(left), Math.abs(right)))) return notUnderstood(WINDOW_SIZE_MESSAGE);
  return { kind: 'set-window', left, right };
}

function notUnderstood(message: string): Command {
  return { kind: 'not-understood', message };
}

/** The words of the arguments, split at spaces outside brackets. Null when the brackets do not match. */
function wordsOf(argumentsText: string): string[] | null {
  return splitAtSpaces(withoutOuterBrackets(argumentsText));
}

/** "x = 2" and "(x = 2)" are read as "2" and "(2)". Only at the start, because "sin x = 1" is an equation and not a number. */
function withoutAxisLabel(numberText: string): string {
  return numberText.replace(/^(\(?)\s*x\s*=\s*/, '$1');
}

/** One pair of brackets round everything after the command word is ignored: only when the first bracket's partner is the last character. */
function withoutOuterBrackets(text: string): string {
  return isOuterBracketPair(text) ? text.slice(1, -1) : text;
}

function isOuterBracketPair(text: string): boolean {
  if (!text.startsWith('(') || !text.endsWith(')')) return false;
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (character === '(') depth += 1;
    if (character === ')') {
      depth -= 1;
      if (depth === 0) return index === text.length - 1;
    }
  }
  return false;
}

function isComma(character: string): boolean {
  return character === ',';
}

function isSpace(character: string): boolean {
  return /\s/.test(character);
}

/** Splits at each separator outside every bracket, trimming each piece (empty pieces are kept). Null when the brackets do not match. */
function splitOutsideBrackets(text: string, isSeparator: (character: string) => boolean): string[] | null {
  const pieces: string[] = [];
  let depth = 0;
  let pieceStart = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (character === '(') depth += 1;
    else if (character === ')') {
      depth -= 1;
      if (depth < 0) return null;
    } else if (depth === 0 && isSeparator(character)) {
      pieces.push(text.slice(pieceStart, index).trim());
      pieceStart = index + 1;
    }
  }
  if (depth !== 0) return null;
  pieces.push(text.slice(pieceStart).trim());
  return pieces;
}

/** Words split at spaces outside brackets, with no empty words. Null when the brackets do not match. */
function splitAtSpaces(text: string): string[] | null {
  return splitOutsideBrackets(text, isSpace)?.filter((piece) => piece !== '') ?? null;
}

/** "1e3": a thousand to a computer, but 1 × e × 3 in maths. Refused, because either reading could surprise the student.
 * The sign may be any minus the parser reads (spec 1.2): a hyphen, a minus sign or a short dash. */
const COMPUTER_POWER_OF_TEN = /\de[+\-\u2212\u2013]?\d/;

/** A number typed in a command: "3", "-1.5", "2pi", "3/2", "ln 3", "(1+2)/3". Null when it cannot be read or is not finite. */
function readNumberText(text: string): number | null {
  if (COMPUTER_POWER_OF_TEN.test(text)) return null;
  const value = constantValue(text);
  return value !== null && Number.isFinite(value) ? value : null;
}

function readLimitedNumber(text: string): LimitedNumber {
  const value = readNumberText(text);
  if (value === null) return { kind: 'unreadable' };
  return Math.abs(value) > MAX_NUMBER ? { kind: 'too-big' } : { kind: 'value', value };
}
