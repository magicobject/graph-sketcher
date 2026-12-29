// The straight lines a curve settles on far to the left and far to the right (spec 2.5).
import type { CurveLevel } from './find-zeros-levels.ts';
import { recogniseExact } from './format.ts';
import { approachOf } from './trouble-spots-limit.ts';
import type { Reading } from './trouble-spots-reading.ts';
import type { Height } from './trouble-spots-survey.ts';
import type { Feature } from './types.ts';

type EndAsymptote = Extract<Feature, { kind: 'end-asymptote' }>;
interface Line { readonly gradient: number; readonly intercept: number }

/** The curve is looked at from about x = 10 out to x = 1e100, or as far as it can be worked out. Not 10 itself: see spec 2.5. */
const NEAREST = 10.37;
const FURTHEST = 1e100;
/** By here a curve that has stopped is taken to have stopped for good. */
const FAR_OUT = 1e3;
/** Further out than any corner a student would type. */
const CLEARLY_FAR = 1e5;

const MOST_GRADIENT_ERROR = 1e-9;
const MOST_INTERCEPT_ERROR = 1e-7;
const ERRORS_APART = 4;
const SAME_LINE = 1e-9;

/** Simple multiples of these are what an asymptote is most often made of. */
const USUAL_UNITS = [1, Math.PI, Math.SQRT2, Math.sqrt(3), Math.sqrt(5), Math.E, 1 / Math.E, Math.LN2, Math.log(3)];
const LARGEST_USUAL_DENOMINATOR = 12;
/** With a larger error than this a fraction could fit by luck, so only a whole number is tried. */
const ERROR_FOR_FRACTIONS = 1e-6;
const LARGEST_USUAL_NUMERATOR = 1000;

/** The exact value that a height found from afar must be, if one is close enough and simple enough to be sure of. */
export function tidied({ value, error }: Height): Height {
  const exact = recogniseExact(value);
  if (exact !== null) return { value: exact.value === 0 ? 0 : exact.value, error: Math.abs(exact.value) * Number.EPSILON };
  const isWellKnown = error <= ERROR_FOR_FRACTIONS * Math.max(1, Math.abs(value));
  for (const unit of isWellKnown ? USUAL_UNITS : [1]) {
    for (let denominator = 1; denominator <= (isWellKnown ? LARGEST_USUAL_DENOMINATOR : 1); denominator += 1) {
      const numerator = Math.round((value * denominator) / unit);
      const usual = (numerator * unit) / denominator;
      if (Math.abs(numerator) <= LARGEST_USUAL_NUMERATOR && Math.abs(usual - value) <= error) return { value: usual === 0 ? 0 : usual, error: Math.abs(usual) * Number.EPSILON };
    }
  }
  return { value, error };
}

/** The curve less a line, at x. */
function leftOver(curve: CurveLevel, x: number, gradient: Height, intercept: Height): Reading {
  const reading = curve.read(x, 0);
  if (reading.gap !== null) return reading;
  const alongLine = gradient.value * x;
  const error = reading.error + Math.abs(x) * gradient.error + intercept.error + (Math.abs(alongLine) + Math.abs(intercept.value)) * Number.EPSILON;
  return { value: reading.value - alongLine - intercept.value, error, gap: null };
}

/** The height that a quantity settles on as x runs off to one side, or null. */
function heightFarOut(readAtX: (x: number) => Reading, side: 1 | -1, mostError: number): Height | null {
  const approach = approachOf((nearness) => readAtX(side / nearness), 1 / NEAREST, 1 / FURTHEST);
  if (approach.kind !== 'settles') return null;
  const isSure = approach.heightError <= mostError * Math.max(1, Math.abs(approach.height));
  return isSure ? tidied({ value: approach.height, error: approach.heightError }) : null;
}

function goesOnForEver(curve: CurveLevel, side: 1 | -1): boolean {
  for (let distance = FAR_OUT; distance < FURTHEST; distance *= 7.3) if (curve.read(side * distance, 0).gap === 'none') return false;
  return true;
}

/** A line that is the curve itself from some point on is not an asymptote. lastBreakOn: no corner or gap lies beyond it. */
function liesOnLine(curve: CurveLevel, side: 1 | -1, gradient: Height, intercept: Height, lastBreakOn: (side: 1 | -1) => number): boolean {
  const isClearOfLine = (from: number, to: number, start: number): boolean => {
    for (let distance = from; distance < to; distance *= 2.7) {
      const { value, error, gap } = leftOver(curve, start + side * distance, gradient, intercept);
      if (gap === null && Math.abs(value) > ERRORS_APART * error) return true;
    }
    return false;
  };
  // Most curves are still clear of the line very far out. One that has reached it may have done so at a corner, so look for that.
  return !isClearOfLine(CLEARLY_FAR, CLEARLY_FAR * 100, 0) && !isClearOfLine(1e-2, 1e6, lastBreakOn(side));
}

function lineOnSide(curve: CurveLevel, side: 1 | -1, lastBreakOn: (side: 1 | -1) => number): Line | null {
  if (!goesOnForEver(curve, side)) return null;
  const steepness = (x: number): Reading => {
    const reading = curve.read(x, 0);
    return reading.gap === null ? { value: reading.value / x, error: reading.error / Math.abs(x), gap: null } : reading;
  };
  const gradient = heightFarOut(steepness, side, MOST_GRADIENT_ERROR);
  if (gradient === null) return null;
  const nothing: Height = { value: 0, error: 0 };
  const intercept = heightFarOut((x) => leftOver(curve, x, gradient, nothing), side, MOST_INTERCEPT_ERROR);
  if (intercept === null || liesOnLine(curve, side, gradient, intercept, lastBreakOn)) return null;
  return { gradient: gradient.value, intercept: intercept.value };
}

const isSameLine = (first: Line, second: Line): boolean =>
  Math.abs(first.gradient - second.gradient) <= SAME_LINE * Math.max(1, Math.abs(first.gradient)) &&
  Math.abs(first.intercept - second.intercept) <= SAME_LINE * Math.max(1, Math.abs(first.intercept));

/** lastBreakOn: the last place on that side where the curve may have a corner or a gap. Only asked for when it is needed. */
export function findEndAsymptotes(curve: CurveLevel, lastBreakOn: (side: 1 | -1) => number): readonly EndAsymptote[] {
  const left = lineOnSide(curve, -1, lastBreakOn);
  const right = lineOnSide(curve, 1, lastBreakOn);
  if (left !== null && right !== null && isSameLine(left, right)) return [{ kind: 'end-asymptote', ...left, side: 'both' }];
  return [
    ...(left === null ? [] : [{ kind: 'end-asymptote', ...left, side: 'left' } as const]),
    ...(right === null ? [] : [{ kind: 'end-asymptote', ...right, side: 'right' } as const]),
  ];
}
