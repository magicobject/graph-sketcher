// The rules of a slider (spec 3, E7a): which ends and step are allowed, where it stops, what its track is, and how
// Play moves it. Pure, and the one place these rules are, so that a link, the state and the screen cannot disagree.
import type { SliderRange, SliderRanges, ParameterName } from './types.ts';

export const USUAL_RANGE: SliderRange = { from: -5, to: 5, step: null };
const FURTHEST_END = 1e6;
/** The ends are no closer than this fraction of the larger of 1 and the size of the further end. */
const SMALLEST_WIDTH_RATIO = 1e-6;
const MOST_STEPS = 1000;

/** With no step the slider moves by about this fraction of its length. */
const SHORT_MOVES = 100;
const PLAY_RUN_MS = 6000;
const FASTEST_PLAY_MS = 60;
const SLOWEST_PLAY_MS = 800;
/** Most moves from end to end: ordinarily, and when motion is to be reduced. */
const MOST_PLAY_MOVES = 100;
const MOST_STILL_MOVES = 10;

export type SteppedRange = SliderRange & { readonly step: number };
export type Direction = 1 | -1;

export const hasStep = (range: SliderRange): range is SteppedRange => range.step !== null;

export const sliderRangeOf = (ranges: SliderRanges, name: ParameterName): SliderRange => ranges[name] ?? USUAL_RANGE;

export const isUsualRange = ({ from, to, step }: SliderRange): boolean => from === USUAL_RANGE.from && to === USUAL_RANGE.to && step === null;

/** How far a count of steps may be out through binary fractions alone, so that 0 to 0.3 in 0.1s is 3 steps. */
const slackFor = ({ from, to, step }: SteppedRange, value = 0): number => 1e-9 + (4 * Number.EPSILON * Math.max(Math.abs(from), Math.abs(to), Math.abs(value))) / step;

const lastStopIndex = (range: SteppedRange): number => Math.floor((range.to - range.from) / range.step + slackFor(range));

export function isAllowedRange(range: SliderRange): boolean {
  const { from, to } = range;
  const furthest = Math.max(Math.abs(from), Math.abs(to));
  // Written so that NaN fails every comparison.
  if (!(furthest <= FURTHEST_END && to - from >= SMALLEST_WIDTH_RATIO * Math.max(1, furthest))) return false;
  if (!hasStep(range)) return true;
  if (!(range.step > 0 && Number.isFinite(range.step))) return false;
  const steps = lastStopIndex(range);
  return steps >= 1 && steps <= MOST_STEPS;
}

/** The range with new ends, keeping the step if it still fits them; null if the ends are not allowed. */
export function rangeWithEnds({ step }: SliderRange, from: number, to: number): SliderRange | null {
  // "+ 0" turns -0 into 0, which is all a link can hold.
  const freely: SliderRange = { from: from + 0, to: to + 0, step: null };
  if (!isAllowedRange(freely)) return null;
  const withStep = { ...freely, step };
  return isAllowedRange(withStep) ? withStep : freely;
}

/** The decimal places a number is written with, so that a stop can be rounded to what its parts were typed to. */
function decimalPlacesOf(value: number): number {
  const [digits = '', exponent = '0'] = String(value).split('e');
  const places = (digits.split('.')[1]?.length ?? 0) - Number(exponent);
  return Math.min(100, Math.max(0, places));
}

/** The stop this many steps from the left end. Also used outside the ends, to keep a stretched track on the grid. */
function gridPlace({ from, step }: SteppedRange, index: number): number {
  const places = Math.max(decimalPlacesOf(from), decimalPlacesOf(step));
  return Number((from + index * step).toFixed(places)) + 0;
}

function stopAt(range: SteppedRange, index: number): number {
  return Math.min(range.to, gridPlace(range, Math.max(0, Math.min(lastStopIndex(range), index))));
}

export const lastStopOf = (range: SteppedRange): number => stopAt(range, lastStopIndex(range));

export const nearestStop = (range: SteppedRange, value: number): number => stopAt(range, Math.round((value - range.from) / range.step));

export const isStop = (range: SteppedRange, value: number): boolean => nearestStop(range, value) === value;

/** The stop this many stops up or down from a value, which need not be a stop itself; the end stop if there are fewer. */
export function stopBeyond(range: SteppedRange, value: number, direction: Direction, stops = 1): number {
  const position = (value - range.from) / range.step;
  const slack = slackFor(range, value);
  const here = direction === 1 ? Math.floor(position + slack) : Math.ceil(position - slack);
  return stopAt(range, here + direction * stops);
}

/** A step that gives short numbers: about a hundredth of the length. */
function shortStepFor(width: number): number {
  const power = 10 ** Math.floor(Math.log10(width / SHORT_MOVES));
  return ([1, 2, 5, 10].find((multiple) => multiple * power >= width / SHORT_MOVES) ?? 10) * power;
}

const tidy = (value: number): number => Number(value.toPrecision(12));

export interface Track { readonly min: number; readonly max: number; readonly step: number }

/**
 * The browser's slider. A value outside the ends stretches it. The browser counts steps from "min", so that is always
 * a whole number of steps from the left end.
 */
export function trackFor(range: SliderRange, value: number): Track {
  const step = range.step ?? shortStepFor(range.to - range.from);
  const grid: SteppedRange = { from: range.from, to: range.to, step };
  const position = (value - range.from) / step;
  const slack = slackFor(grid, value);
  const min = value < range.from ? gridPlace(grid, Math.floor(position + slack)) : range.from;
  const max = value > range.to ? gridPlace(grid, Math.ceil(position - slack)) : range.to;
  return { min, max, step };
}

/** The value for a place the browser's slider has been moved to. */
export const valueFromTrack = (range: SliderRange, place: number): number => (hasStep(range) ? nearestStop(range, place) : tidy(place));

/** What one move of a playing slider covers (a count of stops, or a distance with no step), and how many make a run. */
function playPace(range: SliderRange, isStill: boolean): { readonly perMove: number; readonly moves: number } {
  const mostMoves = isStill ? MOST_STILL_MOVES : MOST_PLAY_MOVES;
  if (hasStep(range)) {
    const steps = lastStopIndex(range);
    const perMove = Math.ceil(steps / mostMoves);
    return { perMove, moves: Math.ceil(steps / perMove) };
  }
  const width = range.to - range.from;
  const perMove = isStill ? width / MOST_STILL_MOVES : shortStepFor(width);
  return { perMove, moves: Math.round(width / perMove) };
}

export function playEveryMs(range: SliderRange, isStill: boolean): number {
  if (isStill) return SLOWEST_PLAY_MS;
  return Math.max(FASTEST_PLAY_MS, Math.min(SLOWEST_PLAY_MS, PLAY_RUN_MS / playPace(range, isStill).moves));
}

/** Where a playing slider goes next. It turns round at the last stop and at the left end. */
export function playMove(range: SliderRange, value: number, direction: Direction, isStill: boolean): { readonly value: number; readonly direction: Direction } {
  const top = hasStep(range) ? lastStopOf(range) : range.to;
  const heading = direction === 1 && value >= top ? -1 : direction === -1 && value <= range.from ? 1 : direction;
  const { perMove } = playPace(range, isStill);
  const next = hasStep(range) ? stopBeyond(range, value, heading, perMove) : Math.max(range.from, Math.min(range.to, tidy(value + heading * perMove)));
  return { value: next, direction: heading };
}
