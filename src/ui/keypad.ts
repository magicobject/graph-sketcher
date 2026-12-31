// The maths keypad (spec 4.3): three pages of keys that type into the equation box. The first half of this file says
// what each key does to the text, with no page needed; the second half is the keys themselves.
import { element, svgElement, type Children } from '../draw/element.ts';
import type { Level } from '../core/types.ts';
import { button, setHidden } from './dom.ts';
import { measurer } from './graph-view.ts';

/** The text in the box, and what is selected in it. */
export interface TextState {
  readonly text: string;
  readonly start: number;
  readonly end: number;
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

/** The openings a function key puts in, longest first, so that "sinh(" is not taken for "h(". */
const FUNCTION_OPENINGS: readonly string[] = [
  ...['sin', 'cos', 'tan', 'sec', 'cosec', 'cot'].flatMap((name) => [`${name}(`, `${name}^-1(`, `${name}h(`, `${name}h^-1(`]),
  'ln(', 'log(', 'log_2(', 'log_(', 'e^(', '\u221a(', '\u221b(', 'sqrt(', 'cbrt(', 'abs(', 'exp(', 'f(', 'g(',
].sort((a, b) => b.length - a.length);

const barsIn = (text: string): number => text.split('|').length - 1;

/** Whether what stands before the cursor is something a power can go on. */
function endsWithValue(before: string): boolean {
  const text = before.trimEnd();
  if (/(^|[^a-z])for$/i.test(text)) return false;
  // A bar closes a modulus if it is the second of its pair.
  if (text.endsWith('|')) return barsIn(text) % 2 === 0;
  return /[0-9a-z)\]\u03c0\u03b8'\u00b2\u00b3]$/i.test(text);
}

const replaced = ({ text, start, end }: TextState, put: string, cursorAt = put.length): TextState =>
  ({ text: text.slice(0, start) + put + text.slice(end), start: start + cursorAt, end: start + cursorAt });

function deleted(state: TextState): TextState {
  const { text, start, end } = state;
  if (start !== end) return replaced(state, '');
  const before = text.slice(0, start);
  const after = text.slice(start);
  const opening = /[fg]'+\($/.exec(before)?.[0] ?? FUNCTION_OPENINGS.find((found) => before.endsWith(found));
  // The empty brackets of a function, and the function, go together.
  if (opening !== undefined && after.startsWith(')')) {
    const emptied = opening === 'log_(' && after.startsWith(')()') ? 3 : 1;
    return replaced({ text, start: start - opening.length, end: start + emptied }, '');
  }
  if (before.endsWith('|') && after.startsWith('|') && barsIn(before) % 2 === 1) return replaced({ text, start: start - 1, end: start + 1 }, '');
  return start === 0 ? state : replaced({ text, start: start - 1, end: start }, '');
}

/** The text after a key, as a new value: nothing here touches the page. */
export function pressKey(state: TextState, edit: KeyEdit): TextState {
  const { text, start, end } = state;
  const selected = text.slice(start, end);
  /** What a function or a power can take in: not a whole equation. */
  const inside = RELATION.test(selected) ? '' : selected;
  const before = text.slice(0, start);
  switch (edit.kind) {
    case 'insert': return replaced(state, edit.text);
    case 'function': {
      // A space after a letter: "a" then the sin key must not read as "asin", the inverse.
      const opening = /[a-z]$/i.test(before) && /^[a-z]/i.test(edit.before) ? ` ${edit.before}` : edit.before;
      if (edit.between !== undefined) return replaced(state, opening + edit.between + inside + edit.after, opening.length);
      const put = opening + inside + edit.after;
      return replaced(state, put, inside === '' ? opening.length : put.length);
    }
    case 'power': {
      const tail = `^${edit.exponent}`;
      if (inside !== '') return replaced(state, `${ONE_THING.test(inside) ? inside : `(${inside})`}${tail}`);
      // With nothing to raise, the x comes too.
      return replaced(state, selected === '' && endsWithValue(before) ? tail : `x${tail}`);
    }
    case 'reciprocal': {
      if (inside !== '') return replaced(state, `1/${ONE_THING.test(inside) ? inside : `(${inside})`}`);
      return replaced(state, selected === '' && endsWithValue(before) ? '\u00d71/x' : '1/x');
    }
    case 'prime': {
      // Straight after the f( key, the mark belongs before the bracket.
      if (start !== end || !/[fg]'*\($/.test(before)) return replaced(state, "'");
      return { text: `${before.slice(0, -1)}'(${text.slice(end)}`, start: start + 1, end: end + 1 };
    }
    case 'delete': return deleted(state);
    case 'left': {
      const at = start === end ? Math.max(0, start - 1) : start;
      return { text, start: at, end: at };
    }
    case 'right': {
      const at = start === end ? Math.min(text.length, end + 1) : end;
      return { text, start: at, end: at };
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

/** The first row of the 123 page: what each level uses most. */
function levelRow(level: Level): readonly Key[] {
  const basic = trig(false, false).slice(0, 3);
  switch (level) {
    case 'gcse': return [...basic, power('x', '3', 'x cubed', '3'), { face: '1/x', name: '1 over x', does: { kind: 'reciprocal' } }, { ...DELETE, span: 2 }];
    case 'a-level': return [...basic, E, NATURAL_LOG, MODULUS, DELETE];
    case 'further': return [...trig(true, false).slice(0, 3), R, THETA, { ...DELETE, span: 2 }];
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
      [E, around('f(', 'f of', 'f('), around('g(', 'g of', 'g('), { face: '\u2032', name: 'prime', does: { kind: 'prime' } }, typed(',', 'comma'), OPEN, CLOSE],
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

export function createKeypad({ box, boxRow, isOwnEquation, onDone, onSwap }: KeypadOptions): Keypad {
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

  /** Puts the key's work in the box, and tells the box as typing would, so that everything else follows as usual. */
  function apply(edit: KeyEdit): void {
    const state: TextState = { text: box.value, start: box.selectionStart ?? box.value.length, end: box.selectionEnd ?? box.value.length };
    const isAllSelected = state.start === 0 && state.end === state.text.length && state.text !== '';
    const isReplacingOwn = isAllSelected && edit.kind !== 'left' && edit.kind !== 'right' && isOwnEquation();
    const next = pressKey(isReplacingOwn && edit.kind !== 'delete' ? { text: '', start: 0, end: 0 } : state, edit);
    const isChanged = next.text !== box.value;
    if (isChanged) box.value = next.text;
    box.setSelectionRange(next.start, next.end);
    if (isChanged) box.dispatchEvent(new Event('input', { bubbles: true }));
    showCursor();
  }

  function run(which: KeyCommand): void {
    if (which === 'done') return onDone();
    view = which === 'hyperbolic' ? { ...view, isHyperbolic: !view.isHyperbolic } : { ...view, page: which, isHyperbolic: false };
    draw();
  }

  function makeKey(key: Key): HTMLButtonElement {
    const does = key.does;
    let repeats: ReturnType<typeof setTimeout> | null = null;
    let hasRepeated = false;
    const stop = (): void => {
      if (repeats !== null) clearTimeout(repeats);
      repeats = null;
    };
    // What is drawn is for the eye; a screen reader hears the key's name, such as "sine" for sin.
    const drawn: Children = key.raised === undefined ? [key.face] : [key.face, element('sup', {}, [key.raised])];
    const content: Children = [element('span', { class: 'key-face', 'aria-hidden': 'true' }, drawn), element('span', { class: 'visually-hidden' }, [key.name])];
    const made = button('', () => {
      // The click that ends a long press has had its work done already.
      if (hasRepeated) hasRepeated = false;
      else if (does.kind === 'command') run(does.command);
      else apply(does);
    }, { class: `key${key.look === undefined ? '' : ` key-${key.look}`}${key.face.length + (key.raised === undefined ? 0 : 1) > 4 ? ' key-long' : ''}${key.span === 2 ? ' key-wide' : ''}`, 'data-key': key.name }, content);
    if (does.kind === 'command' && does.command === 'hyperbolic') made.setAttribute('aria-pressed', String(view.isHyperbolic));
    if (does.kind === 'delete') {
      const again = (): void => {
        hasRepeated = true;
        apply(does);
        repeats = setTimeout(again, REPEAT_EVERY_MS);
      };
      made.addEventListener('pointerdown', () => {
        stop();
        hasRepeated = false;
        repeats = setTimeout(again, REPEAT_AFTER_MS);
      });
      for (const end of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) made.addEventListener(end, stop);
      // A long press on a phone must not bring up a menu.
      made.addEventListener('contextmenu', (event) => event.preventDefault());
    }
    return made;
  }

  function draw(): void {
    const focused = document.activeElement;
    const held = focused instanceof HTMLElement && root.contains(focused) ? focused.getAttribute('data-key') : null;
    const rows = keypadRows(view);
    root.style.setProperty('--columns', String((rows[0] ?? []).reduce((total, key) => total + (key.span ?? 1), 0)));
    root.replaceChildren(...rows.flat().map(makeKey));
    if (held === null) return;
    // A keyboard stays on the key that stands for the one it was on: the same name, or else the way back.
    const again = root.querySelector(`[data-key="${held}"]`) ?? root.querySelector('.key');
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
