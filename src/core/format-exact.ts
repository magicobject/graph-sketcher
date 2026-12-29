// Which numbers are shown exactly (spec 2.7).
import { compile } from './evaluate.ts';
import type { ExactValue, Expr } from './types.ts';

/** Never loosen this. If a list of forms makes an ordinary number look exact, shorten the list. */
const TOLERANCE = 1e-12;
const LARGEST_WHOLE_NUMBER = 1_000_000;
const SQUARE_FREE_NUMBERS = [2, 3, 5, 6, 7, 10, 11, 13, 14, 15, 17, 19, 21];
/** 2 to 20 without the perfect powers 4, 8, 9 and 16. */
const LOGGED_NUMBERS = [2, 3, 5, 6, 7, 10, 11, 12, 13, 14, 15, 17, 18, 19, 20];
const POWERS_OF_E = [-3, -2, -1, 1, 2, 3, 4, 5];
const LARGEST_IN_LOGGED_FRACTION = 12;

/** How large p and q may be in p/q. */
interface Limits { readonly largestTop: number; readonly largestBottom: number }
const PLAIN_FRACTION: Limits = { largestTop: 1000, largestBottom: 100 };
const ROOT_OR_PI: Limits = { largestTop: 100, largestBottom: 12 };
const WITH_E: Limits = { largestTop: 32, largestBottom: 12 };
const WITH_LN: Limits = { largestTop: 24, largestBottom: 12 };

const numberExpr = (value: number): Expr => ({ kind: 'number', value });
const eExpr: Expr = { kind: 'constant', name: 'e' };
const rootOf = (argument: Expr): Expr => ({ kind: 'root', degree: 2, argument });
const times = (top: number, unit: Expr): Expr => (top === 1 ? unit : { kind: 'binary', operator: 'multiply', left: numberExpr(top), right: unit });
const divide = (top: Expr, bottom: Expr): Expr => ({ kind: 'binary', operator: 'divide', left: top, right: bottom });
const over = (top: Expr, bottom: number): Expr => (bottom === 1 ? top : divide(top, numberExpr(bottom)));

/** A form without its sign: the text and the tree of one positive value. */
interface Candidate { readonly text: string; readonly expr: Expr }

const isClose = (value: number, form: number): boolean => Math.abs(value - form) <= TOLERANCE * Math.max(1, form);

/** The first (p/q) x unit that is the value: smallest q first, so it is in its lowest terms. */
function multipleOf(value: number, unit: number, limits: Limits, write: (top: number, bottom: number) => Candidate): Candidate | null {
  for (let bottom = 1; bottom <= limits.largestBottom; bottom += 1) {
    const top = Math.round((value * bottom) / unit);
    if (top >= 1 && top <= limits.largestTop && isClose(value, (top * unit) / bottom)) return write(top, bottom);
  }
  return null;
}

const topText = (top: number, unit: string): string => (top === 1 ? unit : `${top}${unit}`);
const underText = (text: string, bottom: number | string): string => (bottom === 1 ? text : `${text}/${bottom}`);

/** p/q times a symbol written straight after p: 2 root 3, 5 pi/6, e^2/2. */
const symbolMultiple = (value: number, unit: number, symbol: string, unitExpr: Expr, limits: Limits): Candidate | null =>
  multipleOf(value, unit, limits, (top, bottom) => ({ text: underText(topText(top, symbol), bottom), expr: over(times(top, unitExpr), bottom) }));

/** p/q divided by a symbol, which then goes underneath with q: 4/e^2, 1/(2e), 1/root e. */
const symbolDivisor = (value: number, unit: number, symbol: string, unitExpr: Expr, limits: Limits): Candidate | null =>
  multipleOf(value, 1 / unit, limits, (top, bottom) => ({
    text: underText(String(top), bottom === 1 ? symbol : `(${bottom}${symbol})`),
    expr: divide(numberExpr(top), times(bottom, unitExpr)),
  }));

function firstOf<Item>(items: readonly Item[], find: (item: Item) => Candidate | null): Candidate | null {
  for (const item of items) {
    const found = find(item);
    if (found !== null) return found;
  }
  return null;
}

function powerOfEMultiple(value: number, power: number): Candidate | null {
  const size = Math.abs(power);
  const symbol = size === 1 ? 'e' : `e^${size}`;
  const expr: Expr = size === 1 ? eExpr : { kind: 'binary', operator: 'power', left: eExpr, right: numberExpr(size) };
  return power > 0 ? symbolMultiple(value, Math.E ** size, symbol, expr, WITH_E) : symbolDivisor(value, Math.E ** size, symbol, expr, WITH_E);
}

function loggedNumberMultiple(value: number, logged: number): Candidate | null {
  return multipleOf(value, Math.log(logged), WITH_LN, (top, bottom) => {
    const product = top === 1 ? `ln ${logged}` : `${top} ln ${logged}`;
    const expr = over(times(top, { kind: 'call', name: 'ln', argument: numberExpr(logged) }), bottom);
    return { text: bottom === 1 ? product : `(${product})/${bottom}`, expr };
  });
}

/** ln(p/q) for p above q. Its sign is already off, so ln(2/3) arrives here as ln(3/2). */
function logOfFraction(value: number): Candidate | null {
  for (let bottom = 1; bottom <= LARGEST_IN_LOGGED_FRACTION; bottom += 1) {
    const top = Math.round(Math.exp(value) * bottom);
    if (top > bottom && top <= LARGEST_IN_LOGGED_FRACTION && isClose(value, Math.log(top / bottom))) {
      return { text: `ln(${top}/${bottom})`, expr: { kind: 'call', name: 'ln', argument: divide(numberExpr(top), numberExpr(bottom)) } };
    }
  }
  return null;
}

/** The forms in the order of the spec: the first that fits wins. value is 0 or above. */
const FORMS: readonly ((value: number) => Candidate | null)[] = [
  (value) => {
    const whole = Math.round(value);
    return whole <= LARGEST_WHOLE_NUMBER && isClose(value, whole) ? { text: String(whole), expr: numberExpr(whole) } : null;
  },
  (value) => multipleOf(value, 1, PLAIN_FRACTION, (top, bottom) => ({ text: underText(String(top), bottom), expr: over(numberExpr(top), bottom) })),
  (value) => firstOf(SQUARE_FREE_NUMBERS, (n) => symbolMultiple(value, Math.sqrt(n), `\u221a${n}`, rootOf(numberExpr(n)), ROOT_OR_PI)),
  (value) => symbolMultiple(value, Math.PI, '\u03c0', { kind: 'constant', name: 'pi' }, ROOT_OR_PI),
  (value) => firstOf(POWERS_OF_E, (power) => powerOfEMultiple(value, power)),
  (value) => symbolMultiple(value, Math.sqrt(Math.E), '\u221ae', rootOf(eExpr), WITH_E),
  (value) => symbolDivisor(value, Math.sqrt(Math.E), '\u221ae', rootOf(eExpr), WITH_E),
  (value) => firstOf(LOGGED_NUMBERS, (logged) => loggedNumberMultiple(value, logged)),
  logOfFraction,
];

export function exactFormOf(value: number): ExactValue | null {
  if (!Number.isFinite(value)) return null;
  const size = Math.abs(value);
  const found = firstOf(FORMS, (form) => form(size));
  if (found === null) return null;
  const isNegative = value < 0 && found.text !== '0';
  const expr: Expr = isNegative ? { kind: 'negate', operand: found.expr } : found.expr;
  return { text: isNegative ? `-${found.text}` : found.text, value: compile(expr, 'x', {})(0), expr };
}
