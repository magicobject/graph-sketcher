// Undo and redo (spec 3, C2): 100 deep. A drag, a run of typing or a playing slider is one step, by giving every
// action in it the same group name.
import type { AppState } from '../core/types.ts';
import type { Action } from './actions.ts';
import { update } from './state.ts';

export const HISTORY_DEPTH = 100;

export interface History {
  readonly past: readonly AppState[];
  readonly present: AppState;
  readonly future: readonly AppState[];
  /** The group of the last recorded change, while more of it may come. */
  readonly openGroup: string | null;
}

export function startHistory(present: AppState): History {
  return { past: [], present, future: [], openGroup: null };
}

/** The history after an action. Choosing a curve is not a change to the graph, so it is not a step of its own. */
export function record(history: History, action: Action, group: string | null = null): History {
  const present = update(history.present, action);
  if (present === history.present) return history;
  if (action.kind === 'select-line') return { ...history, present, openGroup: null };
  const continuesGroup = group !== null && group === history.openGroup;
  const past = continuesGroup ? history.past : [...history.past, history.present].slice(-HISTORY_DEPTH);
  return { past, present, future: [], openGroup: group };
}

/** Ends the current group, so that the next change is a step of its own even with the same name. */
export function closeGroup(history: History): History {
  return history.openGroup === null ? history : { ...history, openGroup: null };
}

/** Takes back the open group as if it had never been typed: for words that turn out to be a command, not a curve. */
export function abandonGroup(history: History): History {
  const present = history.past.at(-1);
  if (history.openGroup === null || present === undefined) return history;
  return { past: history.past.slice(0, -1), present, future: [], openGroup: null };
}

export function undo(history: History): History {
  const present = history.past.at(-1);
  if (present === undefined) return history;
  return { past: history.past.slice(0, -1), present, future: [history.present, ...history.future], openGroup: null };
}

export function redo(history: History): History {
  const [present, ...future] = history.future;
  if (present === undefined) return history;
  return { past: [...history.past, history.present], present, future, openGroup: null };
}
