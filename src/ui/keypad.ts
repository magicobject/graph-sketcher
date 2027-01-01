// The maths keypad (spec 4.3): three pages of keys that type into the equation box. The first half of this file says
// what each key does to the text, with no page needed; the second half is the keys themselves.
import { element, svgElement, type Children } from '../draw/element.ts';
import type { Level } from '../core/types.ts';
import { tokenise } from '../core/parse-tokens.ts';
import { button, setHidden } from './dom.ts';
import { measurer } from './graph-view.ts';

/** The text in the box, and what is selected in it. */
export interface TextState {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  /** Set where the last key mended a name, so that the next can part it again (spec 4.3). */
  readonly isMended?: true;
}

export type KeyEdit =
  | { readonly kind: 'insert'; readonly text: string }
  /** Both brackets, with the cursor between. A log to any base has two pairs: `between` closes one and opens the next. */
  | { readonly kind: 'function'; readonly before: string; readonly between?: string; readonly after: string }
  | { readonly kind: 'power'; readonly exponent: '' | '2' | '3' }
  | { readonly kind: 'reciprocal' }
  /** The mark of a derivative, which goes between an f and its bracket. */
  | { readonly kind: 'prime' }
  | { readonly kind: 'delete' }
  | { readonly kind: 'left' }
  | { readonly kind: 'right' };

export type KeypadPage = 'numbers' | 'functions' | 'letters';
export interface KeypadView { readonly page: KeypadPage; readonly level: Level; readonly isHyperbolic: boolean }

type KeyCommand = 'numbers' | 'functions' | 'letters' | 'hyperbolic' | 'done';

export interface Key {
  /** What is on the key, and what is written above the line after it: x and 2, sin and -1. */
  readonly face: string;
  readonly raised?: string;
  /** What a screen reader calls it. */
  readonly name: string;
  readonly does: KeyEdit | { readonly kind: 'command'; readonly command: KeyCommand };
  /** How many places it takes in its row. */
  readonly span?: number;
  readonly look?: 'digit' | 'action' | 'done';
}

// ---------- What a key does to the text ----------

/** Text with one of these in it is a whole equation: it cannot be put inside a function, so it is replaced. */
const RELATION = /[=<>\u2264\u2265]/;
const ONE_THING = /^(\d*\.?\d+|[a-z\u03c0\u03b8])$/i;
/** What ends a value: a figure, a letter, a closing bracket, a prime or a raised figure. */
const VALUE_END = /[0-9a-z)\]\u03c0\u03b8'\u00b2\u00b3]$/i;

/** A function with its opening bracket, in every spelling the parser reads, and whatever power is on its name. */
const FUNCTION_OPENING = new RegExp(`(?:(?:arc|ar|a)?(?:sin|cos|tan|sec|cosec|csc|cot)h?(?:\\^-?\\d+|\u207b?[\u00b9\u00b2\u00b3])?|ln|log(?:_\\d+|_\\([^()]*\\)|_[a-z]|_)?|sqrt|cbrt|abs|exp|e\\^|\u221a|\u221b|[fg]['\u2032]*)\\($`, 'i');

/**
 * How many bars are still open at the end of the text, where the innermost is, and where the last closing one was opened. A bar after a value
 * closes the one before; any other begins a modulus.
 */
function barsOf(text: string): { readonly open: number; readonly isLastClosing: boolean; readonly lastOpenedAt: number; readonly openAt: number } {
  const openedAt: number[] = [];
  let isLastClosing = false;
  let lastOpenedAt = 0;
  let last = '';
  for (let at = 0; at < text.length; at += 1) {
    const sign = text[at] ?? '';
    if (/\s/.test(sign)) continue;
    if (sign === '|') {
      isLastClosing = openedAt.length > 0 && (VALUE_END.test(last) || (last === '|' && isLastClosing));
      if (isLastClosing) lastOpenedAt = openedAt.pop() ?? 0;
      else openedAt.push(at);
    }
    last = sign;
  }
  return { open: openedAt.length, isLastClosing, lastOpenedAt, openAt: openedAt.at(-1) ?? -1 };
}

/** Whether what stands before the cursor is something a power can go on. */
function endsWithValue(before: string): boolean {
  const text = before.trimEnd();
  if (/(^|[^a-z])for$/i.test(text)) return false;
  if (text.endsWith('|')) return barsOf(text).isLastClosing;
  return VALUE_END.test(text);
}

/** Whether something can be put at the cursor without brackets round it: nothing on either side takes hold of part. */
function standsAlone(before: string, after: string): boolean {
  const isOpenBefore = /(^|[=(,<>\u2264\u2265\u00d7*]|\sfor)\s*$/i.test(before) || /(^|[^\^/\s])\s*[+\-\u2212]\s*$/.test(before) || (before.endsWith('|') && !endsWithValue(before));
  const isOpenAfter = /^\s*($|[+\-\u2212=),<>\u2264\u2265\u00d7*/]|for\b)/i.test(after) || (after.startsWith('|') && barsOf(before).open > 0);
  return isOpenBefore && isOpenAfter;
}

/**
 * Whether every bracket still open at the cursor is closed further on, so that one more ")" would be one too many.
 * Inside a modulus only the brackets opened since its bar count: those outside cannot be closed from in here.
 */
function isClosedAhead(before: string, after: string): boolean {
  let open = 0;
  for (const sign of before.slice(barsOf(before).openAt + 1)) open = sign === '(' ? open + 1 : sign === ')' ? Math.max(0, open - 1) : open;
  for (const sign of after) {
    if (sign === '(') open += 1;
    if (sign === ')') open -= 1;
    if (open <= 0) return true;
  }
  return false;
}

/** Whether the bar ahead closes what is being written, rather than another modulus beginning inside it. */
const closesModulus = (before: string): boolean => barsOf(before).open > 0 && endsWithValue(before);

/** A function's name, with a log's base or an inverse's "^-1". "cosec" comes before "cos", which it begins with, and
 * only a hyperbolic name's inverse is spelled with "ar". */
const FUNCTION_NAMES = /(?:arc|a|ar(?=(?:cosec|sin|cos|tan|sec|csc|cot)h))?(?:cosec|sin|cos|tan|sec|csc|cot)h?(?:\^[-\u2212]1(?!\d))?|ln|log(?:_(?:\d+|[a-z](?![a-z]))?)?|sqrt|cbrt|abs|exp|\u221a|\u221b|[fg]['\u2032]*(?=\()/gi;

/** A finished power with no brackets: a signed number or one letter, or a raised figure from a phone's keyboard. */
const SIMPLE_POWER = /(?:\^\s*[-\u2212]?(?:\d*\.?\d+|[a-z\u03c0\u03b8])|\u207b?[\u00b9\u00b2\u00b3])$/i;

/** Where the bracket that the text ends by closing was opened, or -1. */
function openingOfLast(text: string): number {
  let open = 0;
  for (let at = text.length - 1; at >= 0; at -= 1) {
    if (text[at] === ')') open += 1;
    if (text[at] === '(') open -= 1;
    if (open === 0) return at;
  }
  return -1;
}

/** The text without the finished power it ends with, or null where it does not end with one. */
function withoutLastPower(text: string): string | null {
  const simple = SIMPLE_POWER.exec(text);
  if (simple !== null) return text.slice(0, simple.index);
  if (!text.endsWith(')')) return null;
  const caret = /\^\s*[-\u2212]?$/.exec(text.slice(0, openingOfLast(text)));
  return caret === null ? null : text.slice(0, caret.index);
}

/** The text without any finished powers on its end. */
function withoutPowers(text: string): string {
  let head = text.trimEnd();
  for (let under = withoutLastPower(head); under !== null; under = withoutLastPower(head)) head = under.trimEnd();
  return head;
}

/** Whether what comes at this place is what a function is of: its name ends here, with any base or power on it. */
function isAwaitingArgument(text: string, at: number): boolean {
  let head = text.slice(0, at).trimEnd();
  if (head.endsWith(')') && /log_$/i.test(head.slice(0, openingOfLast(head)))) return true;
  const nameEnds = new Set([...text.matchAll(FUNCTION_NAMES)].map((name) => name.index + name[0].length));
  for (;;) {
    if (nameEnds.has(head.length)) return true;
    const under = withoutLastPower(head);
    if (under === null) return false;
    head = under.trimEnd();
  }
}

/** Whether a function key here would come between an f, a g or a log's base and the bracket that belongs to it. */
const isBeforeItsBracket = (text: string, at: number): boolean => /(?:[fg]['\u2032]*|log_+)$/i.test(text.slice(0, at)) && text.startsWith('(', at);

/** Whether this place is within a function's name or, where `atEnd` counts, between the name and what it is of. */
function isInName(text: string, at: number, atEnd: boolean): boolean {
  if (atEnd && isAwaitingArgument(text, at)) return true;
  return [...text.matchAll(FUNCTION_NAMES)].some((name) => at > name.index && at < name.index + name[0].length);
}

/** Whether the text ends with a trig name and a finished power on it, as sin^-1, sin^a and sin^(1/2) do. */
function endsWithPoweredTrig(text: string): boolean {
  const head = withoutPowers(text);
  return head !== text.trimEnd() && TRIG_END.test(head);
}

// ---------- Letters beside a name ----------

/** Whether the parser knows every word in a run of letters. */
function isReadable(letters: string): boolean {
  try {
    tokenise(letters);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether two pieces read side by side as they do apart, so that "a" before "sin" is not read as "asin", an inverse.
 * Letters that cannot be read on their own are left as they are.
 */
function readsApart(left: string, right: string): boolean {
  const [before = ''] = /[a-z]*$/i.exec(left) ?? [];
  const [after = ''] = /^[a-z]*/i.exec(right) ?? [];
  if (before === '' || after === '' || !isReadable(before) || !isReadable(after)) return true;
  return isReadable(before + after) && tokenise(before + after).some((token) => token.end === before.length);
}

/** The names whose letters are all on the keys, which is the only way to type most of them. */
const SPELLED_NAME = /^(?:exp|theta|a?tanh?|arctanh?|artanh|cbrt)$/i;

/** Whether this letter, after what is there, finishes one of those names. */
function isSpelling(before: string, letter: string): boolean {
  const [letters = ''] = /[a-z]*$/i.exec(before) ?? [];
  const word = letters + letter;
  return isReadable(word) && tokenise(word).some((token) => token.end > letters.length && SPELLED_NAME.test(word.slice(token.start, token.end)));
}

/** Whether the text starts with one of those names, which a letter just before would seem to be part of. */
function startsWithSpelledName(text: string): boolean {
  const [letters = ''] = /^[a-z]*/i.exec(text) ?? [];
  if (letters === '' || !isReadable(letters)) return false;
  const [first] = tokenise(letters);
  return first !== undefined && SPELLED_NAME.test(letters.slice(first.start, first.end));
}

/** Letters that end in one of the spelled names: they are left as they are, and make no longer one. */
const ENDS_IN_SPELLED_NAME = /(?:exp|theta|tanh?|cbrt)$/i;

/**
 * Whether the letters either side of this place are one spelled name, being mended in the middle: exactly that name,
 * with a bracket after it unless it is theta. A name already whole before or after the place is not part of a longer
 * one. "typed" is what has just been put at the end of "left".
 */
function isWithinMendedName(left: string, right: string, typed = ''): boolean {
  if (ENDS_IN_SPELLED_NAME.test(left.slice(0, left.length - typed.length))) return false;
  const [before = ''] = /[a-z]*$/i.exec(left) ?? [];
  const [after = ''] = /^[a-z]*/i.exec(right) ?? [];
  const word = before + after;
  if (after === '' || SPELLED_NAME.test(after) || !SPELLED_NAME.test(word)) return false;
  return word.toLowerCase() === 'theta' || right.startsWith('(', after.length);
}

/** Types a letter, figure or sign over the selection, spaced so that it joins no name unless it mends one. */
function inserted({ text, start, end }: TextState, put: string): TextState {
  const [before, after] = [text.slice(0, start), text.slice(end)];
  // What is before the cursor may be a name being spelled. What is after it was not typed as part of this word.
  const isMending = isWithinMendedName(before + put, after, put);
  const head = `${before}${isMending || readsApart(before, put) || isSpelling(before, put) ? '' : ' '}${put}`;
  const isJoining = !isMending && (!readsApart(head, after) || (/^[a-z]$/i.test(put) && startsWithSpelledName(after)));
  const typed = movedTo(`${head}${isJoining ? ' ' : ''}${after}`, head.length);
  return isMending ? { ...typed, isMended: true } : typed;
}

/**
 * Whether typing this here would change a function's name: by going into it, or between it and what belongs to it.
 * A log's base and a power on a name are typed like other figures and letters.
 */
function isBreakingName(text: string, at: number, put: string): boolean {
  if (/[fg]['\u2032]*$/i.test(text.slice(0, at)) && text.startsWith('(', at)) return true;
  const isLetter = /^[a-z]/i.test(put);
  const isFigure = /^[\d.]/.test(put);
  return [...text.matchAll(FUNCTION_NAMES)].some((name) => {
    const [letters = ''] = name[0].split(/[_^]/);
    const [lettersEnd, end] = [name.index + letters.length, name.index + name[0].length];
    const isInverse = name[0].includes('^');
    if (at > name.index && at < lettersEnd) return true;
    if (at === lettersEnd && /^[_^]/.test(text.slice(at))) return isInverse || isLetter || (isFigure && text[at] === '_');
    // Within an inverse's "^-1", and after it once the inverse has what it is of: a figure would make it a power.
    return isInverse && at > lettersEnd && (at < end || (at === end && isFigure && /^\s*(?:\((?!\))|[|\d.a-z\u03c0\u03b8\u221a\u221b])/i.test(text.slice(end))));
  });
}

/**
 * Types a letter in front of what a function is of. Without a bracket it goes into that, as the a of "sin ax" does.
 * Nothing is typed before a bracket, or where the letter would be taken for all the function is of: before a modulus,
 * a sign or another name, and in front of what a root takes. Null where this is no such place.
 */
function letterBeforeArgument(state: TextState, put: string): TextState | null {
  const { text, start, end } = state;
  if (start !== end || !/^[a-z\u03c0\u03b8]/i.test(put) || !isAwaitingArgument(text, start)) return null;
  const argument = text.slice(start).trimStart();
  if (!/^(?!for(?![a-z]))[(|\d.a-z\u03c0\u03b8\u221a\u221b\-\u2212]/i.test(argument)) return null;
  const isAfterRoot = ROOT_NAME.test(withoutPowers(text.slice(0, start)));
  const isBeforeName = [...argument.matchAll(FUNCTION_NAMES)].some((name) => name.index === 0 && !ROOT_NAME.test(name[0]));
  // A figure with a bracket after it: with a letter in front, the bracket could be left outside.
  const isBeforeFigureThenBracket = /^[\d.]/.test(argument) && argument.slice(bareArgumentRest(argument).length).startsWith('(');
  if (/^[(|\-\u2212]/.test(argument) || isAfterRoot || isBeforeName || isBeforeFigureThenBracket) return state;
  // A space keeps the letter out of the name: "tan" and then h is not tanh.
  const head = text.slice(0, text.length - argument.length);
  const spaced = /\s$/.test(head) ? head : `${head} `;
  return inserted({ text: spaced + argument, start: spaced.length, end: spaced.length }, put);
}

/** Whether what was taken out began or ended inside a function's name, which delete alone may change. */
const isCutFromName = (text: string, from: number, to: number): boolean =>
  [...text.matchAll(FUNCTION_NAMES)].some((name) => [from, to].some((at) => at > name.index && at < name.index + name[0].length));

/**
 * Delete, without letting what was on either side run together: the "*" of "a*sin" leaves a space. A space that
 * keeps them apart stays, and the cursor goes back past it. Taking out letters or a space, but not a sign, lets the
 * two halves of a spelled name together.
 */
function deletedApart(state: TextState): TextState {
  const next = deleted(state);
  const removed = state.text.length - next.text.length;
  const [left, right] = [next.text.slice(0, next.start), next.text.slice(next.start)];
  const isMending = removed > 0 && /^[a-z\s]+$/i.test(state.text.slice(next.start, next.start + removed)) && isWithinMendedName(left, right);
  if (isMending) return { ...next, isMended: true };
  if (removed <= 0 || readsApart(left, right) || isCutFromName(state.text, next.start, next.start + removed)) return next;
  return movedTo(`${left} ${right}`, left.length);
}

// ---------- Brackets and powers ----------

/**
 * A function written without brackets takes the figures and letters that follow it side by side, with their powers
 * and roots. This is such a run, after one sign at most.
 */
const BARE_RUN = /^\s*[-\u2212]?(?:[\d.a-z\u03c0\u03b8\u221a\u221b\u00b2\u00b3\s]|\^\s*[-\u2212]?)*$/i;

/** A root without brackets takes one thing, with its powers, and nothing more. */
const ROOT_NAME = /(?:\u221a|\u221b|sqrt|cbrt)$/i;
const POWERS_NEXT = /^(?:\s*(?:\^\s*[-\u2212]?(?:\([^()]*\)|\d*\.?\d+|[a-z\u03c0\u03b8])|[\u00b2\u00b3]))*/i;
/** A bracketed power, or a root with its brackets, inside what a bare function is of. */
const BRACKETED_PART = /(\^\s*[-\u2212]?|\u221a|\u221b|sqrt|cbrt)\s*\([^()]*\)/gi;

/** Where what a function without brackets is of starts, where it runs up to the end of the text, or -1. */
function bareArgumentStart(head: string): number {
  if (/(^|[^a-z])for($|[^a-z])/i.test(head.slice(-5))) return -1;
  const names = [...head.matchAll(FUNCTION_NAMES)].reverse();
  for (const name of names) {
    const end = name.index + name[0].length;
    const [powers = ''] = /^(?:\^\s*[-\u2212]?(?:\d+|[a-z])|\u207b?[\u00b9\u00b2\u00b3])*/i.exec(head.slice(end)) ?? [];
    const run = head.slice(end + powers.length).replace(BRACKETED_PART, '$1');
    // A root takes one thing only, so it is what follows it only when that is next.
    if (ROOT_NAME.test(name[0]) && run.trim() !== '') continue;
    return BARE_RUN.test(run) && !/(^|[^a-z])for($|[^a-z])/i.test(run) ? end + powers.length : -1;
  }
  return -1;
}

/** How much of the text after the cursor a bare function still takes: up to an operator, a bracket or another name. */
function bareArgumentRest(after: string): string {
  const [run = ''] = /^(?:(?!\s*for(?![a-z]))\s*(?:(?:\u221a|\u221b|sqrt|cbrt)\s*\([^()]*\)|\^\s*[-\u2212]?(?:\([^()]*\))?|[\d.a-z\u03c0\u03b8\u221a\u221b\u00b2\u00b3]))*/i.exec(after) ?? [];
  const names = run.matchAll(new RegExp(`${FUNCTION_NAMES.source}|[fg](?=['\\u2032]*$)`, 'gi'));
  const other = [...names].find((name) => !ROOT_NAME.test(name[0]));
  return other === undefined ? run : run.slice(0, other.index).trimEnd();
}

/**
 * Whether a selection is something in itself, which can be put inside something else: not half of a pair of brackets
 * or bars, and not an operator with nothing on one side of it.
 */
function isWhole(text: string): boolean {
  if (/^\s*[*/\u00d7\u00f7^\u00b2\u00b3_]|[+\-\u2212*/\u00d7\u00f7^_.\u221a\u221b]\s*$/.test(text)) return false;
  let open = 0;
  for (const sign of text) {
    if (sign === '(') open += 1;
    if (sign === ')') open -= 1;
    if (open < 0) return false;
  }
  return open === 0 && barsOf(text).open === 0;
}

/** Where the last value before the cursor starts: a number, a letter, or brackets with the function in front. */
function valueStart(before: string): number {
  const last = before.at(-1) ?? '';
  if (last === '\u00b2' || last === '\u00b3') return valueStart(before.slice(0, -1));
  if (last === '|') return barsOf(before).lastOpenedAt;
  if (last === ')' || last === ']') {
    let open = 0;
    for (let at = before.length - 1; at >= 0; at -= 1) {
      if (before[at] === ')' || before[at] === ']') open += 1;
      if (before[at] === '(' || before[at] === '[') open -= 1;
      if (open === 0) {
        // With a space before the bracket it is still the function's.
        const name = FUNCTION_OPENING.exec(`${before.slice(0, at).trimEnd()}(`);
        return name === null ? at : name.index;
      }
    }
    return 0;
  }
  const word = /(\d*\.?\d+\.?|pi|theta|.)$/i.exec(before);
  return word?.index ?? 0;
}

/** Where the value at the end of the text starts, with all the powers on it, if it has any. */
function poweredStart(value: string): number | null {
  let from = valueStart(value);
  let isPowered = /[\u00b2\u00b3]$/.test(value) || /^e\^/i.test(value.slice(from));
  for (;;) {
    const under = /\^\s*[-\u2212]?\s*$/.exec(value.slice(0, from));
    if (under === null) return isPowered ? from : null;
    const base = value.slice(0, under.index).trimEnd();
    // The power is on a function's name, as in sin^|x|: the name is not part of what is raised.
    if (isAwaitingArgument(base, base.length)) return isPowered ? from : null;
    from = valueStart(base);
    isPowered = true;
  }
}

/** A trig or hyperbolic name at the end of the text. It may turn out to be an inverse: "arcsin" or "asin". */
const TRIG_END = /(?:arc|ar|a)?(?:sin|cos|tan|sec|cosec|csc|cot)h?$/i;
/** The empty call of such a name with a power on it, and that power. "^-1" is not one: it is the inverse's name. */
const POWER_IN_CALL = /(?:sin|cos|tan|sec|cosec|csc|cot)h?(\^(?![-\u2212]1\($)[-\u2212]?(?:\d+|[a-z\u03c0\u03b8])|[\u00b2\u00b3])\($/i;

/**
 * A power key straight after a trig name puts the power on the name, as sin^2 x is written. That is also so inside
 * the empty brackets that the name's key put in. Null where this is not such a place.
 */
function powerOnName(state: TextState, exponent: '' | '2' | '3'): TextState | null {
  const { text, start, end } = state;
  if (start !== end) return null;
  const before = text.slice(0, start);
  const isInEmptyBrackets = before.endsWith('(') && text.startsWith(')', start);
  const upTo = isInEmptyBrackets ? before.slice(0, -1) : before.trimEnd();
  // A "^" still waiting for its exponent, which the x squared key then gives.
  const isWaiting = exponent !== '' && upTo.endsWith('^') && TRIG_END.test(upTo.slice(0, -1));
  const head = isWaiting ? upTo.slice(0, -1) : upTo;
  const name = TRIG_END.exec(head)?.[0];
  // An inverse is left alone, and so is a name that goes on past the cursor, as tanh does after "tan".
  if (name === undefined || name.toLowerCase().startsWith('a') || isInName(text, head.length, false)) return null;
  const tail = text.slice(upTo.length);
  // It already has a power, or a figure would join on.
  if (/^\s*[\d.^\u00b2\u00b3]/.test(tail)) return null;
  const power = `^${exponent}`;
  // With the exponent typed, the cursor goes on into the brackets the key put in.
  const isInto = exponent !== '' && (isInEmptyBrackets || tail.startsWith('()'));
  return movedTo(head + power + tail, head.length + power.length + (isInto ? 1 : 0));
}

const replaced = ({ text, start, end }: TextState, put: string, cursorAt = put.length): TextState =>
  ({ text: text.slice(0, start) + put + text.slice(end), start: start + cursorAt, end: start + cursorAt });

const movedTo = (text: string, at: number): TextState => ({ text, start: at, end: at });

function deleted(state: TextState): TextState {
  const { text, start, end } = state;
  if (start !== end) return replaced(state, '');
  const before = text.slice(0, start);
  const after = text.slice(start);
  // The power just put on a name is taken off again, and the cursor goes back into the brackets.
  if (before.endsWith('^') && TRIG_END.test(before.slice(0, -1)) && after.startsWith('()')) return movedTo(before.slice(0, -1) + after, start);
  const power = after.startsWith(')') ? POWER_IN_CALL.exec(before)?.[1] : undefined;
  if (power !== undefined) return movedTo(`${before.slice(0, -1 - power.length)}(${after}`, start - power.length);
  const word = /\s*for\s*$/i.exec(before);
  if (word !== null) return replaced({ text, start: word.index, end: start }, '');
  const opening = FUNCTION_OPENING.exec(before)?.[0];
  // The empty brackets of a function, and the function, go together.
  if (opening !== undefined && after.startsWith(')')) {
    const emptied = /^log_\($/i.test(opening) && after.startsWith(')()') ? 3 : 1;
    return replaced({ text, start: start - opening.length, end: start + emptied }, '');
  }
  const bars = barsOf(before);
  if (before.endsWith('|') && after.startsWith('|') && bars.open > 0 && !bars.isLastClosing) return replaced({ text, start: start - 1, end: start + 1 }, '');
  return start === 0 ? state : replaced({ text, start: start - 1, end: start }, '');
}

/** `base^exponent`, in brackets where what follows, or a number before, would join on to it. */
function raised(state: TextState, from: number, base: string, exponent: '' | '2' | '3'): TextState {
  const { text, end } = state;
  const head = text.slice(0, from);
  const after = text.slice(end);
  const power = `${base}^${exponent}`;
  const joinsAfter = /^\s*[\^\u00b2\u00b3]/.test(after) || (exponent !== '' && /^[\d.]/.test(after));
  const joinsBefore = /[\d.]$/.test(head) && /^[\d.]/.test(base);
  const put = joinsAfter || joinsBefore ? `(${power})` : power;
  // With the exponent still to type, the cursor stays where it goes.
  const cursorBack = exponent === '' && put !== power ? 1 : 0;
  // After a bare name, as in "sin ax^2", a new bracket would end what the function is of: all of that is bracketed.
  // A bracket or modulus that was there already, or an operator taken in, ended it before: unless it is all there is.
  const isValue = !/[(\[|+\-\u2212*/\u00d7\u00f7=<>,]/.test(withoutPowers(text.slice(from, end)));
  const argumentStart = put.startsWith('(') ? bareArgumentStart(head) : -1;
  if (argumentStart >= 0 && (head.slice(argumentStart).trim() === '' || isValue)) {
    const isRoot = ROOT_NAME.test(head.slice(0, argumentStart).trimEnd());
    const rest = isRoot ? (POWERS_NEXT.exec(after)?.[0] ?? '') : bareArgumentRest(after);
    const beyond = after.slice(rest.length);
    // A bracket after a figure is part of it too, as is one a root or a power still waits for: where that ends cannot
    // be told.
    const isCutShort = /[\d.]$/.test(withoutPowers(text.slice(0, end) + rest)) || /(?:\^|\u221a|\u221b|sqrt|cbrt)\s*[-\u2212]?\s*$/i.test(rest);
    if (!isRoot && isCutShort && /^\s*\(/.test(beyond)) return state;
    const opened = `${head.slice(0, argumentStart)}${/^\s*/.exec(head.slice(argumentStart))?.[0] ?? ''}(`;
    const lead = opened + head.slice(opened.length - 1);
    // With nothing more of it to come, the cursor goes on past the bracket.
    const cursorOn = exponent !== '' && rest === '' ? 1 : -cursorBack;
    return movedTo(`${lead}${put}${rest})${beyond}`, lead.length + put.length + cursorOn);
  }
  return movedTo(head + put + after, head.length + put.length - cursorBack);
}

const isUnchanged = (next: TextState, state: TextState): boolean => next.text === state.text && next.start === state.start && next.end === state.end;

/**
 * The text after a key, as a new value: nothing here touches the page. Mending a name is a guess, which the next key
 * can undo. Anything typed then would fall in the middle of the name, so the letters are parted again first, and the
 * key does what it would have done. Delete and the arrows act on the name as it stands.
 */
export function pressKey(state: TextState, edit: KeyEdit): TextState {
  if (state.isMended !== true || edit.kind === 'delete' || edit.kind === 'left' || edit.kind === 'right') return keyed(state, edit);
  const apart = movedTo(`${state.text.slice(0, state.start)} ${state.text.slice(state.start)}`, state.start);
  const next = keyed(apart, edit);
  return isUnchanged(next, apart) ? state : next;
}

/** What a key does to the text as it stands. */
function keyed(state: TextState, edit: KeyEdit): TextState {
  const { text, start, end } = state;
  const selected = text.slice(start, end);
  /** What a function or a power can take in: not a whole equation. */
  const inside = RELATION.test(selected) ? '' : selected;
  const before = text.slice(0, start);
  const after = text.slice(end);
  // After sin^3, what is not more of the exponent goes into the brackets still waiting.
  const isForBrackets = edit.kind !== 'delete' && edit.kind !== 'left' && edit.kind !== 'right'
    && !(edit.kind === 'insert' && /^[\d.]$/.test(edit.text) && /[\d.]$/.test(before));
  if (isForBrackets && selected === '' && after.startsWith('()') && endsWithPoweredTrig(before)) return keyed(movedTo(text, start + 1), edit);
  if (edit.kind === 'power') {
    const named = powerOnName(state, edit.exponent);
    if (named !== null) return named;
  }
  // What builds something leaves alone a function's name. A power, one over, a modulus and a prime would also take
  // hold of it from just after. A prime belongs after an f or a g, and no function comes between one and its bracket.
  if (edit.kind === 'function' || edit.kind === 'power' || edit.kind === 'reciprocal' || edit.kind === 'prime') {
    const takesHold = edit.kind === 'prime' ? !/[fg]['\u2032]*$/i.test(before) : edit.kind !== 'function' || edit.before === '|';
    const isParting = edit.kind === 'function' && (isBeforeItsBracket(text, start) || isBeforeItsBracket(text, end));
    if (isParting || isInName(text, start, takesHold) || isInName(text, end, takesHold) || (edit.kind !== 'prime' && !isWhole(inside))) return state;
  }
  switch (edit.kind) {
    case 'insert': {
      if (edit.text === ')' && selected === '' && after.startsWith(')') && isClosedAhead(before, after)) return movedTo(text, start + 1);
      if (isBreakingName(text, start, edit.text) || isBreakingName(text, end, edit.text)) return state;
      return letterBeforeArgument(state, edit.text) ?? inserted(state, edit.text);
    }
    case 'function': {
      if (edit.before === '|' && selected === '' && closesModulus(before)) {
        if (after.startsWith('|')) return movedTo(text, start + 1);
        // Its closing bar was deleted, so that there is an odd number of them: this puts it back.
        if (!after.includes('|') || text.split('|').length % 2 === 0) return replaced(state, '|');
      }
      // A space after a letter: "a" then the sin key must not read as "asin", the inverse. A modulus opened after a
      // value inside another would close that one instead, so it is multiplied.
      const gap = edit.before === '|' && selected === '' && closesModulus(before) ? '\u00d7' : /[a-z]$/i.test(before) && /^[a-z]/i.test(edit.before) ? ' ' : '';
      const opening = gap + edit.before;
      if (edit.between !== undefined) return replaced(state, opening + edit.between + inside + edit.after, opening.length);
      const call = opening + inside + edit.after;
      // e^(x) before another power would be e to that power: the whole of it is bracketed instead.
      const isTaken = /^e\^/.test(edit.before) && /^\s*[\^\u00b2\u00b3]/.test(after);
      const put = isTaken ? `(${call})` : call;
      return replaced(state, put, inside === '' ? opening.length + (isTaken ? 1 : 0) : put.length);
    }
    case 'power': {
      if (inside !== '') return raised(state, start, ONE_THING.test(inside) ? inside : `(${inside})`, edit.exponent);
      // With nothing to raise, the x comes too.
      if (selected !== '' || !endsWithValue(before)) return raised(state, start, 'x', edit.exponent);
      const value = before.trimEnd();
      // A power of a power is bracketed, or it would be the power that was raised.
      const powered = poweredStart(value);
      if (powered !== null && !/^\s*[\^\u00b2\u00b3]/.test(after)) return raised({ text, start: value.length, end: value.length }, powered, `(${value.slice(powered)})`, edit.exponent);
      const from = valueStart(before);
      // Only where a power already follows, or a figure would join on, does what is raised need to be known.
      if (/^\s*[\^\u00b2\u00b3]/.test(after) || (edit.exponent !== '' && /^[\d.]/.test(after))) return raised(state, from, before.slice(from), edit.exponent);
      return replaced(state, `^${edit.exponent}`);
    }
    case 'reciprocal': {
      const of = inside === '' ? 'x' : ONE_THING.test(inside) ? inside : `(${inside})`;
      const isAfterValue = endsWithValue(before);
      const lead = isAfterValue ? '\u00d7' : '';
      const put = standsAlone(before + lead, after) ? `1/${of}` : `(1/${of})`;
      return replaced(state, lead + put);
    }
    case 'prime': {
      // After the f( key, or after all of f(x), the mark belongs before the bracket.
      const bracket = /\($/.test(before) ? before.length - 1 : before.endsWith(')') ? before.indexOf('(', valueStart(before)) : -1;
      if (selected !== '' || bracket < 0 || !/[fg]'*$/.test(before.slice(0, bracket))) return replaced(state, "'");
      return { text: `${before.slice(0, bracket)}'${before.slice(bracket)}${after}`, start: start + 1, end: end + 1 };
    }
    case 'delete': return deletedApart(state);
    case 'left': {
      const at = start === end ? Math.max(0, start - 1) : start;
      return movedTo(text, at);
    }
    case 'right': {
      const at = start === end ? Math.min(text.length, end + 1) : end;
      return movedTo(text, at);
    }
    default: {
      const unreachable: never = edit;
      return unreachable;
    }
  }
}

// ---------- The pages ----------

const typed = (face: string, name: string, text = face, extra: Partial<Key> = {}): Key => ({ face, name, does: { kind: 'insert', text }, ...extra });
const digit = (face: string, name = face): Key => typed(face, name, face, { look: 'digit' });
const around = (face: string, name: string, before: string, after = ')', extra: Partial<Key> = {}): Key => ({ face, name, does: { kind: 'function', before, after }, ...extra });
const command = (face: string, name: string, which: KeyCommand, extra: Partial<Key> = {}): Key => ({ face, name, does: { kind: 'command', command: which }, look: 'action', ...extra });
const power = (face: string, raised: string, name: string, exponent: '' | '2' | '3'): Key => ({ face, raised, name, does: { kind: 'power', exponent } });

const TIMES: Key = { face: '\u00d7', name: 'times', does: { kind: 'insert', text: '\u00d7' } };
const DELETE: Key = { face: '\u232b', name: 'delete', does: { kind: 'delete' }, look: 'action' };
const LEFT: Key = { face: '\u2190', name: 'left', does: { kind: 'left' }, look: 'action' };
const RIGHT: Key = { face: '\u2192', name: 'right', does: { kind: 'right' }, look: 'action' };
const DONE: Key = command('Done', 'Done', 'done', { look: 'done' });
const TO_NUMBERS = command('123', 'numbers', 'numbers');
const TO_FUNCTIONS = command('f(x)', 'functions', 'functions');
const TO_LETTERS = command('abc', 'letters', 'letters');

const X = typed('x', 'x');
const Y = typed('y', 'y');
const OPEN = typed('(', 'open bracket');
const CLOSE = typed(')', 'close bracket');
const EQUALS = typed('=', 'equals');
const PI = typed('\u03c0', 'pi');
const THETA = typed('\u03b8', 'theta');
const R = typed('r', 'r');
const E = typed('e', 'e');
const SQUARE_ROOT = around('\u221a', 'square root', '\u221a(');
const MODULUS: Key = around('|x|', 'modulus of x', '|', '|');
const NATURAL_LOG = around('ln', 'natural log', 'ln(');

const TRIG = [['sin', 'sine'], ['cos', 'cosine'], ['tan', 'tangent'], ['sec', 'secant'], ['cosec', 'cosecant'], ['cot', 'cotangent']] as const;
const trig = (isHyperbolic: boolean, isInverse: boolean): readonly Key[] => TRIG.map(([short, long]) => {
  const written = isHyperbolic ? `${short}h` : short;
  const name = `${isInverse ? 'inverse ' : ''}${isHyperbolic ? 'hyperbolic ' : ''}${long}`;
  return isInverse ? around(written, name, `${written}^-1(`, ')', { raised: '\u22121' }) : around(written, name, `${written}(`);
});

/** What a screen reader calls a key: what is written on it, where that can be said, and then what it is. */
export function labelOf({ face, raised: above, name }: Key): string {
  const shown = `${face}${above ?? ''}`;
  return /[a-z0-9\u03c0\u03b8]/i.test(shown) && shown.toLowerCase() !== name.toLowerCase() ? `${shown}, ${name}` : name;
}

/** The first row of the 123 page: what each level uses most. */
function levelRow(level: Level): readonly Key[] {
  const basic = trig(false, false).slice(0, 3);
  switch (level) {
    case 'gcse': return [...basic, power('x', '3', 'x cubed', '3'), { face: '1/x', name: '1 over x', does: { kind: 'reciprocal' } }, TIMES, DELETE];
    case 'a-level': return [...basic, E, NATURAL_LOG, TIMES, DELETE];
    case 'further': return [...basic, R, THETA, TIMES, DELETE];
    default: {
      const unreachable: never = level;
      return unreachable;
    }
  }
}

/** The rows of keys for one page: seven places across at most, so that each key is at least 40 px on a 320 px screen. */
export function keypadRows({ page, level, isHyperbolic }: KeypadView): readonly (readonly Key[])[] {
  switch (page) {
    case 'numbers': return [
      levelRow(level),
      [X, Y, digit('7'), digit('8'), digit('9'), typed('/', 'divide'), power('x', '2', 'x squared', '2')],
      [OPEN, CLOSE, digit('4'), digit('5'), digit('6'), typed('\u2212', 'minus', '-'), power('x', 'n', 'to the power of', '')],
      [PI, EQUALS, digit('1'), digit('2'), digit('3'), typed('+', 'plus'), SQUARE_ROOT],
      [TO_FUNCTIONS, TO_LETTERS, digit('0'), digit('.', 'point'), LEFT, RIGHT, DONE],
    ];
    case 'functions': return [
      [...trig(isHyperbolic, false).slice(0, 3), NATURAL_LOG, around('log', 'log to base 10', 'log('), DELETE],
      [...trig(isHyperbolic, true).slice(0, 3), around('log\u2082', 'log to base 2', 'log_2('), { face: 'log\u2099', name: 'log to a base you choose', does: { kind: 'function', before: 'log_(', between: ')(', after: ')' } }, around('e', 'e to the power of', 'e^(', ')', { raised: 'x' })],
      [...trig(isHyperbolic, false).slice(3), SQUARE_ROOT, around('\u221b', 'cube root', '\u221b('), MODULUS],
      [...trig(isHyperbolic, true).slice(3), X, OPEN, CLOSE],
      [TO_NUMBERS, TO_LETTERS, command('hyp', 'hyperbolic functions', 'hyperbolic'), LEFT, RIGHT, DONE],
    ];
    case 'letters': return [
      [...['a', 'b', 'c', 'd', 'h', 'k'].map((letter) => typed(letter, letter)), DELETE],
      [...['m', 'n', 'p', 'q', 't'].map((letter) => typed(letter, letter)), R, THETA],
      [E, around('f(', 'f of', 'f('), around('g(', 'g of', 'g('), { face: 'f\u2032', name: 'prime', does: { kind: 'prime' } }, typed(',', 'comma'), OPEN, CLOSE],
      [typed('<', 'less than'), typed('>', 'greater than'), typed('\u2264', 'at most'), typed('\u2265', 'at least'), EQUALS, typed('for', 'for', ' for ', { span: 2 })],
      [TO_NUMBERS, TO_FUNCTIONS, X, Y, LEFT, RIGHT, DONE],
    ];
    default: {
      const unreachable: never = page;
      return unreachable;
    }
  }
}

// ---------- The keys on the page ----------

/** Whether a finger put on this could be starting a scroll: then it types only if it turns out to be a tap. */
function canScroll(from: HTMLElement): boolean {
  for (let at: HTMLElement | null = from.parentElement; at !== null; at = at.parentElement) {
    const isRoot = at === document.documentElement;
    if (at.scrollHeight > at.clientHeight + 1 && (isRoot || /auto|scroll/.test(getComputedStyle(at).overflowY)) && getComputedStyle(at).overflowY !== 'hidden') return true;
  }
  return false;
}

/** A held delete key waits this long, then deletes this often. */
const REPEAT_AFTER_MS = 450;
const REPEAT_EVERY_MS = 80;

export interface KeypadOptions {
  readonly box: HTMLInputElement;
  /** Where the button that swaps keyboards goes: beside the box. */
  readonly boxRow: HTMLElement;
  /** True while the box holds one of the app's own equations, which a first key replaces (spec 4.2). */
  readonly isOwnEquation: () => boolean;
  readonly onDone: () => void;
  /** The longest line there is room for, and what to say when a key would pass it. */
  readonly mostCharacters: number;
  readonly onTooLong: () => void;
  /** The phone's keyboard was asked for, or put away again. */
  readonly onSwap: () => void;
}

export interface Keypad {
  readonly root: HTMLElement;
  readonly swap: HTMLButtonElement;
  readonly usesPhoneKeyboard: boolean;
  /** Shows the keys, on their first page. */
  open(level: Level): void;
  close(): void;
  setLevel(level: Level): void;
}

/** A press on a key must not take the focus, or the cursor, away from the box. iPhones need the mouse event too. */
function keepFocus(target: HTMLElement): void {
  for (const kind of ['pointerdown', 'mousedown'] as const) target.addEventListener(kind, (event) => event.preventDefault());
}

/** A small keyboard: the key to the phone's own. */
const keyboardPicture = (): SVGSVGElement => svgElement('svg', { viewBox: '0 0 28 20', 'aria-hidden': 'true' }, [
  svgElement('rect', { x: 1, y: 2, width: 26, height: 16, rx: 3 }),
  svgElement('path', { d: 'M6 7h0M11 7h0M16 7h0M21 7h0M6 11h0M11 11h0M16 11h0M21 11h0M9 14.5h10' }),
]);

export function createKeypad({ box, boxRow, isOwnEquation, onDone, onSwap, mostCharacters, onTooLong }: KeypadOptions): Keypad {
  const root = element('div', { class: 'keypad', role: 'group', 'aria-label': 'Maths keys' });
  let view: KeypadView = { page: 'numbers', level: 'a-level', isHyperbolic: false };
  let isOpen = false;
  let usesPhoneKeyboard = false;
  let widthOf: ((text: string) => number) | null = null;
  root.hidden = true;
  keepFocus(root);

  /** Scrolls the box so that the cursor can be seen, which a browser does not always do for text it was not typing. */
  function showCursor(): void {
    const style = getComputedStyle(box);
    widthOf ??= measurer(parseFloat(style.fontSize), style.fontFamily);
    const cursorPx = widthOf(box.value.slice(0, box.selectionEnd ?? box.value.length));
    const roomPx = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    if (cursorPx - box.scrollLeft > roomPx) box.scrollLeft = cursorPx - roomPx;
    else if (cursorPx < box.scrollLeft) box.scrollLeft = Math.max(0, cursorPx - roomPx / 2);
  }

  const shownState = (): TextState => ({ text: box.value, start: box.selectionStart ?? box.value.length, end: box.selectionEnd ?? box.value.length });

  /** What the last key left, if it mended a name. Only the very next keypad key may part it again (spec 4.3). */
  let mended: TextState | null = null;
  const forgetMend = (): void => {
    mended = null;
  };
  // So it is forgotten at anything else: a press or a key stroke elsewhere, leaving the box, closing the keys, and a
  // text or cursor that is no longer what the key left. The keypad's own writing is heard of late, and changes neither.
  for (const kind of ['pointerdown', 'keydown'] as const) {
    document.addEventListener(kind, (event) => {
      if (!(event.target instanceof Node && root.contains(event.target))) forgetMend();
    }, { capture: true });
  }
  box.addEventListener('blur', forgetMend);
  document.addEventListener('selectionchange', () => {
    if (mended !== null && !isUnchanged(mended, shownState())) forgetMend();
  }, { capture: true });

  /** Puts the key's work in the box, and tells the box as typing would, so that everything else follows as usual. */
  function apply(edit: KeyEdit): void {
    const shown = shownState();
    const state = mended !== null && isUnchanged(mended, shown) ? mended : shown;
    const isAllSelected = state.start === 0 && state.end === state.text.length && state.text !== '';
    const isReplacingOwn = isAllSelected && edit.kind !== 'left' && edit.kind !== 'right' && isOwnEquation();
    const next = pressKey(isReplacingOwn && edit.kind !== 'delete' ? { text: '', start: 0, end: 0 } : state, edit);
    // A key that would pass the limit types nothing, so that nothing already there is cut off.
    if (next.text.length > mostCharacters && next.text.length > state.text.length) return onTooLong();
    mended = next.isMended === true ? next : null;
    const isChanged = next.text !== box.value;
    if (isChanged) box.value = next.text;
    box.setSelectionRange(next.start, next.end);
    if (isChanged) box.dispatchEvent(new Event('input', { bubbles: true }));
    showCursor();
  }

  function run(which: KeyCommand): void {
    // A finger still on a key has its letter typed before that key goes.
    typeWaiting();
    if (which === 'done') return onDone();
    if (which !== 'hyperbolic') pageBefore = view.page;
    view = which === 'hyperbolic' ? { ...view, isHyperbolic: !view.isHyperbolic } : { ...view, page: which, isHyperbolic: false };
    draw();
  }

  /**
   * True once a press has typed, so that the click it ends with does not type again. It is one for all the keys: what
   * a key types can move them, and then the click lands on a neighbour of the key that was pressed.
   */
  let hasPressTyped = false;
  /**
   * The fingers' keys that type when they lift, in the order they landed, because what is round the keys scrolls and a
   * finger may be starting to. A finger that lifts types those that landed before it too, so the letters stay in order.
   */
  let waiting: { readonly pointer: number; readonly type: () => void }[] = [];
  const typeWaiting = (count = waiting.length): void => {
    for (const press of waiting.splice(0, count)) press.type();
  };
  const forget = (pointer: number): void => {
    waiting = waiting.filter((press) => press.pointer !== pointer);
  };
  root.addEventListener('pointerdown', (event) => {
    if (event.isPrimary) hasPressTyped = false;
  }, { capture: true });
  // The browser has taken the fingers to scroll or to zoom: none of them was typing.
  root.addEventListener('pointercancel', () => (waiting = []));

  function makeKey(key: Key): HTMLButtonElement {
    const does = key.does;
    let repeats: ReturnType<typeof setTimeout> | null = null;
    const act = (): void => {
      if (does.kind === 'command') run(does.command);
      else apply(does);
    };
    const stop = (): void => {
      if (repeats !== null) clearTimeout(repeats);
      repeats = null;
    };
    const again = (pointer: number): void => {
      // Held down, it is no scroll: what landed before it is typed, and its own press is not typed again.
      typeWaiting(waiting.findIndex((press) => press.pointer === pointer));
      forget(pointer);
      hasPressTyped = true;
      act();
      repeats = setTimeout(again, REPEAT_EVERY_MS, pointer);
    };
    const drawn: Children = key.raised === undefined ? [key.face] : [key.face, element('sup', {}, [key.raised])];
    const made = element('button', { type: 'button', class: `key${key.look === undefined ? '' : ` key-${key.look}`}${key.face.length + (key.raised === undefined ? 0 : 1) > 4 ? ' key-long' : ''}${key.span === 2 ? ' key-wide' : ''}`, 'aria-label': labelOf(key), 'data-key': key.name }, drawn);
    made.addEventListener('click', (event) => {
      // A click from a keyboard or a screen reader has no press before it: its detail is 0.
      const isDone = hasPressTyped && event.detail !== 0;
      hasPressTyped = false;
      if (!isDone) act();
    });
    if (does.kind === 'command' && does.command === 'hyperbolic') made.setAttribute('aria-pressed', String(view.isHyperbolic));
    made.addEventListener('pointerdown', (event) => {
      stop();
      if (event.button !== 0) return;
      // A finger or a pen types as it lands, so that a second thumb is heard before the first has lifted. A key that
      // changes the keypad waits for the click, or the click would land on whatever took its place.
      // Where something round the keys scrolls it types as it lifts instead, which a scroll never lets it do.
      if (event.pointerType !== 'mouse' && does.kind !== 'command') {
        const type = (): void => {
          hasPressTyped = true;
          act();
        };
        if (canScroll(made)) waiting.push({ pointer: event.pointerId, type });
        else type();
      }
      if (does.kind === 'delete') repeats = setTimeout(again, REPEAT_AFTER_MS, event.pointerId);
    });
    // A finger keeps the key it landed on, wherever it goes, so sliding off has to be noticed.
    made.addEventListener('pointermove', (event) => {
      const { left, right, top, bottom } = made.getBoundingClientRect();
      if (event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom) return;
      stop();
      // A small slide still ends in a click, which must not type what the slide took back.
      if (waiting.some((press) => press.pointer === event.pointerId)) hasPressTyped = true;
      forget(event.pointerId);
    });
    made.addEventListener('pointerup', (event) => typeWaiting(waiting.findIndex((press) => press.pointer === event.pointerId) + 1));
    for (const end of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture', 'blur']) made.addEventListener(end, stop);
    // A long press on a phone must not bring up a menu.
    made.addEventListener('contextmenu', (event) => event.preventDefault());
    return made;
  }

  /** The keys of the page shown before this one, which a keyboard goes back to. */
  let pageBefore: KeypadPage = 'numbers';

  function draw(): void {
    const focused = document.activeElement;
    const held = focused instanceof HTMLElement && root.contains(focused) ? focused.getAttribute('data-key') : null;
    const rows = keypadRows(view);
    root.style.setProperty('--columns', String((rows[0] ?? []).reduce((total, key) => total + (key.span ?? 1), 0)));
    root.replaceChildren(...rows.flat().map(makeKey));
    if (held === null) return;
    // A keyboard stays on the same key, or after a change of page on the key that goes back.
    const again = root.querySelector(`[data-key="${held}"]`) ?? root.querySelector(`[data-key="${pageBefore}"]`);
    if (again instanceof HTMLElement) again.focus();
  }

  const swap = button('', () => {
    usesPhoneKeyboard = !usesPhoneKeyboard;
    showSwap();
    onSwap();
  }, { class: 'swap-keyboard' });
  keepFocus(swap);
  swap.hidden = true;
  boxRow.append(swap);

  function showSwap(): void {
    swap.replaceChildren(usesPhoneKeyboard ? '\u221ax' : keyboardPicture());
    swap.setAttribute('aria-label', usesPhoneKeyboard ? 'Use the maths keys' : 'Use the phone keyboard');
    if (usesPhoneKeyboard) box.removeAttribute('inputmode');
    else box.setAttribute('inputmode', 'none');
    setHidden(root, !isOpen || usesPhoneKeyboard);
  }

  return {
    root,
    swap,
    get usesPhoneKeyboard() {
      return usesPhoneKeyboard;
    },
    open(level) {
      isOpen = true;
      usesPhoneKeyboard = false;
      view = { page: 'numbers', level, isHyperbolic: false };
      draw();
      showSwap();
      setHidden(swap, false);
    },
    close() {
      forgetMend();
      isOpen = false;
      usesPhoneKeyboard = false;
      showSwap();
      setHidden(swap, true);
    },
    setLevel(level) {
      if (!isOpen || level === view.level) return;
      view = { ...view, level };
      draw();
    },
  };
}
