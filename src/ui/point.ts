// The point on the curve, typed rather than dragged (spec 4.6, X5): the same dot, for a keyboard or a screen reader.
import { constantValue } from '../core/parse.ts';
import { element } from '../draw/element.ts';
import { traceLetter, traceReading } from '../draw/trace.ts';
import { button, setHidden, setText } from './dom.ts';
import type { Snapshot } from './model.ts';
import type { Session } from './session.ts';

export interface PointBox {
  readonly root: HTMLElement;
  update(snapshot: Snapshot): void;
}

const LETTER_NAMES = { x: 'x', y: 'y', '\u03b8': 'theta', t: 't' } as const;

export function createPointBox(session: Session): PointBox {
  const label = element('label', { for: 'point-at' }, ['Point on the curve: x =']);
  const box = element('input', { type: 'text', id: 'point-at', autocomplete: 'off', placeholder: 'type a number' });
  const reading = element('p', { class: 'point-reading' });
  const clear = button('Remove point', () => {
    box.value = '';
    session.setScreen({ traceAt: null });
    box.focus();
  }, { class: 'quiet-button' });
  const root = element('div', { class: 'point' }, [label, element('div', { class: 'point-row' }, [box, clear]), reading]);
  let letterShown = '';

  box.addEventListener('change', () => {
    const value = box.value.trim() === '' ? null : constantValue(box.value);
    if (value === null && box.value.trim() !== '') {
      setText(reading, 'Type a number, such as 2, -1.5 or pi/2.');
      return;
    }
    session.setScreen({ traceAt: value });
  });

  function update({ state, screen, drawn, features }: Snapshot): void {
    const line = drawn[state.selectedLine];
    const letter = line === undefined ? null : traceLetter(line);
    setHidden(root, letter === null || state.sketchStyle);
    if (letter === null || line?.status !== 'ready') return;
    if (letter !== letterShown) {
      letterShown = letter;
      setText(label, `Point on the curve: ${LETTER_NAMES[letter]} =`);
    }
    const at = screen.traceAt;
    const found = at === null ? null : traceReading(line, state.parameters, at, features.byLine[state.selectedLine]?.asymptotes);
    if (document.activeElement !== box) box.value = at === null ? '' : String(Number(at.toPrecision(6)));
    setHidden(clear, at === null);
    setText(reading, at === null ? '' : found === null ? 'The curve has no point there.' : found.words);
  }

  return { root, update };
}
