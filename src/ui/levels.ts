// The level (spec 4.2): a plain choice with six examples at a first visit, then a button.
import { EXAMPLES, LEVEL_NAMES } from '../app/levels.ts';
import { isFirstGraph } from '../app/state.ts';
import { LEVELS } from '../core/link.ts';
import { element } from '../draw/element.ts';
import { mathOfEquation } from '../draw/math.ts';
import { prepareLines } from '../draw/prepare.ts';
import { equationOf } from '../draw/words.ts';
import { button, replaceKeepingFocus, setHidden, setText } from './dom.ts';
import type { AppState } from '../core/types.ts';
import type { Snapshot } from './model.ts';
import type { Session } from './session.ts';

export interface Levels {
  /** "Level: A-level", at the top of the panel once a curve has been changed. */
  readonly toggle: HTMLButtonElement;
  /** The choice of level and its examples. */
  readonly root: HTMLElement;
  open(): void;
  update(snapshot: Snapshot): void;
}

/** True at a first visit, until a curve is changed, and again once everything has been cleared (spec 4.2). */
export const isChoosingLevel = (state: AppState): boolean => isFirstGraph(state) || state.lines.length === 0;

export function createLevels(session: Session, afterExample: () => void): Levels {
  let isOpen = false;
  let snapshot: Snapshot | null = null;
  const choices = LEVELS.map((level) => button(LEVEL_NAMES[level], () => {
    session.closeGroup();
    session.dispatch({ kind: 'set-level', level });
  }, { 'data-level': level }));
  const examples = element('ul', { class: 'examples', 'aria-label': 'Examples' });
  const root = element('div', { class: 'levels', id: 'levels' }, [
    element('div', { class: 'segmented level-choice', role: 'group', 'aria-label': 'Level' }, choices),
    element('p', { class: 'quiet examples-title' }, ['Or try one of these:']),
    examples,
  ]);
  const toggle = button('Level', () => {
    isOpen = !isOpen;
    if (snapshot !== null) update(snapshot);
  }, { class: 'level-toggle', 'aria-controls': 'levels' });

  const useExample = (text: string): void => {
    session.closeGroup();
    const { selectedLine, lines } = session.state;
    if (lines.length === 0) session.dispatch({ kind: 'add-line', text }, 'example');
    else session.dispatch({ kind: 'edit-line', line: selectedLine, text }, 'example');
    session.dispatch({ kind: 'set-window', window: null }, 'example');
    session.closeGroup();
    isOpen = false;
    afterExample();
  };

  function update(next: Snapshot): void {
    snapshot = next;
    const { level, angleUnit } = next.state;
    const isChoosing = isChoosingLevel(next.state);
    setHidden(toggle, isChoosing);
    setText(toggle, `Level: ${LEVEL_NAMES[level]}`);
    toggle.setAttribute('aria-expanded', String(isOpen));
    setHidden(root, !isChoosing && !isOpen);
    for (const choice of choices) choice.setAttribute('aria-pressed', String(choice.getAttribute('data-level') === level));
    const signature = `${level} ${angleUnit}`;
    if (examples.getAttribute('data-shown') === signature) return;
    examples.setAttribute('data-shown', signature);
    const prepared = prepareLines(EXAMPLES[level], angleUnit, {});
    replaceKeepingFocus(examples, EXAMPLES[level].map((text, index) => {
      const line = prepared[index];
      const equation = line?.status === 'ready' ? equationOf(line.statement) : null;
      const words = equation === null ? text : mathOfEquation(equation.math, equation.spoken);
      return element('li', {}, [button(text, () => useExample(text), { class: 'example', 'data-key': `example-${index}` }, [words])]);
    }));
  }

  return {
    toggle, root, update,
    open() {
      isOpen = true;
      if (snapshot !== null) update(snapshot);
      root.querySelector('button')?.focus();
    },
  };
}
