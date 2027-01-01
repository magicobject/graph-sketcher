// A box for one number. It says a typed number back as it was typed, and any other number as exactly as it can, with
// "\u2248" when it had to be rounded (spec 3, opening).
import { constantValue } from '../core/parse.ts';
import { element, type Attributes } from '../draw/element.ts';
import { APPROXIMATELY, MINUS_SIGN, shown, writeTyped } from '../draw/numbers.ts';

export interface NumberBox {
  readonly input: HTMLInputElement;
  /** Shows a number, or nothing for null. Only a box with something typed and not yet entered is left alone. */
  show(value: number | null): void;
  /** Puts back what it last showed: for something typed that was not taken. */
  putBack(): void;
}

const inFull = (value: number): string => String(value).replace('-', MINUS_SIGN);

/** take is given the number, null for an empty box, or 'unreadable'. */
export function createNumberBox(attributes: Attributes, take: (value: number | null | 'unreadable') => void): NumberBox {
  const input = element('input', { type: 'text', autocomplete: 'off', ...attributes });
  let current: number | null = null;
  let typed: { readonly text: string; readonly value: number } | null = null;

  /** "typed": not entered yet. "unreadable": entered but not a number, and left to be put right. */
  let pending: 'nothing' | 'typed' | 'unreadable' = 'nothing';
  const hasFocus = (): boolean => document.activeElement === input;

  /** The style sheet may widen a box to hold what is in it. */
  const measure = (): void => input.style.setProperty('--characters', String(input.value.length));

  /** Writing what is there already would move the caret of someone who is only looking, so that is not done. */
  function write(words: string): void {
    pending = 'nothing';
    if (input.value === words) return;
    // All of it chosen, ready to be typed over, stays chosen.
    const isAllChosen = hasFocus() && input.value !== '' && input.selectionStart === 0 && input.selectionEnd === input.value.length;
    input.value = words;
    if (isAllChosen) input.select();
    measure();
  }

  const wordsFor = (value: number | null): string => {
    if (value === null) return '';
    return typed?.value === value ? typed.text : shown(writeTyped(value));
  };

  /** A rounded number is no use to edit, so a box with the focus has it in full. */
  const wordsToShow = (value: number | null): string => {
    const words = wordsFor(value);
    return value !== null && hasFocus() && words.startsWith(APPROXIMATELY) ? inFull(value) : words;
  };

  input.addEventListener('focus', () => {
    // Only a rounded number is written again. Anything else stays: the page may not yet have shown what was just entered.
    if (pending === 'nothing' && current !== null && input.value.startsWith(APPROXIMATELY)) write(inFull(current));
  });
  input.addEventListener('blur', () => {
    // The window losing the focus is not leaving the box: what is half typed stays.
    if (hasFocus()) return;
    // Typed and then taken back, which is no change to enter, or a number that was shown in full.
    if (pending === 'typed' || (current !== null && input.value === inFull(current))) write(wordsFor(current));
    pending = 'nothing';
  });
  input.addEventListener('input', () => {
    pending = 'typed';
    measure();
  });
  input.addEventListener('keyup', (event) => {
    // Enter on what was typed and taken back is no change, so nothing else says that it has been entered.
    if (event.key === 'Enter' && pending === 'typed') write(wordsToShow(current));
  });
  input.addEventListener('change', () => {
    const text = input.value.trim();
    const value = text === '' ? null : constantValue(text);
    if (value !== null) typed = { text, value };
    pending = value === null && text !== '' ? 'unreadable' : 'nothing';
    take(value === null && text !== '' ? 'unreadable' : value);
  });

  return {
    input,
    show(value) {
      current = value;
      // A box taken off the page while being typed in may not hear that it has lost the focus.
      if (pending === 'nothing' || !hasFocus()) write(wordsToShow(value));
    },
    putBack() {
      typed = null;
      write(wordsToShow(current));
    },
  };
}
