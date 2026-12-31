// Holds the state with its history, and what the screen is doing just now. Everything that changes either goes
// through here, and everyone who shows them is told.
import type { Action, UiState } from '../app/actions.ts';
import { abandonGroup, closeGroup, record, redo, startHistory, undo, type History } from '../app/history.ts';
import type { AppState } from '../core/types.ts';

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

export class Session {
  #history: History;
  #screen: ScreenState = QUIET_SCREEN;
  readonly #listeners: (() => void)[] = [];

  constructor(first: AppState) {
    this.#history = startHistory(first);
  }

  get state(): AppState {
    return this.#history.present;
  }

  get screen(): ScreenState {
    return this.#screen;
  }

  get canUndo(): boolean {
    return this.#history.past.length > 0;
  }

  get canRedo(): boolean {
    return this.#history.future.length > 0;
  }

  subscribe(listener: () => void): void {
    this.#listeners.push(listener);
  }

  #changeTo(history: History): void {
    const before = this.#history.present;
    this.#history = history;
    if (history.present === before) return;
    // The trace dot belongs to one curve.
    if (history.present.selectedLine !== before.selectedLine || history.present.lines.length !== before.lines.length) {
      this.#screen = { ...this.#screen, traceAt: null, playAngle: null };
    }
    this.notify();
  }

  dispatch(action: Action, group: string | null = null): void {
    if (action.kind === 'edit-line' && this.#screen.unreadableLines.has(action.line)) {
      this.#screen = { ...this.#screen, unreadableLines: new Set([...this.#screen.unreadableLines].filter((line) => line !== action.line)) };
    }
    if (action.kind === 'remove-line' || action.kind === 'clear') this.#screen = { ...this.#screen, unreadableLines: new Set() };
    this.#changeTo(record(this.#history, action, group));
  }

  closeGroup(): void {
    this.#history = closeGroup(this.#history);
  }

  abandonGroup(): void {
    this.#changeTo(abandonGroup(this.#history));
  }

  undo(): void {
    this.#changeTo(undo(this.#history));
  }

  redo(): void {
    this.#changeTo(redo(this.#history));
  }

  /** A new address: what it says replaces everything, with no history before it. */
  load(state: AppState, unreadableLines: ReadonlySet<number>): void {
    this.#screen = { ...QUIET_SCREEN, unreadableLines };
    this.#history = startHistory(state);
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
