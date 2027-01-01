// The Menu button and what drops down from it.
import { element } from '../draw/element.ts';
import { button } from './dom.ts';

/** Something the app does, or a link to somewhere else. */
export type MenuItem = MenuCommand | { readonly link: HTMLAnchorElement };

export interface MenuCommand {
  readonly name: string;
  readonly run: () => void;
  /** Only where the buttons on the graph have no room for it. */
  readonly isNarrowOnly?: boolean;
}

export interface Menu {
  readonly root: HTMLElement;
  close(): void;
}

/** From the button to the list, and from the list to the edge of the screen. */
const GAP_PX = 4;
const EDGE_PX = 8;

export function createMenu(items: readonly MenuItem[]): Menu {
  const list = element('ul', { class: 'menu-list card', id: 'menu-list' });
  const toggle = button('Menu', () => setOpen(list.hidden === true), { 'aria-expanded': 'false', 'aria-controls': 'menu-list' });
  const root = element('div', { class: 'menu' }, [toggle, list]);
  list.hidden = true;

  /** Under the button and as tall as the screen allows, over whatever is there: the graph would cut it off. */
  function place(): void {
    if (list.hidden === true) return;
    const { bottom, right } = toggle.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    const topPx = Math.max(EDGE_PX, bottom + GAP_PX);
    list.style.top = `${topPx}px`;
    list.style.maxHeight = `${clientHeight - topPx - EDGE_PX}px`;
    list.style.right = `${Math.max(EDGE_PX, Math.min(clientWidth - right, clientWidth - EDGE_PX - list.offsetWidth))}px`;
  }

  function setOpen(isOpen: boolean): void {
    list.hidden = !isOpen;
    toggle.setAttribute('aria-expanded', String(isOpen));
    place();
  }
  addEventListener('scroll', place, { passive: true });
  addEventListener('resize', place);

  /** Any item, once chosen, puts the list away and leaves the focus on the Menu button. */
  function putAway(): void {
    setOpen(false);
    toggle.focus();
  }

  function entryFor(item: MenuItem): HTMLLIElement {
    if ('link' in item) {
      item.link.addEventListener('click', putAway);
      return element('li', {}, [item.link]);
    }
    return element('li', item.isNarrowOnly === true ? { class: 'narrow-only' } : {}, [
      button(item.name, () => {
        putAway();
        item.run();
      }),
    ]);
  }

  list.append(...items.map(entryFor));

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
