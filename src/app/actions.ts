// Everything that can change the state. The lead owns this file: panels built at different times all speak through it.
import type { AngleUnit, AppState, Level, ParameterName, Tool } from '../core/types.ts';

export type Action =
  | { readonly kind: 'edit-line'; readonly line: number; readonly text: string }
  | { readonly kind: 'add-line'; readonly text: string }
  | { readonly kind: 'remove-line'; readonly line: number }
  | { readonly kind: 'select-line'; readonly line: number }
  | { readonly kind: 'set-parameter'; readonly name: ParameterName; readonly value: number }
  /** New ends typed on the screen. A step is kept if it still fits them. */
  | { readonly kind: 'set-slider-ends'; readonly name: ParameterName; readonly from: number; readonly to: number }
  | { readonly kind: 'set-tool'; readonly tool: Tool }
  | { readonly kind: 'set-level'; readonly level: Level }
  | { readonly kind: 'set-angle-unit'; readonly unit: AngleUnit }
  | { readonly kind: 'set-window'; readonly window: AppState['window'] }
  | { readonly kind: 'set-sketch-style'; readonly isOn: boolean }
  | { readonly kind: 'set-hides-negative-r'; readonly isOn: boolean }
  | { readonly kind: 'clear' };

/** What the screen is doing right now. Never in a link, never undone. */
export interface UiState {
  readonly sheet: 'peek' | 'half' | 'full';
  readonly isTyping: boolean;
  readonly dragging: 'nothing' | 'view' | 'curve' | 'handle' | 'pinch';
  /** Where the trace dot is, or null. */
  readonly traceAt: number | null;
  /** The marked point in Transform. */
  readonly markedPointAt: number | null;
  readonly showsRunningTotal: boolean;
  readonly showsDerivativeFormula: boolean;
}
