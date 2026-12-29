// Which numbers are shown exactly (spec 2.7).
import { compile } from './evaluate.ts';
import type { ExactValue, Expr } from './types.ts';

const TOLERANCE = 1e-10;
const LARGEST_WHOLE_NUMBER = 1_000_000;
const LARGEST_TOP = 24;
const LARGEST_PLAIN_TOP = 1000;
const LARGEST_BOTTOM = 12;
const SQUARE_FREE_NUMBERS = [2, 3, 5, 6, 7, 10, 11, 13, 14, 15, 17, 19];
/** 2 to 20 without the perfect powers 4, 8, 9 and 16. */
const LOGGED_NUMBERS = [2, 3, 5, 6, 7, 10, 11, 12, 13, 14, 15, 17, 18, 19, 20];
const POWERS_OF_E = [-3, -2, -1, 1, 2, 3, 4, 5];

const numberExpr = (value: number): Expr => ({ kind: 'number', value });
const eExpr: Expr = { kind: 'constant', name: 'e' };
const times = (top: number, unit: Expr): Expr => (top === 1 ? unit : { kind: 'binary', operator: 'multiply', left: numberExpr(top), right: unit });
const over = (top: Expr, bottom: number): Expr => (bottom === 1 ? top : { kind: 'binary', operator: 'divide', left: top, right: numberExpr(bottom) });

/** A form without its sign: the text and the tree of one positive value. */
interface Candidate { readonly text: string; readonly expr: Expr }

const isClose = (value: number, form: number): boolean => Math.abs(value - form) <= TOLERANCE * Math.max(1, form);

/** The first (p/q) x unit that is the value: smallest q first, so it is already cancelled down. */
function multipleOf(value: number, unit: number, largestTop: number, write: (top: number, bottom: number) => Candidate): Candidate | null {
  for (let bottom = 1; bottom <= LARGEST_BOTTOM; bottom += 1) {
    const top = Math.round((value * bottom) / unit);
    if (top >= 1 && top <= largestTop && isClose(value, (top * unit) / bottom)) return write(top, bottom);
  }
  return null;
}

const topText = (top: number, unit: string): string => (top === 1 ? unit : `${top}${unit}`);
const underText = (text: string, bottom: number): string => (bottom === 1 ? text : `${text}/${bottom}`);

/** p/q times a symbol written straight after p: 2 root 3, 5 pi/6, e/2. */
const symbolMultiple = (value: number, unit: number, symbol: string, unitExpr: Expr): Candidate | null =>
  multipleOf(value, unit, LARGEST_TOP, (top, bottom) => ({ text: underText(topText(top, symbol), bottom), expr: over(times(top, unitExpr), bottom) }));

/** The forms in the order of the spec: the first that fits wins. value is above 0. */
const FORMS: readonly ((value: number) => Candidate | null)[] = [
  (value) => {
    const whole = Math.round(value);
    return whole <= LARGEST_WHOLE_NUMBER && isClose(value, whole) ? { text: String(whole), expr: numberExpr(whole) } : null;
  },
  (value) => multipleOf(value, 1, LARGEST_PLAIN_TOP, (top, bottom) => ({ text: underText(String(top), bottom), expr: over(numberExpr(top), bottom) })),
  (value) => firstOf(SQUARE_FREE_NUMBERS, (n) => symbolMultiple(value, Math.sqrt(n), `\u221a${n}`, { kind: 'root', degree: 2, argument: numberExpr(n) })),
  (value) => symbolMultiple(value, Math.PI, '\u03c0', { kind: 'constant', name: 'pi' }),
  (value) => symbolMultiple(value, Math.E, 'e', eExpr),
  (value) => (isClose(value, 1 / Math.E) ? { text: '1/e', expr: { kind: 'binary', operator: 'divide', left: numberExpr(1), right: eExpr } } : null),
  (value) => firstOf(POWERS_OF_E, (k) => {
    if (!isClose(value, Math.E ** k)) return null;
    const exponent: Expr = k < 0 ? { kind: 'negate', operand: numberExpr(-k) } : numberExpr(k);
    return { text: `e^${k}`, expr: { kind: 'binary', operator: 'power', left: eExpr, right: exponent } };
  }),
  (value) => firstOf(LOGGED_NUMBERS, (n) => multipleOf(value, Math.log(n), LARGEST_TOP, (top, bottom) => {
    const product = top === 1 ? `ln ${n}` : `${top} ln ${n}`;
    const expr = over(times(top, { kind: 'call', name: 'ln', argument: numberExpr(n) }), bottom);
    return { text: bottom === 1 ? product : `(${product})/${bottom}`, expr };
  })),
];

function firstOf<Item>(items: readonly Item[], find: (item: Item) => Candidate | null): Candidate | null {
  for (const item of items) {
    const found = find(item);
    if (found !== null) return found;
  }
  return null;
}

export function exactFormOf(value: number): ExactValue | null {
  if (!Number.isFinite(value)) return null;
  const size = Math.abs(value);
  const found = firstOf(FORMS, (form) => form(size));
  if (found === null) return null;
  const isNegative = value < 0 && found.text !== '0';
  const expr: Expr = isNegative ? { kind: 'negate', operand: found.expr } : found.expr;
  return { text: isNegative ? `-${found.text}` : found.text, value: compile(expr, 'x', {})(0), expr };
}
