// How to type maths, the keys and the commands (spec 3, C1), opened with "?" or from the menu.
import { element } from '../draw/element.ts';
import { button } from './dom.ts';

export interface Help {
  readonly root: HTMLDialogElement;
  open(): void;
  readonly usesSingleKeys: boolean;
}

const MATHS: readonly (readonly [string, string])[] = [
  ['Powers', 'x^2'],
  ['Fractions', '1/(x - 1)'],
  ['Roots', 'sqrt(x)'],
  ['\u03c0 and \u03b8', 'pi, theta'],
  ['Modulus', '|x|'],
  ['Part of a curve', 'x^2 for 0 <= x < 3'],
  ['Slider', 'y = ax + b'],
];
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

function table(title: string, headings: readonly [string, string], rows: readonly (readonly [string, string])[], typed: 'first' | 'second' = 'first'): HTMLTableElement {
  const cell = (words: string, isTyped: boolean): HTMLElement | string => (isTyped ? element('kbd', {}, [words]) : words);
  return element('table', {}, [
    element('caption', {}, [title]),
    element('thead', { class: 'visually-hidden' }, [element('tr', {}, headings.map((heading) => element('th', { scope: 'col' }, [heading])))]),
    element('tbody', {}, rows.map(([what, does]) => element('tr', {}, [element('th', { scope: 'row' }, [cell(what, typed === 'first')]), element('td', {}, [cell(does, typed === 'second')])]))),
  ]);
}

export function createHelp(): Help {
  const singleKeys = element('input', { type: 'checkbox' });
  singleKeys.checked = true;
  const root = element('dialog', { class: 'help', 'aria-label': 'Help' });
  root.append(
    element('div', { class: 'help-top' }, [element('h2', {}, ['Help']), button('Close', () => root.close(), { class: 'primary' })]),
    // This part scrolls, and takes the focus so that the arrow keys scroll it.
    element('div', { class: 'help-text', role: 'group', 'aria-label': 'Maths, keys and commands', tabindex: 0, autofocus: '' }, [
      table('Typing maths', ['Maths', 'What to type'], MATHS, 'second'),
      element('div', { class: 'keyboard-only' }, [table('Keys', ['Key', 'What it does'], KEYS)]),
      table('Commands: type one in the equation box and press Enter', ['Command', 'What it does'], COMMANDS),
      element('label', {}, [singleKeys, 'Single-key shortcuts ( / and ? )']),
    ]),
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
