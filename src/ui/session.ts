// Holds the state with its history, and what the screen is doing just now. Everything that changes either goes
// through here, and everyone who shows them is told.
import type { Action, UiState } from '../app/actions.ts';
import { abandonGroup, closeGroup, record, redo, startHistory, undo, type History } from '../app/history.ts';
import { update } from '../app/state.ts';
import type { AppState, ParameterName } from '../core/types.ts';

export interface ScreenState extends UiState {
  /** The angle a polar curve being played has reached, or null. */
  readonly playAngle: number | null;
  /** Lines from a link that could not be read. Their words are never shown (spec 3, S2). */
  readonly unreadableLines: ReadonlySet<number>;
}

const QUIET_SCREEN: ScreenState = {
  sheet: 'peek', isTyping: false, dragging: 'nothing', traceAt: null, markedPointAt: null, sliderRanges: {},
  showsRunningTotal: true, showsDerivativeFormula: false, playAngle: null, unreadableLines: new Set(),
};

type ShownWindow = AppState['window'];

/** Text in the box that may still turn out to be a command. It is drawn, but it is not a step to undo yet. */
interface Draft { readonly text: string; readonly isRefitted: boolean }

/** A slider moving by itself. However long it runs, and whatever else is done meanwhile, it is one step to undo. */
interface Play { readonly name: ParameterName; readonly value: number; readonly window: ShownWindow }

/** The window that was fitted, for the curves it was fitted to. */
interface Fitted { readonly lines: AppState['lines']; readonly angleUnit: AppState['angleUnit']; readonly window: NonNullable<ShownWindow> }

/** What is done to the curves themselves waits for the text in the box to be settled first. */
const SETTLES_TEXT: ReadonlySet<Action['kind']> = new Set<Action['kind']>(['edit-line', 'add-line', 'remove-line', 'select-line', 'clear', 'set-level']);

export class Session {
  #history: History;
  /** The history's latest state with the playing slider and the draft laid over it. */
  #state: AppState;
  #draft: Draft | null = null;
  #play: Play | null = null;
  #fitted: Fitted | null = null;
  #typedLine: number | null = null;
  #loadCount = 0;
  #screen: ScreenState = QUIET_SCREEN;
  readonly #listeners: (() => void)[] = [];

  constructor(first: AppState) {
    this.#history = startHistory(first);
    this.#state = first;
  }

  get state(): AppState {
    return this.#state;
  }

  get screen(): ScreenState {
    return this.#screen;
  }

  get canUndo(): boolean {
    return this.#history.past.length > 0 || this.#state !== this.#history.present;
  }

  get canRedo(): boolean {
    return this.#history.future.length > 0;
  }

  /** The slider that is moving by itself, or null. */
  get playing(): ParameterName | null {
    return this.#play?.name ?? null;
  }

  /** The line being typed in, until something else is done. */
  get typedLine(): number | null {
    return this.#typedLine;
  }

  /** Goes up by one for each address opened. */
  get loadCount(): number {
    return this.#loadCount;
  }

  subscribe(listener: () => void): void {
    this.#listeners.push(listener);
  }

  #withPlay(state: AppState): AppState {
    if (this.#play === null) return state;
    const { name, value, window: shown } = this.#play;
    const moved = update(state, { kind: 'set-parameter', name, value });
    return state.window === null && shown !== null ? update(moved, { kind: 'set-window', window: shown }) : moved;
  }

  #withDraft(state: AppState): AppState {
    if (this.#draft === null) return state;
    const { text, isRefitted } = this.#draft;
    const edited = update(state, state.lines.length === 0 ? { kind: 'add-line', text } : { kind: 'edit-line', line: state.selectedLine, text });
    return isRefitted ? update(edited, { kind: 'set-window', window: null }) : edited;
  }

  /** Works out the state again after a change to any part of it, and tells everyone if it is different. */
  #settle(): void {
    const before = this.#state;
    const state = this.#withDraft(this.#withPlay(this.#history.present));
    this.#state = state;
    if (state === before) return;
    // The trace dot belongs to one curve.
    if (state.selectedLine !== before.selectedLine || state.lines.length !== before.lines.length) {
      this.#screen = { ...this.#screen, traceAt: null, playAngle: null };
    }
    this.notify();
  }

  #record(action: Action, group: string | null): void {
    this.#history = record(this.#history, action, group);
  }

  /** The text in the box is a curve after all: it becomes part of the history, as one step with the typing round it. */
  #keepText(text: string, isRefitted: boolean): void {
    const { lines, selectedLine } = this.#history.present;
    const group = `typing-${lines.length === 0 ? 0 : selectedLine}`;
    this.#draft = null;
    this.#record(lines.length === 0 ? { kind: 'add-line', text } : { kind: 'edit-line', line: selectedLine, text }, group);
    if (isRefitted) this.#record({ kind: 'set-window', window: null }, group);
  }

  #keepDraft(): void {
    if (this.#draft !== null) this.#keepText(this.#draft.text, this.#draft.isRefitted);
  }

  #keepPlay(): void {
    if (this.#play === null) return;
    const { name, value, window: shown } = this.#play;
    this.#play = null;
    this.closeGroup();
    const mustHoldWindow = this.#history.present.window === null && shown !== null;
    this.#record({ kind: 'set-parameter', name, value }, 'play');
    if (mustHoldWindow) this.#record({ kind: 'set-window', window: shown }, 'play');
    this.closeGroup();
  }

  #markReadable(line: number): void {
    if (!this.#screen.unreadableLines.has(line)) return;
    this.#screen = { ...this.#screen, unreadableLines: new Set([...this.#screen.unreadableLines].filter((unreadable) => unreadable !== line)) };
  }

  dispatch(action: Action, group: string | null = null): void {
    this.#typedLine = null;
    if (SETTLES_TEXT.has(action.kind)) this.#keepDraft();
    if (action.kind === 'clear' || (action.kind === 'set-parameter' && action.name === this.#play?.name)) this.#keepPlay();
    if (action.kind === 'edit-line') this.#markReadable(action.line);
    if (action.kind === 'remove-line' || action.kind === 'clear') this.#screen = { ...this.#screen, unreadableLines: new Set() };
    const isNewUnit = action.kind === 'set-angle-unit' && action.unit !== this.#state.angleUnit;
    // The window the playing slider holds still was for the curves as they were.
    if ((isNewUnit || (action.kind === 'set-window' && action.window === null)) && this.#play !== null) this.#play = { ...this.#play, window: null };
    const held = action.kind === 'set-parameter' && this.#state.window === null ? this.#fittedWindow() : null;
    if (held === null) this.#record(action, group);
    else {
      // The slider holds the window still, so that a shared link opens the same (spec 3, E9). It is all one step.
      this.#record(action, group ?? 'parameter');
      this.#record({ kind: 'set-window', window: held }, group ?? 'parameter');
      if (group === null) this.closeGroup();
    }
    this.#settle();
  }

  // ---------- Typing ----------

  /** A key was pressed in the box. Text that may still become a command is drawn, but is not a step yet. */
  typeLine(text: string, mayBecomeCommand: boolean): void {
    const isRefitted = this.#draft?.isRefitted ?? false;
    this.#markReadable(this.#history.present.selectedLine);
    if (mayBecomeCommand) this.#draft = { text, isRefitted };
    else this.#keepText(text, isRefitted);
    this.#typedLine = this.#history.present.selectedLine;
    this.#settle();
  }

  /** The text was a command: the curve is what it was before the command was begun, with nothing to undo. */
  dropDraft(): void {
    this.#draft = null;
    this.#typedLine = null;
    this.#settle();
  }

  /** Typing has stopped, so what is in the box is a curve. */
  keepDraft(): void {
    this.#keepDraft();
    this.#settle();
  }

  /** The curve being typed cannot be seen, so the curves are fitted again as part of the same step (spec 3, E9). */
  refitWhileTyping(): void {
    if (this.#play !== null) this.#play = { ...this.#play, window: null };
    if (this.#draft !== null) this.#draft = { ...this.#draft, isRefitted: true };
    else this.#record({ kind: 'set-window', window: null }, `typing-${this.#history.present.selectedLine}`);
    this.#settle();
  }

  // ---------- A slider that plays ----------

  play(name: ParameterName, value: number): void {
    if (this.#play !== null && this.#play.name !== name) this.#keepPlay();
    const isWindowFree = this.#state.window === null;
    this.#play = { name, value, window: isWindowFree ? this.#fittedWindow() : (this.#play?.window ?? null) };
    this.#settle();
  }

  stopPlaying(): void {
    if (this.#play === null) return;
    this.#keepPlay();
    this.#settle();
    this.notify();
  }

  // ---------- The window ----------

  /** The window the curves were fitted to, so that a slider can hold it still. */
  noteFittedWindow({ left, right, bottom, top }: NonNullable<ShownWindow>): void {
    const { lines, angleUnit } = this.#state;
    this.#fitted = { lines, angleUnit, window: { left, right, bottom, top } };
  }

  #fittedWindow(): ShownWindow {
    const fitted = this.#fitted;
    return fitted !== null && fitted.lines === this.#state.lines && fitted.angleUnit === this.#state.angleUnit ? fitted.window : null;
  }

  // ---------- History ----------

  closeGroup(): void {
    this.#history = closeGroup(this.#history);
  }

  /** Takes back the steps of this group, if it is the one still open: for a drag that turns out to be a pinch. */
  abandonGroup(group: string): void {
    if (this.#history.openGroup !== group) return;
    this.#history = abandonGroup(this.#history);
    this.#settle();
  }

  #stopEverything(): void {
    this.#typedLine = null;
    this.#keepPlay();
    this.#keepDraft();
    this.#screen = { ...this.#screen, playAngle: null };
  }

  undo(): void {
    this.#stopEverything();
    this.#history = undo(this.#history);
    this.#settle();
    this.notify();
  }

  redo(): void {
    this.#stopEverything();
    this.#history = redo(this.#history);
    this.#settle();
    this.notify();
  }

  /** A new address: what it says replaces everything, with no history before it. */
  load(state: AppState, unreadableLines: ReadonlySet<number>): void {
    this.#screen = { ...QUIET_SCREEN, unreadableLines };
    this.#history = startHistory(state);
    this.#state = state;
    this.#draft = null;
    this.#play = null;
    this.#fitted = null;
    this.#typedLine = null;
    this.#loadCount += 1;
    this.notify();
  }

  setScreen(change: Partial<ScreenState>): void {
    this.#screen = { ...this.#screen, ...change };
    this.notify();
  }

  notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
