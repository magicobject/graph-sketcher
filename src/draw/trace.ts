// The dot that runs along a curve (spec 3, E8 and P5): where it is, what it reads, and how it stops at features.
import { compile } from '../core/evaluate.ts';
import type { ParameterValues, Point } from '../core/types.ts';
import { writeHeight, type AsymptoteLine, type LineFeatures } from './features.ts';
import { coordinates, shown, writeValue } from './numbers.ts';
import type { PreparedLine } from './prepare.ts';

type Ready = Extract<PreparedLine, { status: 'ready' }>;

export interface TraceReading {
  readonly x: number;
  readonly y: number;
  /** "(2, 0)" */
  readonly where: string;
  /** What the label on the graph may say, longest first. */
  readonly labels: readonly string[];
  /** For the panel and a screen reader. */
  readonly words: string;
}

/** Which letter the dot moves along, or null for a curve that cannot be traced. */
export function traceLetter(prepared: PreparedLine): 'x' | 'y' | '\u03b8' | 't' | null {
  if (prepared.status !== 'ready') return null;
  switch (prepared.drawable.kind) {
    case 'cartesian': return 'x';
    case 'sideways': return 'y';
    case 'polar': return '\u03b8';
    case 'parametric': return 't';
    case 'polar-line':
    case 'implicit':
    case 'region':
    case 'point': return null;
    default: {
      const unreachable: never = prepared.drawable;
      return unreachable;
    }
  }
}

/** cos(pi/2) comes out as 6 x 10^-17: a part that small beside the radius is the computer's 0, not a number to show. */
const withoutNoise = (part: number, radius: number): number => (Math.abs(part) <= Math.abs(radius) * 1e-12 ? 0 : part);

export function traceReading(prepared: Ready, parameters: ParameterValues, at: number, asymptotes: readonly AsymptoteLine[] = []): TraceReading | null {
  const { drawable } = prepared;
  const reading = (x: number, y: number, writtenX = writeValue(x), writtenY = writeValue(y), lead = ''): TraceReading | null => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const where = coordinates(writtenX, writtenY);
    const full = lead === '' ? where : `${lead}, (x, y) = ${where}`;
    return { x, y, where, labels: lead === '' ? [where] : [full, lead], words: full };
  };
  switch (drawable.kind) {
    case 'cartesian': {
      const y = compile(drawable.expr, 'x', parameters)(at);
      return Number.isFinite(y) ? reading(at, y, writeValue(at), writeHeight(drawable.expr, parameters, at, y, asymptotes)) : null;
    }
    case 'sideways': return reading(compile(drawable.expr, 'y', parameters)(at), at);
    case 'polar': {
      const r = compile(drawable.expr, 'theta', parameters)(at);
      const lead = `(r, \u03b8) = (${shown(writeValue(r))}, ${shown(writeValue(at))})`;
      return Number.isFinite(r) ? reading(withoutNoise(r * Math.cos(at), r), withoutNoise(r * Math.sin(at), r), undefined, undefined, lead) : null;
    }
    case 'parametric': {
      const x = compile(drawable.x, 't', parameters)(at);
      const y = compile(drawable.y, 't', parameters)(at);
      return reading(x, y, undefined, undefined, `t = ${shown(writeValue(at))}`);
    }
    case 'point': return reading(drawable.x, drawable.y);
    case 'polar-line':
    case 'implicit':
    case 'region': return null;
    default: {
      const unreachable: never = drawable;
      return unreachable;
    }
  }
}

/** The values of the letter at which something happens, for the dot to stop at. */
export function traceStops(prepared: PreparedLine, features: LineFeatures | null): readonly number[] {
  if (prepared.status !== 'ready' || prepared.drawable.kind !== 'cartesian' || features === null) return [];
  return [...new Set(features.spots.map((spot) => spot.x))].sort((a, b) => a - b);
}

/** A round step for moving the dot, so that the numbers read are short ones: about one pixel. */
export function traceStep(unitsPerPx: number, letter: 'x' | 'y' | '\u03b8' | 't'): number {
  if (letter === '\u03b8') return Math.PI / 180;
  const power = 10 ** Math.floor(Math.log10(unitsPerPx));
  return ([1, 2, 5, 10].find((multiple) => multiple * power >= unitsPerPx) ?? 10) * power;
}

/** The nearest whole number of steps, written without rounding noise. */
export function snapToStep(value: number, step: number): number {
  return Number((Math.round(value / step) * step).toPrecision(12));
}

/** Where the dot goes when it is moved from one place towards another: a stop on the way holds it (E8). */
export function traceMove(from: number, towards: number, stops: readonly number[], reach: number): number {
  const passed = stops.filter((stop) => (towards > from ? stop > from && stop <= towards : stop < from && stop >= towards));
  const first = towards > from ? passed[0] : passed.at(-1);
  if (first !== undefined) return first;
  const near = stops.find((stop) => Math.abs(stop - towards) <= reach);
  return near ?? towards;
}

export function pointAt(prepared: PreparedLine, parameters: ParameterValues, at: number): Point | null {
  if (prepared.status !== 'ready') return null;
  const reading = traceReading(prepared, parameters, at);
  return reading === null ? null : { x: reading.x, y: reading.y };
}
