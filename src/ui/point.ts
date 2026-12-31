// The point on the curve, typed rather than dragged (spec 4.6, X5): the same dot, for a keyboard or a screen reader.
import { element } from '../draw/element.ts';
import { traceLetter, traceReading } from '../draw/trace.ts';
import { button, setHidden, setText } from './dom.ts';
import type { Snapshot } from './model.ts';
import { createNumberBox } from './number-box.ts';
import type { Session } from './session.ts';

export interface PointBox {
  readonly root: HTMLElement;
  update(snapshot: Snapshot): void;
}

const SPOKEN_LETTERS = { x: 'x', y: 'y', '\u03b8': 'theta', t: 't' } as const;

export function createPointBox(session: Session): PointBox {
  const label = element('label', { for: 'point-at' }, ['Point on the curve: x =']);
  const reading = element('p', { class: 'point-reading' });
  const box = createNumberBox({ id: 'point-at', placeholder: 'type a number' }, (value) => {
    if (value === 'unreadable') setText(reading, 'Type a number, such as 2, -1.5 or pi/2.');
    else session.setScreen({ traceAt: value });
  });
  const clear = button('Remove point', () => {
    session.setScreen({ traceAt: null });
    box.show(null);
    box.input.focus();
  }, { class: 'quiet-button' });
  const root = element('div', { class: 'point' }, [label, element('div', { class: 'point-row' }, [box.input, clear]), reading]);
  let letterShown = '';

  function update({ state, screen, drawn, features, view }: Snapshot): void {
    const line = drawn[state.selectedLine];
    const letter = line === undefined ? null : traceLetter(line);
    setHidden(root, letter === null || state.sketchStyle);
    if (letter === null || line?.status !== 'ready') return;
    if (letter !== letterShown) {
      letterShown = letter;
      setText(label, `Point on the curve: ${letter} =`);
      // Not every screen reader has a name for "\u03b8".
      box.input.setAttribute('aria-label', `Point on the curve: ${SPOKEN_LETTERS[letter]} =`);
    }
    const at = screen.traceAt;
    const found = at === null ? null : traceReading(line, state.parameters, at, features.byLine[state.selectedLine]?.asymptotes);
    box.show(at);
    const isOutOfView = found !== null && (found.x < view.left || found.x > view.right || found.y < view.bottom || found.y > view.top);
    setHidden(clear, at === null);
    setText(reading, at === null ? '' : found === null ? 'The curve has no point there.' : isOutOfView ? `${found.words}. This point is out of view.` : found.words);
  }

  return { root, update };
}
