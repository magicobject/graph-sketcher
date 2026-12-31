// The list of commands and keys (spec 3, C1), opened with "?" or from the menu.
import { element } from '../draw/element.ts';
import { button } from './dom.ts';

export interface Help {
  readonly root: HTMLDialogElement;
  open(): void;
  readonly usesSingleKeys: boolean;
}

const COMMANDS: readonly (readonly [string, string])[] = [
  ['window -5 to 5', 'Show this part of the x-axis'],
  ['fit', 'Fit the graph to the curves'],
  ['clear', 'Remove everything (Undo brings it back)'],
];
const KEYS: readonly (readonly [string, string])[] = [
  ['/', 'Type in the equation box'],
  ['?', 'Show this list'],
  ['Ctrl+Z', 'Undo'],
  ['Ctrl+Y', 'Redo'],
  ['Arrows, on the graph', 'Move the graph'],
  ['+ and -, on the graph', 'Zoom in and out'],
  ['0, on the graph', 'Fit'],
  ['Arrows, on the point', 'Move along the curve. Shift for bigger steps'],
];

function table(title: string, heading: string, rows: readonly (readonly [string, string])[]): HTMLTableElement {
  return element('table', {}, [
    element('caption', {}, [title]),
    element('thead', { class: 'visually-hidden' }, [element('tr', {}, [element('th', { scope: 'col' }, [heading]), element('th', { scope: 'col' }, ['What it does'])])]),
    element('tbody', {}, rows.map(([what, does]) => element('tr', {}, [element('th', { scope: 'row' }, [element('kbd', {}, [what])]), element('td', {}, [does])]))),
  ]);
}

export function createHelp(): Help {
  const singleKeys = element('input', { type: 'checkbox' });
  singleKeys.checked = true;
  const root = element('dialog', { class: 'help', 'aria-label': 'Keys and commands' });
  root.append(
    element('h2', {}, ['Keys and commands']),
    table('Type a command in the equation box and press Enter', 'Command', COMMANDS),
    table('Keys', 'Key', KEYS),
    element('label', {}, [singleKeys, 'Single-key shortcuts ( / and ? )']),
    button('Close', () => root.close(), { class: 'primary' }),
  );
  return {
    root,
    open: () => {
      if (!root.open) root.showModal();
    },
    get usesSingleKeys() {
      return singleKeys.checked;
    },
  };
}
