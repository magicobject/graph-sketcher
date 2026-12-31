// The Menu button and what drops down from it.
import { element } from '../draw/element.ts';
import { button } from './dom.ts';

export interface MenuItem {
  readonly name: string;
  readonly run: () => void;
  /** Only where the buttons on the graph have no room for it. */
  readonly isNarrowOnly?: boolean;
}

export interface Menu {
  readonly root: HTMLElement;
  close(): void;
}

export function createMenu(items: readonly MenuItem[]): Menu {
  const list = element('ul', { class: 'menu-list card', id: 'menu-list' });
  const toggle = button('Menu', () => setOpen(list.hidden === true), { 'aria-expanded': 'false', 'aria-controls': 'menu-list' });
  const root = element('div', { class: 'menu' }, [toggle, list]);
  list.hidden = true;

  function setOpen(isOpen: boolean): void {
    list.hidden = !isOpen;
    toggle.setAttribute('aria-expanded', String(isOpen));
  }

  list.append(...items.map((item) => element('li', item.isNarrowOnly === true ? { class: 'narrow-only' } : {}, [
    button(item.name, () => {
      setOpen(false);
      toggle.focus();
      item.run();
    }),
  ])));

  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || list.hidden === true) return;
    event.stopPropagation();
    setOpen(false);
    toggle.focus();
  });
  document.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Node && !root.contains(event.target)) setOpen(false);
  });
  root.addEventListener('focusout', (event) => {
    if (event.relatedTarget instanceof Node && !root.contains(event.relatedTarget)) setOpen(false);
  });

  return { root, close: () => setOpen(false) };
}
