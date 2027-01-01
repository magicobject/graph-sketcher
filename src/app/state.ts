// The one state and the only way it changes (spec 5.1). Pure: no page, no clock.
import { defaultAngleUnitFor, defaultState, isWindowSideUsable, MAX_LINES } from '../core/link.ts';
import { isUsualRange, rangeWithEnds, sliderRangeOf } from '../core/slider-range.ts';
import type { AppState, Level, ParameterName, SliderRange, SliderRanges, Tool } from '../core/types.ts';
import type { Action } from './actions.ts';
import { FIRST_GRAPH } from './levels.ts';

const MAX_LINE_CHARACTERS = 200;
/** A slider value is kept inside what a link can hold (spec 5.2). */
const MAX_SLIDER_VALUE = 1e6;

/** At most 200 characters, never cutting a character in half. */
function cutToLineLength(text: string): string {
  return Array.from(text.slice(0, MAX_LINE_CHARACTERS * 2)).slice(0, MAX_LINE_CHARACTERS).join('');
}

/** The state of a first visit at this level: the graph is already there (spec 4.2). */
export function firstVisitState(level: Level = 'a-level'): AppState {
  return { ...defaultState(), level, angleUnit: defaultAngleUnitFor(level), lines: [FIRST_GRAPH[level]] };
}

/** True while the only curve is the one the app put there itself. */
export function isFirstGraph(state: AppState): boolean {
  return state.lines.length === 1 && state.lines[0] === FIRST_GRAPH[state.level];
}

/** The line numbers a tool refers to move down when an earlier line goes; a removed one falls back to the axis. */
function toolWithoutLine(tool: Tool, removed: number): Tool {
  if (tool.kind !== 'area' || tool.against === null) return tool;
  if (tool.against === removed) return { ...tool, against: null };
  return tool.against > removed ? { ...tool, against: tool.against - 1 } : tool;
}

/** The ranges with this one in them; the usual one is not held at all. */
function rangesWith(ranges: SliderRanges, name: ParameterName, range: SliderRange): SliderRanges {
  const next: Partial<Record<ParameterName, SliderRange>> = { ...ranges, [name]: range };
  if (isUsualRange(range)) delete next[name];
  return next;
}

function isUsableWindow(shown: AppState['window']): boolean {
  if (shown === null) return true;
  const { left, right, bottom, top } = shown;
  if (![left, right, bottom, top].every(Number.isFinite) || !(left < right) || !(bottom < top)) return false;
  return isWindowSideUsable(right - left, Math.max(Math.abs(left), Math.abs(right))) && isWindowSideUsable(top - bottom, Math.max(Math.abs(bottom), Math.abs(top)));
}

const hasLine = (state: AppState, line: number): boolean => Number.isInteger(line) && line >= 0 && line < state.lines.length;

/** The next state. The same object comes back when the action changes nothing, which history relies on. */
export function update(state: AppState, action: Action): AppState {
  switch (action.kind) {
    case 'edit-line': {
      const text = cutToLineLength(action.text);
      if (!hasLine(state, action.line) || state.lines[action.line] === text) return state;
      return { ...state, lines: state.lines.map((line, index) => (index === action.line ? text : line)) };
    }
    case 'add-line': {
      if (state.lines.length >= MAX_LINES) return state;
      return { ...state, lines: [...state.lines, cutToLineLength(action.text)], selectedLine: state.lines.length };
    }
    case 'remove-line': {
      if (!hasLine(state, action.line)) return state;
      const lines = state.lines.filter((_, index) => index !== action.line);
      const moved = state.selectedLine > action.line ? state.selectedLine - 1 : state.selectedLine;
      return { ...state, lines, selectedLine: Math.max(0, Math.min(moved, lines.length - 1)), tool: toolWithoutLine(state.tool, action.line) };
    }
    case 'select-line':
      return !hasLine(state, action.line) || action.line === state.selectedLine ? state : { ...state, selectedLine: action.line };
    case 'set-parameter': {
      if (!Number.isFinite(action.value)) return state;
      // "+ 0" turns -0 into 0, which is all a link can hold.
      const value = Math.max(-MAX_SLIDER_VALUE, Math.min(MAX_SLIDER_VALUE, action.value)) + 0;
      return state.parameters[action.name] === value ? state : { ...state, parameters: { ...state.parameters, [action.name]: value } };
    }
    case 'set-slider-ends': {
      const shown = sliderRangeOf(state.sliderRanges, action.name);
      const next = rangeWithEnds(shown, action.from, action.to);
      if (next === null || (next.from === shown.from && next.to === shown.to)) return state;
      return { ...state, sliderRanges: rangesWith(state.sliderRanges, action.name, next) };
    }
    case 'set-tool':
      return { ...state, tool: action.tool };
    case 'set-level': {
      if (action.level === state.level) return state;
      // A new level brings its usual angle unit, and its own first graph if the old first graph was still there.
      const lines = isFirstGraph(state) ? [FIRST_GRAPH[action.level]] : state.lines;
      const angleUnit = defaultAngleUnitFor(action.level);
      const isSameView = lines === state.lines && angleUnit === state.angleUnit;
      return { ...state, level: action.level, angleUnit, lines, window: isSameView ? state.window : null };
    }
    case 'set-angle-unit':
      // The old window was in the old unit, so the curves are fitted again.
      return action.unit === state.angleUnit ? state : { ...state, angleUnit: action.unit, window: null };
    case 'set-window': {
      if (!isUsableWindow(action.window)) return state;
      const { window: shown } = state;
      const next = action.window;
      const isSame = shown === next || (shown !== null && next !== null && shown.left === next.left && shown.right === next.right && shown.bottom === next.bottom && shown.top === next.top);
      return isSame ? state : { ...state, window: next };
    }
    case 'set-sketch-style':
      return action.isOn === state.sketchStyle ? state : { ...state, sketchStyle: action.isOn };
    case 'set-hides-negative-r':
      return action.isOn === state.hidesNegativeR ? state : { ...state, hidesNegativeR: action.isOn };
    case 'clear': {
      const hasRanges = Object.keys(state.sliderRanges).length > 0;
      if (state.lines.length === 0 && state.window === null && state.tool.kind === 'explore' && !hasRanges) return state;
      return { ...state, lines: [], selectedLine: 0, parameters: {}, sliderRanges: {}, tool: { kind: 'explore' }, window: null };
    }
    default: {
      const unreachable: never = action;
      return unreachable;
    }
  }
}
