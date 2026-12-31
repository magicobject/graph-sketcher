// A slider for each letter in the curves (spec 3, E7), from -5 to 5 unless the ends are changed, with a play button.
import { constantValue } from '../core/parse.ts';
import { PARAMETER_NAMES, type ParameterName } from '../core/types.ts';
import { element } from '../draw/element.ts';
import { button, prefersLessMotion, setHidden, setText } from './dom.ts';
import type { Snapshot } from './model.ts';
import type { Session } from './session.ts';

const DEFAULT_RANGE = { from: -5, to: 5 } as const;
/** A full run of a playing slider, and the steps it takes; fewer and slower when motion is to be reduced. */
const PLAY_STEPS = 100;
const PLAY_EVERY_MS = 60;
const STILL_STEPS = 10;
const STILL_EVERY_MS = 800;

export interface Sliders {
  readonly root: HTMLElement;
  update(snapshot: Snapshot): void;
}

interface Row {
  readonly root: HTMLElement;
  readonly range: HTMLInputElement;
  readonly value: HTMLInputElement;
  readonly from: HTMLInputElement;
  readonly to: HTMLInputElement;
  readonly play: HTMLButtonElement;
}

/** A step that gives short numbers: about a hundredth of the range. */
function stepFor(width: number): number {
  const power = 10 ** Math.floor(Math.log10(width / PLAY_STEPS));
  return ([1, 2, 5, 10].find((multiple) => multiple * power >= width / PLAY_STEPS) ?? 10) * power;
}

const tidy = (value: number): number => Number(value.toPrecision(12));
const written = (value: number): string => String(tidy(value)).replace('-', '\u2212');

export function createSliders(session: Session): Sliders {
  const root = element('div', { class: 'sliders' });
  const rows = new Map<ParameterName, Row>();
  let playing: { readonly name: ParameterName; readonly timer: ReturnType<typeof setInterval> } | null = null;

  const rangeOf = (name: ParameterName): { readonly from: number; readonly to: number } => session.screen.sliderRanges[name] ?? DEFAULT_RANGE;
  const valueOf = (name: ParameterName): number => session.state.parameters[name] ?? 1;

  function stop(): void {
    if (playing === null) return;
    clearInterval(playing.timer);
    playing = null;
    session.closeGroup();
    session.notify();
  }

  function play(name: ParameterName): void {
    if (playing?.name === name) return stop();
    stop();
    const isStill = prefersLessMotion();
    let direction = 1;
    session.closeGroup();
    const timer = setInterval(() => {
      const { from, to } = rangeOf(name);
      const step = isStill ? (to - from) / STILL_STEPS : stepFor(to - from);
      let next = valueOf(name) + direction * step;
      if (next >= to || next <= from) {
        direction = next >= to ? -1 : 1;
        next = Math.max(from, Math.min(to, next));
      }
      session.dispatch({ kind: 'set-parameter', name, value: tidy(next) }, `play-${name}`);
    }, isStill ? STILL_EVERY_MS : PLAY_EVERY_MS);
    playing = { name, timer };
    session.notify();
  }

  function setRange(name: ParameterName, end: 'from' | 'to', text: string): void {
    const value = constantValue(text);
    const range = { ...rangeOf(name), ...(value === null ? {} : { [end]: value }) };
    if (value === null || !(range.from < range.to) || Math.abs(value) > 1e6) return session.notify();
    session.setScreen({ sliderRanges: { ...session.screen.sliderRanges, [name]: range } });
  }

  function makeRow(name: ParameterName): Row {
    const number = (label: string, className: string): HTMLInputElement =>
      element('input', { type: 'text', inputmode: 'text', autocomplete: 'off', class: className, 'aria-label': label });
    const range = element('input', { type: 'range', 'aria-label': name });
    const value = number(`${name} value`, 'slider-value');
    const from = number(`${name} from`, 'slider-end');
    const to = number(`${name} to`, 'slider-end');
    const playButton = button('\u25b6', () => play(name), { class: 'play', 'aria-label': `Play ${name}` });
    range.addEventListener('input', () => {
      stop();
      session.dispatch({ kind: 'set-parameter', name, value: tidy(Number(range.value)) }, `slide-${name}`);
    });
    range.addEventListener('change', () => session.closeGroup());
    value.addEventListener('change', () => {
      stop();
      const typed = constantValue(value.value);
      if (typed === null) return session.notify();
      session.closeGroup();
      session.dispatch({ kind: 'set-parameter', name, value: typed });
    });
    from.addEventListener('change', () => setRange(name, 'from', from.value));
    to.addEventListener('change', () => setRange(name, 'to', to.value));
    const made = element('div', { class: 'slider' }, [
      element('div', { class: 'slider-main' }, [element('span', { class: 'slider-name', 'aria-hidden': 'true' }, [`${name} =`]), value, playButton]),
      element('div', { class: 'slider-track' }, [from, range, to]),
    ]);
    return { root: made, range, value, from, to, play: playButton };
  }

  function update({ drawn, typed }: Snapshot): void {
    // A line being mistyped keeps its sliders.
    const used = new Set([...drawn, ...typed].flatMap((line) => (line.status === 'ready' ? line.parameters : [])));
    const names = PARAMETER_NAMES.filter((name) => used.has(name));
    if (playing !== null && !used.has(playing.name)) stop();
    const signature = names.join('');
    if (root.getAttribute('data-shown') !== signature) {
      root.setAttribute('data-shown', signature);
      root.replaceChildren(...names.map((name) => {
        const row = rows.get(name) ?? makeRow(name);
        rows.set(name, row);
        return row.root;
      }));
    }
    setHidden(root, names.length === 0);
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
      row.range.setAttribute('aria-valuetext', written(current));
      if (document.activeElement !== row.value) row.value.value = written(current);
      if (document.activeElement !== row.from) row.from.value = written(from);
      if (document.activeElement !== row.to) row.to.value = written(to);
      const isPlaying = playing?.name === name;
      setText(row.play, isPlaying ? '\u275a\u275a' : '\u25b6');
      row.play.setAttribute('aria-label', `${isPlaying ? 'Pause' : 'Play'} ${name}`);
    }
  }

  return { root, update };
}
