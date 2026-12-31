// How a number is written on the graph and in words (spec 3, opening, and spec 2.7): exact when there is an exact
// form, a short decimal when that reads better, and otherwise "\u2248" with 3 figures. Never a rounded number as exact.
import { recogniseExact } from '../core/format.ts';

export const MINUS_SIGN = '\u2212';
export const APPROXIMATELY = '\u2248';

/** A decimal of at most 2 places is preferred to a fraction with a bigger bottom than this (spec 3). */
const LARGEST_USUAL_BOTTOM = 12;
const SHORT_PLACES = 2;
const CLOSE = 1e-12;

export interface Written {
  /** The number alone, such as "2\u03c0" or "1.41". */
  readonly text: string;
  readonly isExact: boolean;
}

const withRealMinus = (text: string): string => text.replaceAll('-', MINUS_SIGN);

function shortDecimalOf(value: number): number | null {
  const rounded = Number(value.toFixed(SHORT_PLACES));
  const isClose = Math.abs(rounded - value) <= CLOSE * Math.max(1, Math.abs(value));
  // A tiny number that only rounds to 0 is not 0.
  return isClose && (rounded !== 0 || value === 0) ? rounded : null;
}

/** Three significant figures, with no exponent notation: "29.0", "0.00123", "1.23 \u00d7 10^7". */
function threeFigures(value: number): string {
  const text = value.toPrecision(3);
  if (!text.includes('e')) return text;
  const [mantissa = '', exponent = ''] = text.split('e');
  const power = Number(exponent);
  // Big whole numbers read better written out; very small and very big ones as a power of ten.
  if (power > 0 && power < 7) return String(Number(text));
  return `${mantissa} \u00d7 10^${power}`;
}

export function writeValue(value: number): Written {
  const exact = recogniseExact(value);
  // recogniseExact calls a number within 1e-12 of 0 "0"; that is only right for 0 itself.
  const usable = exact !== null && (exact.value !== 0 || value === 0) ? exact : null;
  const decimal = shortDecimalOf(value);
  const bottom = Number(/^-?\d+\/(\d+)$/.exec(usable?.text ?? '')?.[1] ?? 0);
  if (usable !== null && (decimal === null || bottom <= LARGEST_USUAL_BOTTOM)) return { text: withRealMinus(usable.text), isExact: true };
  if (decimal !== null) return { text: withRealMinus(String(decimal)), isExact: true };
  return { text: withRealMinus(threeFigures(value)), isExact: false };
}

/** More figures than anyone types, and fewer than a worked-out number that only looks round would need. */
const MOST_TYPED_FIGURES = 10;

/** The whole of a decimal short enough to have been typed, such as 1.2345, or null. */
function typedDecimalOf(value: number): string | null {
  if (Number(value.toPrecision(MOST_TYPED_FIGURES)) !== value) return null;
  const text = String(value);
  return text.includes('e') ? value.toFixed(20).replace(/\.?0+$/, '') : text;
}

/** A number that came from the student, such as the end of a domain (spec 3, opening): 1.2345 in full, and 1.3, not 13/10. */
export function writeTyped(value: number): Written {
  const decimal = typedDecimalOf(value);
  return decimal === null ? writeValue(value) : { text: withRealMinus(decimal), isExact: true };
}

/** Where the dot is along its curve: as typed, but with halves as fractions, like the rest of the graph. */
export const writeTraced = (value: number): Written => (Number.isInteger(value * 2) ? writeValue(value) : writeTyped(value));

/** The same, but never exact: for a curve that is only getting close to the value (spec 2.7). */
export function writeApproximately(value: number): Written {
  return { text: withRealMinus(Number.isInteger(value) ? value.toPrecision(3) : threeFigures(value)), isExact: false };
}

/** "2", "\u2248 1.41". */
export function shown({ text, isExact }: Written): string {
  return isExact ? text : `${APPROXIMATELY} ${text}`;
}

/** "(2, \u22121)", "(\u2248 1.41, 0)". */
export function coordinates(x: Written, y: Written): string {
  return `(${shown(x)}, ${shown(y)})`;
}
