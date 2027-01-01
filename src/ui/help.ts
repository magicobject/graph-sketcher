// How to type maths, the keys and the commands (spec 3, C1), opened with "?" or from the menu.
import { element } from '../draw/element.ts';
import { coursesLink } from './courses.ts';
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
/** The same, where the maths keys are what there is to type with. */
const MATHS_KEYS: readonly (readonly [string, string])[] = [
  ['Powers', 'x\u00b2 and x\u207f on the 123 page'],
  ['sin\u00b2x', 'sin, then x\u00b2, then x'],
  ['Fractions', '/ on the 123 page'],
  ['Roots', '\u221a on the 123 page'],
  ['\u03c0 and \u03b8', '\u03c0 on the 123 page, \u03b8 on the abc page'],
  ['Modulus', '|x| on the f(x) page'],
  ['Part of a curve', 'for, <, >, \u2264 and \u2265 on the abc page'],
  ['Slider', 'a, b and c on the abc page'],
  ['Finish', 'Done, which keeps the curve'],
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
  const isTouch = matchMedia('(pointer: coarse)').matches;
  const commandsTitle = isTouch ? 'Commands: tap the keyboard button beside the box first, type one and press Done' : 'Commands: type one in the equation box and press Enter';
  const root = element('dialog', { class: 'help', 'aria-label': 'Help' });
  root.append(
    element('div', { class: 'help-top' }, [element('h2', {}, ['Help']), button('Close', () => root.close(), { class: 'primary' })]),
    // This part scrolls, and takes the focus so that the arrow keys scroll it.
    element('div', { class: 'help-text', role: 'group', 'aria-label': 'Maths, keys and commands', tabindex: 0, autofocus: '' }, [
      isTouch ? table('Typing maths', ['Maths', 'Which key'], MATHS_KEYS, 'second') : table('Typing maths', ['Maths', 'What to type'], MATHS, 'second'),
      element('div', { class: 'keyboard-only' }, [table('Keys', ['Key', 'What it does'], KEYS)]),
      table(commandsTitle, ['Command', 'What it does'], COMMANDS),
      element('label', {}, [singleKeys, 'Single-key shortcuts ( / and ? )']),
      element('p', { class: 'help-courses' }, [coursesLink()]),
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
