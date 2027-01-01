// A slider for each letter in the curves (spec 3, E7), from -5 to 5 unless the ends are changed, with a play button.
import { PARAMETER_NAMES, type ParameterName } from '../core/types.ts';
import { element } from '../draw/element.ts';
import { shown, writeTyped } from '../draw/numbers.ts';
import { button, prefersLessMotion, setHidden, setText } from './dom.ts';
import type { Snapshot } from './model.ts';
import { createNumberBox, type NumberBox } from './number-box.ts';
import type { Session } from './session.ts';

const DEFAULT_RANGE = { from: -5, to: 5 } as const;
/** A full run of a playing slider, and the steps it takes; fewer and slower when motion is to be reduced. */
const PLAY_STEPS = 100;
const PLAY_EVERY_MS = 60;
const STILL_STEPS = 10;
const STILL_EVERY_MS = 800;

/** What the sliders are for, naming each letter: "a, b and c". */
function whatSlidersAreFor(names: readonly ParameterName[]): string {
  if (names.length === 1) return `${names[0] ?? ''} can be any number. Drag the slider to change it.`;
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''} can be any numbers. Drag a slider to change one.`;
}

export interface Sliders {
  readonly root: HTMLElement;
  update(snapshot: Snapshot): void;
}

interface Row {
  readonly root: HTMLElement;
  readonly range: HTMLInputElement;
  readonly value: NumberBox;
  readonly from: NumberBox;
  readonly to: NumberBox;
  readonly play: HTMLButtonElement;
}

/** A step that gives short numbers: about a hundredth of the range. */
function stepFor(width: number): number {
  const power = 10 ** Math.floor(Math.log10(width / PLAY_STEPS));
  return ([1, 2, 5, 10].find((multiple) => multiple * power >= width / PLAY_STEPS) ?? 10) * power;
}

const tidy = (value: number): number => Number(value.toPrecision(12));
const FURTHEST_END = 1e6;

export function createSliders(session: Session): Sliders {
  const root = element('div', { class: 'sliders' });
  const rows = new Map<ParameterName, Row>();
  /** Under the sliders, so that taking it away moves none of them. */
  const hint = element('p', { class: 'slider-hint' });
  /** Whether a slider has been moved, played or given a typed value. It lasts only while the page is open. */
  let hasBeenUsed = false;
  const noteUse = (): void => {
    hasBeenUsed = true;
    setHidden(hint, true);
  };
  /** The session knows which slider is playing and how far it has got. This is only the clock that moves it. */
  let clock: ReturnType<typeof setInterval> | null = null;

  const rangeOf = (name: ParameterName): { readonly from: number; readonly to: number } => session.screen.sliderRanges[name] ?? DEFAULT_RANGE;
  const valueOf = (name: ParameterName): number => session.state.parameters[name] ?? 1;

  function stopClock(): void {
    if (clock !== null) clearInterval(clock);
    clock = null;
  }

  function play(name: ParameterName): void {
    const wasPlaying = session.playing;
    stopClock();
    session.stopPlaying();
    if (wasPlaying === name) return;
    const isStill = prefersLessMotion();
    let direction = 1;
    session.play(name, valueOf(name));
    session.notify();
    clock = setInterval(() => {
      // Undo, Redo, Clear and a new address stop it without asking here.
      if (session.playing !== name) return stopClock();
      const { from, to } = rangeOf(name);
      const step = isStill ? (to - from) / STILL_STEPS : stepFor(to - from);
      let next = valueOf(name) + direction * step;
      if (next >= to || next <= from) {
        direction = next >= to ? -1 : 1;
        next = Math.max(from, Math.min(to, next));
      }
      session.play(name, tidy(next));
    }, isStill ? STILL_EVERY_MS : PLAY_EVERY_MS);
  }

  function setRange(name: ParameterName, end: 'from' | 'to', value: number | null | 'unreadable'): void {
    if (typeof value === 'number' && Math.abs(value) <= FURTHEST_END) {
      const range = { ...rangeOf(name), [end]: value };
      if (range.from < range.to) return session.setScreen({ sliderRanges: { ...session.screen.sliderRanges, [name]: range } });
    }
    session.notify();
  }

  function makeRow(name: ParameterName): Row {
    const range = element('input', { type: 'range', 'aria-label': name });
    const value = createNumberBox({ class: 'slider-value', 'aria-label': `${name} value` }, (typed) => {
      session.stopPlaying();
      if (typeof typed !== 'number') return session.notify();
      noteUse();
      session.closeGroup();
      session.dispatch({ kind: 'set-parameter', name, value: typed });
    });
    const from = createNumberBox({ class: 'slider-end', 'aria-label': `${name} from` }, (typed) => setRange(name, 'from', typed));
    const to = createNumberBox({ class: 'slider-end', 'aria-label': `${name} to` }, (typed) => setRange(name, 'to', typed));
    const playButton = button('\u25b6', () => {
      noteUse();
      play(name);
    }, { class: 'play', 'aria-label': `Play ${name}` });
    // A drag counts once it is let go: nothing on the page changes under the finger. "change" alone would miss one
    // that ends where it began.
    let isDragged = false;
    for (const letGo of ['change', 'pointerup', 'pointercancel']) {
      range.addEventListener(letGo, () => {
        if (isDragged) noteUse();
      });
    }
    range.addEventListener('input', () => {
      isDragged = true;
      session.stopPlaying();
      session.dispatch({ kind: 'set-parameter', name, value: tidy(Number(range.value)) }, `slide-${name}`);
    });
    range.addEventListener('change', () => session.closeGroup());
    const made = element('div', { class: 'slider' }, [
      element('div', { class: 'slider-main' }, [element('span', { class: 'slider-name', 'aria-hidden': 'true' }, [`${name} =`]), value.input, playButton]),
      element('div', { class: 'slider-track' }, [from.input, range, to.input]),
    ]);
    return { root: made, range, value, from, to, play: playButton };
  }

  function update({ drawn, typed }: Snapshot): void {
    // A line being mistyped keeps its sliders.
    const used = new Set([...drawn, ...typed].flatMap((line) => (line.status === 'ready' ? line.parameters : [])));
    const names = PARAMETER_NAMES.filter((name) => used.has(name));
    if (session.playing !== null && !used.has(session.playing)) session.stopPlaying();
    const signature = names.join('');
    if (root.getAttribute('data-shown') !== signature) {
      root.setAttribute('data-shown', signature);
      root.replaceChildren(...names.map((name) => {
        const row = rows.get(name) ?? makeRow(name);
        rows.set(name, row);
        return row.root;
      }), hint);
    }
    setHidden(root, names.length === 0);
    setHidden(hint, hasBeenUsed);
    if (names.length > 0) setText(hint, whatSlidersAreFor(names));
    for (const name of names) {
      const row = rows.get(name);
      if (row === undefined) continue;
      const { from, to } = rangeOf(name);
      const current = valueOf(name);
      row.range.min = String(Math.min(from, current));
      row.range.max = String(Math.max(to, current));
      row.range.step = String(stepFor(to - from));
      // Setting the value of the range being dragged to what it already says changes nothing.
      row.range.value = String(current);
      row.range.setAttribute('aria-valuetext', shown(writeTyped(current)));
      row.value.show(current);
      row.from.show(from);
      row.to.show(to);
      const isPlaying = session.playing === name;
      setText(row.play, isPlaying ? '\u275a\u275a' : '\u25b6');
      row.play.setAttribute('aria-label', `${isPlaying ? 'Pause' : 'Play'} ${name}`);
    }
  }

  return { root, update };
}
