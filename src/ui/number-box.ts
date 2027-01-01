// A box for one number. It says a typed number back as it was typed, and any other number as exactly as it can, with
// "\u2248" when it had to be rounded (spec 3, opening).
import { constantValue } from '../core/parse.ts';
import { element, type Attributes } from '../draw/element.ts';
import { APPROXIMATELY, MINUS_SIGN, shown, writeTyped } from '../draw/numbers.ts';

export interface NumberBox {
  readonly input: HTMLInputElement;
  /** Shows a number, or nothing for null. A box being typed in is left alone. */
  show(value: number | null): void;
  /** Puts back what it last showed, even while it has the focus: for something typed that was not taken. */
  putBack(): void;
}

const inFull = (value: number): string => String(value).replace('-', MINUS_SIGN);

/** take is given the number, null for an empty box, or 'unreadable'. */
export function createNumberBox(attributes: Attributes, take: (value: number | null | 'unreadable') => void): NumberBox {
  const input = element('input', { type: 'text', autocomplete: 'off', ...attributes });
  let current: number | null = null;
  let typed: { readonly text: string; readonly value: number } | null = null;

  const wordsFor = (value: number | null): string => {
    if (value === null) return '';
    return typed?.value === value ? typed.text : shown(writeTyped(value));
  };

  input.addEventListener('focus', () => {
    // A rounded number is no use to edit.
    if (current !== null && input.value.startsWith(APPROXIMATELY)) input.value = inFull(current);
  });
  input.addEventListener('blur', () => {
    if (current !== null && input.value === inFull(current)) input.value = wordsFor(current);
  });
  input.addEventListener('change', () => {
    const text = input.value.trim();
    const value = text === '' ? null : constantValue(text);
    if (value !== null) typed = { text, value };
    take(value === null && text !== '' ? 'unreadable' : value);
  });

  return {
    input,
    show(value) {
      current = value;
      if (document.activeElement !== input) input.value = wordsFor(value);
    },
    putBack() {
      typed = null;
      input.value = wordsFor(current);
    },
  };
}
