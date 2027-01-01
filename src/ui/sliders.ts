// A slider for each letter in the curves (spec 3, E7), from -5 to 5 unless the ends are changed, with a play button.
import { hasStep, isStop, lastStopOf, nearestStop, playEveryMs, playMove, sliderRangeOf, stopBeyond, trackFor, valueFromTrack, type Direction, type SteppedRange } from '../core/slider-range.ts';
import { PARAMETER_NAMES, type ParameterName, type SliderRange } from '../core/types.ts';
import { element } from '../draw/element.ts';
import { shown, writeTyped } from '../draw/numbers.ts';
import { button, prefersLessMotion, setHidden, setText } from './dom.ts';
import type { Snapshot } from './model.ts';
import { createNumberBox, type NumberBox } from './number-box.ts';
import type { Session } from './session.ts';

/** "a, b and c", or with "or" for one of them. */
const listed = (names: readonly ParameterName[], joiner: 'and' | 'or'): string => `${names.slice(0, -1).join(', ')} ${joiner} ${names.at(-1) ?? ''}`;

/** What the sliders are for, naming each letter, and saying nothing of a slider with a step that is not true of it. */
function whatSlidersAreFor(names: readonly ParameterName[], rangeOf: (name: ParameterName) => SliderRange): string {
  const [first, ...others] = names;
  if (first !== undefined && others.length === 0) {
    const { step } = rangeOf(first);
    if (step === null) return `${first} can be any number. Drag the slider to change it.`;
    return `${first} moves in steps of ${shown(writeTyped(step))}. Drag the slider to change it.`;
  }
  if (names.some((name) => rangeOf(name).step !== null)) return `Drag a slider to change ${listed(names, 'or')}.`;
  return `${listed(names, 'and')} can be any numbers. Drag a slider to change one.`;
}

/** Where a key takes a slider with stops, or null for a key that is not a slider's. It goes from the true value, which may be between stops. */
function stopForKey(key: string, range: SteppedRange, value: number): number | null {
  const pageStops = Math.max(1, Math.round((range.to - range.from) / range.step / 10));
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp': return stopBeyond(range, value, 1);
    case 'ArrowLeft':
    case 'ArrowDown': return stopBeyond(range, value, -1);
    case 'PageUp': return stopBeyond(range, value, 1, pageStops);
    case 'PageDown': return stopBeyond(range, value, -1, pageStops);
    case 'Home': return nearestStop(range, range.from);
    case 'End': return lastStopOf(range);
    default: return null;
  }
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

export function createSliders(session: Session): Sliders {
  const root = element('div', { class: 'sliders' });
  const rows = new Map<ParameterName, Row>();
  /** Under the sliders, so that taking it away moves none of them. */
  const hint = element('p', { class: 'slider-hint' });
  /** Whether a slider has been moved, played or given a typed value. It lasts only while the page is open. */
  let hasBeenUsed = false;
  /** Gone from sight, the line keeps its space until the sliders change, so that nothing moves under a press. */
  let isSpaceKept = false;
  const noteUse = (): void => {
    if (hasBeenUsed) return;
    hasBeenUsed = true;
    isSpaceKept = true;
    hint.classList.add('is-used');
  };
  /** The session knows which slider is playing and how far it has got. This is only the clock that moves it. */
  let clock: ReturnType<typeof setTimeout> | null = null;

  const rangeOf = (name: ParameterName): SliderRange => sliderRangeOf(session.state.sliderRanges, name);
  const valueOf = (name: ParameterName): number => session.state.parameters[name] ?? 1;

  function stopClock(): void {
    if (clock !== null) clearTimeout(clock);
    clock = null;
  }

  function play(name: ParameterName): void {
    const wasPlaying = session.playing;
    stopClock();
    session.stopPlaying();
    if (wasPlaying === name) return;
    const isStill = prefersLessMotion();
    let direction: Direction = 1;
    const move = (): void => {
      const next = playMove(rangeOf(name), valueOf(name), direction, isStill);
      direction = next.direction;
      session.play(name, next.value);
    };
    // The range is read at each move, because the ends may be changed while it plays.
    const wait = (): void => {
      clock = setTimeout(() => {
        // Undo, Redo, Clear and a new address stop it without asking here.
        if (session.playing !== name) return stopClock();
        move();
        wait();
      }, playEveryMs(rangeOf(name), isStill));
    };
    session.play(name, valueOf(name));
    // A slider with stops never rests between them, not even until its first move.
    const range = rangeOf(name);
    if (hasStep(range) && !isStop(range, valueOf(name))) move();
    session.notify();
    wait();
  }

  function setEnd(name: ParameterName, end: 'from' | 'to', box: NumberBox, typed: number | null | 'unreadable'): void {
    if (typeof typed === 'number') {
      // The range, not the whole state: a playing slider changes the state all the time.
      const before = rangeOf(name);
      const ends = { ...before, [end]: typed };
      session.closeGroup();
      session.dispatch({ kind: 'set-slider-ends', name, from: ends.from, to: ends.to });
      if (rangeOf(name) !== before) return;
    }
    // Ends that are not allowed, and what is not a number, are put back as they were.
    box.putBack();
  }

  /** A value the student has chosen with the slider itself. */
  function slideTo(name: ParameterName, value: number): void {
    // Snapped back to where it was: nothing has moved, so the window is not to be held either.
    if (value === valueOf(name)) return;
    session.dispatch({ kind: 'set-parameter', name, value }, `slide-${name}`);
  }

  function makeRow(name: ParameterName): Row {
    const range = element('input', { type: 'range', 'aria-label': name });
    const value: NumberBox = createNumberBox({ class: 'slider-value', 'aria-label': `${name} value` }, (typed) => {
      session.stopPlaying();
      if (typeof typed !== 'number') {
        // What cannot be read is not left looking like the value.
        if (typed === 'unreadable') value.putBack();
        return session.notify();
      }
      noteUse();
      session.closeGroup();
      session.dispatch({ kind: 'set-parameter', name, value: typed });
    });
    const from: NumberBox = createNumberBox({ class: 'slider-end', 'aria-label': `${name} from` }, (typed) => setEnd(name, 'from', from, typed));
    const to: NumberBox = createNumberBox({ class: 'slider-end', 'aria-label': `${name} to` }, (typed) => setEnd(name, 'to', to, typed));
    const playButton = button('\u25b6', () => {
      noteUse();
      play(name);
    }, { class: 'play', 'aria-label': `Play ${name}` });
    range.addEventListener('input', () => {
      noteUse();
      session.stopPlaying();
      slideTo(name, valueFromTrack(rangeOf(name), Number(range.value)));
      // The thumb goes back to a stop even when the value has not changed.
      session.notify();
    });
    range.addEventListener('change', () => session.closeGroup());
    // With stops the keys are worked out here: the browser would start from the thumb, not from the true value.
    range.addEventListener('keydown', (event) => {
      const stops = rangeOf(name);
      if (!hasStep(stops) || event.altKey || event.ctrlKey || event.metaKey) return;
      const value = stopForKey(event.key, stops, valueOf(name));
      if (value === null) return;
      event.preventDefault();
      noteUse();
      session.stopPlaying();
      session.closeGroup();
      slideTo(name, value);
      session.closeGroup();
    });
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
      isSpaceKept = false;
      root.replaceChildren(...names.map((name) => {
        const row = rows.get(name) ?? makeRow(name);
        rows.set(name, row);
        return row.root;
      }), hint);
    }
    setHidden(root, names.length === 0);
    setHidden(hint, hasBeenUsed && !isSpaceKept);
    if (names.length > 0) setText(hint, whatSlidersAreFor(names, rangeOf));
    for (const name of names) {
      const row = rows.get(name);
      if (row === undefined) continue;
      const range = rangeOf(name);
      const current = valueOf(name);
      const track = trackFor(range, current);
      row.range.min = String(track.min);
      row.range.max = String(track.max);
      row.range.step = String(track.step);
      // Setting the value of the range being dragged to what it already says changes nothing.
      row.range.value = String(current);
      row.range.setAttribute('aria-valuetext', shown(writeTyped(current)));
      row.value.show(current);
      row.from.show(range.from);
      row.to.show(range.to);
      const isPlaying = session.playing === name;
      setText(row.play, isPlaying ? '\u275a\u275a' : '\u25b6');
      row.play.setAttribute('aria-label', `${isPlaying ? 'Pause' : 'Play'} ${name}`);
    }
  }

  return { root, update };
}
