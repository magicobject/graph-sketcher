// The list of curves (spec 3, E2 and E6): each set out as maths, chosen by tapping, with its colour and line style.
import { MAX_LINES } from '../core/link.ts';
import { element, svgElement } from '../draw/element.ts';
import { mathOfEquation } from '../draw/math.ts';
import type { PreparedLine } from '../draw/prepare.ts';
import { edgeOf } from '../draw/scene.ts';
import { equationOf, type Equation } from '../draw/words.ts';
import { button, replaceKeepingFocus, setHidden } from './dom.ts';
import type { Snapshot } from './model.ts';
import type { Session } from './session.ts';

export interface Curves {
  readonly root: HTMLElement;
  update(snapshot: Snapshot): void;
}

/** Maths wider than its row is written smaller, down to this share, and then as plain words that wrap. */
const SMALLEST_MATHS_SHARE = 0.75;

/** A short piece of the curve's line, so that the list and the printed page show its style as well as its colour. */
export function swatch(line: number, prepared: PreparedLine | undefined): SVGSVGElement {
  const edge = prepared?.status === 'ready' && prepared.drawable.kind === 'region' ? ` ${edgeOf(prepared.drawable.relation)}` : '';
  return svgElement('svg', { class: 'swatch', viewBox: '0 0 30 6', 'aria-hidden': 'true' }, [svgElement('path', { d: 'M1.5 3H28.5', class: `curve curve-${line + 1}${edge}` })]);
}

/** The equation as maths, and as it is typed for when the maths is too wide for the narrowest screens. */
function wordsOf({ math, spoken, plain }: Equation): readonly Node[] {
  const typed = element('span', { class: 'typed-equation' }, [element('span', { class: 'visually-hidden' }, [spoken]), element('span', { 'aria-hidden': 'true' }, [plain.replaceAll('-', '\u2212')])]);
  typed.hidden = true;
  return [mathOfEquation(math, spoken), typed];
}

/** Nothing scrolls inside a row: a box that scrolls would be one more stop for the Tab key. */
export function fitMaths(list: HTMLElement): void {
  for (const row of list.querySelectorAll('.choose, .peek-box, .as-read')) {
    const math = row.querySelector('math');
    const typed = row.querySelector('.typed-equation');
    if (!(math instanceof MathMLElement) || !(typed instanceof HTMLElement)) continue;
    typed.hidden = true;
    math.style.display = '';
    math.style.fontSize = '';
    const style = getComputedStyle(row);
    // The Peek box has its swatch beside the maths, not above or before it in the same text.
    const swatchBeside = row.matches('.peek-box') ? (row.querySelector('.swatch')?.getBoundingClientRect().width ?? 0) + parseFloat(style.columnGap || '0') : 0;
    const roomPx = row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - swatchBeside;
    const share = roomPx / math.getBoundingClientRect().width;
    if (share >= 1 || roomPx <= 0) continue;
    if (share >= SMALLEST_MATHS_SHARE) math.style.fontSize = `${parseFloat(getComputedStyle(math).fontSize) * share * 0.98}px`;
    else {
      math.style.display = 'none';
      typed.hidden = false;
    }
  }
}

export function createCurves(session: Session, focusBox: () => void, typeInBox: () => void): Curves {
  const list = element('ul', { class: 'curve-list', 'aria-label': 'Curves' });
  const add = button('Add a curve', () => {
    session.closeGroup();
    // An empty line already there is the place to type.
    const empty = session.state.lines.findIndex((line) => line.trim() === '');
    if (empty < 0) session.dispatch({ kind: 'add-line', text: '' });
    else session.dispatch({ kind: 'select-line', line: empty });
    typeInBox();
  }, { class: 'add-curve' }, ['+ Add a curve']);
  add.setAttribute('aria-label', 'Add a curve');
  const full = element('p', { class: 'quiet' }, [`That is the most curves I can draw: ${MAX_LINES}.`]);
  const root = element('div', { class: 'curves' }, [list, add, full]);
  let shown = '';
  new ResizeObserver(() => fitMaths(list)).observe(list);

  function update({ state, typed, drawn, screen }: Snapshot): void {
    const signature = JSON.stringify([state.lines, state.selectedLine, drawn.map((line) => line.status), [...screen.unreadableLines]]);
    setHidden(add, state.lines.length >= MAX_LINES);
    setHidden(full, state.lines.length < MAX_LINES);
    if (signature === shown) return;
    shown = signature;
    replaceKeepingFocus(list, state.lines.map((text, index) => {
      const line = drawn[index];
      const isSelected = index === state.selectedLine;
      const isMistaken = typed[index]?.status === 'problem' || screen.unreadableLines.has(index);
      const equation = line?.status === 'ready' ? equationOf(line.statement) : null;
      const name = screen.unreadableLines.has(index) ? 'A line in this link could not be read'
        : equation !== null ? equation.spoken : text.trim() === '' ? 'empty curve' : text;
      const words = equation === null
        ? [element('span', { class: 'quiet' }, [name === 'empty curve' ? 'New curve' : name])]
        // The line has a mistake in it: this is the last equation that could be read.
        : [...(isMistaken ? [element('span', { class: 'quiet still-showing' }, ['still showing '])] : []), ...wordsOf(equation)];
      const choose = button('', () => {
        session.closeGroup();
        session.dispatch({ kind: 'select-line', line: index });
      }, { class: 'choose', 'aria-pressed': String(isSelected), 'data-key': `choose-${index}` }, [
        // First, because it floats at the right of the first line.
        element('span', { class: 'tick-mark', 'aria-hidden': 'true' }, [isSelected ? '\u2713' : '']),
        // Named by its own words, not a label, so what is seen is in the name.
        element('span', { class: 'visually-hidden' }, ['Select']), swatch(index, line), ...words,
      ]);
      const remove = button('\u00d7', () => {
        session.closeGroup();
        session.dispatch({ kind: 'remove-line', line: index });
        focusBox();
      }, { class: 'remove', 'aria-label': `Remove ${name}`, 'data-key': `remove-${index}` });
      return element('li', { class: `curve-row curve-${index + 1}${isSelected ? ' selected' : ''}` }, [choose, remove]);
    }));
    fitMaths(list);
  }

  return { root, update };
}
