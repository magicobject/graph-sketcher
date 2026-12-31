// Small things every part of the interface needs.
import { element, type Attributes, type Children } from '../draw/element.ts';

export function button(name: string, onPress: () => void, attributes: Attributes = {}, children: Children = [name]): HTMLButtonElement {
  const made = element('button', { type: 'button', ...attributes }, children);
  made.addEventListener('click', onPress);
  return made;
}

/** Puts new children in, and puts the focus back on the one that stands where the focused one stood. */
export function replaceKeepingFocus(container: Element, children: readonly Node[]): void {
  const focused = document.activeElement;
  const key = focused instanceof HTMLElement && container.contains(focused) ? focused.getAttribute('data-key') : null;
  container.replaceChildren(...children);
  if (key === null) return;
  const again = [...container.querySelectorAll('[data-key]')].find((candidate) => candidate.getAttribute('data-key') === key);
  if (again instanceof HTMLElement) again.focus();
}

export function setHidden(target: HTMLElement, isHidden: boolean): void {
  if (target.hidden !== isHidden) target.hidden = isHidden;
}

export function setText(target: Element, text: string): void {
  if (target.textContent !== text) target.textContent = text;
}

export const prefersLessMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
