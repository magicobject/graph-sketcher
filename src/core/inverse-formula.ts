// The ways an inverse might be written (spec 2.9, steps 1 to 3). None is trusted until inverse.ts has checked it.
import { compile } from './evaluate.ts';
import { toPlainText } from './format.ts';
import { exactUnlessLost, writtenNumber } from './exact-number.ts';
import { amountOf, difference, isZero, minus, over, sum, times, valueOf, type Amount } from './inverse-fractions.ts';
import { writtenFractionOf } from './differentiate.ts';
import { withParts } from './references.ts';
import { innerParts } from './trouble-spots-reading.ts';
import type { AngleUnit, BinaryOperator, Expr, FunctionName, MachineStep, ParameterValues } from './types.ts';

export interface Candidate {
  readonly formula: Expr;
  /** From the inside out. Empty when the formula was not found by undoing steps, or a step had two answers. */
  readonly machine: readonly MachineStep[];
}

/** One answer to "what was inside this step, if this came out of it?". */
interface Branch {
  readonly inside: Expr;
  /** False when the step has another answer, so there can be no machine. */
  readonly isOnlyAnswer: boolean;
}

interface Undoing {
  readonly inner: Expr;
  readonly words: MachineStep;
  readonly branches: (out: Expr) => readonly Branch[];
}

const X: Expr = { kind: 'variable', name: 'x' };
const E: Expr = { kind: 'constant', name: 'e' };
const numberExpr = (value: number): Expr => ({ kind: 'number', value });
const binary = (operator: BinaryOperator, left: Expr, right: Expr): Expr => ({ kind: 'binary', operator, left, right });
const add = (left: Expr, right: Expr): Expr => binary('add', left, right);
const subtract = (left: Expr, right: Expr): Expr => binary('subtract', left, right);
const multiply = (left: Expr, right: Expr): Expr => binary('multiply', left, right);
const divide = (left: Expr, right: Expr): Expr => binary('divide', left, right);
const power = (base: Expr, exponent: Expr): Expr => binary('power', base, exponent);
/** -(a - b) is written b - a. */
const negate = (operand: Expr): Expr =>
  operand.kind === 'binary' && operand.operator === 'subtract' ? { ...operand, left: operand.right, right: operand.left } : { kind: 'negate', operand };
const call = (name: FunctionName, argument: Expr): Expr => ({ kind: 'call', name, argument });
const rootOf = (argument: Expr, degree: number): Expr => ({ kind: 'root', degree, argument });
/** An even power of -a is that of a. */
const raised = (base: Expr, exponent: number): Expr => power(base.kind === 'negate' && exponent % 2 === 0 ? base.operand : base, numberExpr(exponent));

const step = (does: string, undoneBy: string): MachineStep => ({ does, undoneBy });
const oneAnswer = (inside: Expr): readonly Branch[] => [{ inside, isOnlyAnswer: true }];
const plusOrMinus = (inside: Expr): readonly Branch[] => [{ inside, isOnlyAnswer: false }, { inside: negate(inside), isOnlyAnswer: false }];

/** How many times x is written. A typed domain is not counted: it says where, not what. */
function countOfX(expr: Expr): number {
  if (expr.kind === 'variable') return expr.name === 'x' ? 1 : 0;
  if (expr.kind === 'restrict') return countOfX(expr.operand);
  return innerParts(expr).reduce((total, part) => total + countOfX(part), 0);
}

// ---------- The words and branches of each step ----------

function ordinal(value: number): string {
  const lastTwo = value % 100;
  const suffix = lastTwo >= 11 && lastTwo <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][value % 10] ?? 'th';
  return `${value}${suffix}`;
}

function rootName(degree: number): string {
  if (degree === 2) return 'square root';
  return degree === 3 ? 'cube root' : `take the ${ordinal(degree)} root`;
}

function powerName(exponent: number): string {
  if (exponent === 2) return 'square';
  return exponent === 3 ? 'cube' : `raise to the power ${exponent}`;
}

const logWords = (base: string): MachineStep => step(`log to base ${base}`, `${base} to the power of it`);

/** 1 over the exponent: bottom over top, with no 1 left underneath. top is NaN for an exponent that is no fraction. */
function undoneExponent(exponent: Expr, value: number, top: number, bottom: number): Expr {
  if (Number.isNaN(top)) return exactUnlessLost(1 / value)?.expr ?? divide(numberExpr(1), exponent);
  const size = Math.abs(top);
  const unsigned = size === 1 ? numberExpr(bottom) : divide(numberExpr(bottom), numberExpr(size));
  return top < 0 ? { kind: 'negate', operand: unsigned } : unsigned;
}

/** u to a power that has no x in it. */
function undoPower(base: Expr, exponent: Expr, parameters: ParameterValues): Undoing {
  const value = compile(exponent, 'x', parameters)(0);
  const written = writtenFractionOf(exponent);
  const isWhole = Number.isInteger(value);
  // p/q in lowest terms: u^(p/q) has two answers when p is even.
  const top = written?.numerator ?? (isWhole ? value : NaN);
  const bottom = written?.denominator ?? (isWhole ? 1 : NaN);
  const name = toPlainText(exponent);

  if (bottom === 1 && Math.abs(top) >= 2) {
    const size = Math.abs(top);
    const words = top < 0 ? step(`raise to the power ${name}`, `${rootName(size)} of 1 over it`) : step(powerName(size), size > 3 ? `take the ${ordinal(size)} root` : rootName(size));
    return {
      inner: base,
      words,
      branches: (out) => {
        const inside = rootOf(top < 0 ? divide(numberExpr(1), out) : out, size);
        return size % 2 === 0 ? plusOrMinus(inside) : oneAnswer(inside);
      },
    };
  }
  if (top === 1 && bottom >= 2) return { inner: base, words: step(rootName(bottom), powerName(bottom)), branches: (out) => oneAnswer(raised(out, bottom)) };
  const undone = undoneExponent(exponent, value, top, bottom);
  return {
    inner: base,
    words: step(`raise to the power ${name}`, `raise to the power ${toPlainText(undone)}`),
    branches: (out) => (top % 2 === 0 ? plusOrMinus(power(out, undone)) : oneAnswer(power(out, undone))),
  };
}

/** A number to the power u. */
function undoExponential(base: Expr, exponent: Expr): Undoing {
  const name = toPlainText(base);
  const isE = base.kind === 'constant' && base.name === 'e';
  const isTen = base.kind === 'number' && base.value === 10;
  const words = step(`${name} to the power of it`, isE ? 'ln' : `log to base ${name}`);
  return { inner: exponent, words, branches: (out) => oneAnswer(isE ? call('ln', out) : { kind: 'log', base: isTen ? numberExpr(10) : base, argument: out }) };
}

function undoBinary(expr: Extract<Expr, { kind: 'binary' }>, parameters: ParameterValues): Undoing {
  const { operator, left, right } = expr;
  const isOnLeft = countOfX(left) === 1;
  const inner = isOnLeft ? left : right;
  const other = isOnLeft ? right : left;
  const name = toPlainText(other);
  const simple = (words: MachineStep, inside: (out: Expr) => Expr): Undoing => ({ inner, words, branches: (out) => oneAnswer(inside(out)) });
  switch (operator) {
    case 'add': return simple(step(`add ${name}`, `subtract ${name}`), (out) => subtract(out, other));
    case 'subtract':
      return isOnLeft
        ? simple(step(`subtract ${name}`, `add ${name}`), (out) => add(out, other))
        : simple(step(`subtract from ${name}`, `subtract from ${name}`), (out) => subtract(other, out));
    case 'multiply': return simple(step(`multiply by ${name}`, `divide by ${name}`), (out) => divide(out, other));
    case 'divide':
      return isOnLeft
        ? simple(step(`divide by ${name}`, `multiply by ${name}`), (out) => multiply(other, out))
        : simple(step(`divide ${name} by it`, `divide ${name} by it`), (out) => divide(other, out));
    case 'power': return isOnLeft ? undoPower(left, right, parameters) : undoExponential(left, right);
    default: {
      const unreachable: never = operator;
      return unreachable;
    }
  }
}

/** The whole turns tried either way, in the order tried. */
const TURNS = [0, -1, 1, -2, 2];

/** angle + halfTurns x half a turn, or halfTurns x half a turn - angle. */
function turned(angle: Expr, halfTurns: number, isTakenFrom: boolean, unit: AngleUnit): Expr {
  const size = Math.abs(halfTurns);
  if (size === 0) return isTakenFrom ? negate(angle) : angle;
  const halfTurn: Expr = unit === 'degrees' ? numberExpr(180) : { kind: 'constant', name: 'pi' };
  const amount = unit === 'degrees' ? numberExpr(180 * size) : size === 1 ? halfTurn : multiply(numberExpr(size), halfTurn);
  if (isTakenFrom) return subtract(halfTurns < 0 ? negate(amount) : amount, angle);
  return binary(halfTurns < 0 ? 'subtract' : 'add', angle, amount);
}

/** Every angle with this sine, cosine or tangent. Only the first is the usual one for the inverse. */
function anglesOf(principal: Expr, family: 'sine' | 'cosine' | 'tangent', unit: AngleUnit, countsAsOne: boolean): readonly Branch[] {
  const branch = (turn: number, isSecond: boolean): Branch => {
    const halfTurns = family === 'tangent' ? turn : 2 * turn + (family === 'sine' && isSecond ? 1 : 0);
    return { inside: turned(principal, halfTurns, isSecond, unit), isOnlyAnswer: countsAsOne && turn === 0 && !isSecond };
  };
  return TURNS.flatMap((turn) => (family === 'tangent' ? [branch(turn, false)] : [branch(turn, false), branch(turn, true)]));
}

function undoCall(name: FunctionName, argument: Expr, unit: AngleUnit): Undoing {
  const simple = (inverseName: FunctionName, does: string, undoneBy: string): Undoing =>
    ({ inner: argument, words: step(does, undoneBy), branches: (out) => oneAnswer(call(inverseName, out)) });
  const trig = (inverseName: FunctionName, family: 'sine' | 'cosine' | 'tangent', countsAsOne: boolean): Undoing => ({
    inner: argument,
    words: step(name, `${name}^-1`),
    branches: (out) => anglesOf(call(inverseName, out), family, unit, countsAsOne),
  });
  const even = (inverseName: FunctionName): Undoing =>
    ({ inner: argument, words: step(name, `${name}^-1`), branches: (out) => plusOrMinus(call(inverseName, out)) });
  switch (name) {
    case 'sin': return trig('asin', 'sine', true);
    case 'cos': return trig('acos', 'cosine', true);
    case 'tan': return trig('atan', 'tangent', true);
    case 'sec': return trig('asec', 'cosine', false);
    case 'cosec': return trig('acosec', 'sine', false);
    case 'cot': return trig('acot', 'tangent', false);
    case 'cosh': return even('acosh');
    case 'sech': return even('asech');
    case 'abs': return { inner: argument, words: step('modulus', 'modulus'), branches: plusOrMinus };
    case 'ln': return { inner: argument, words: step('ln', 'e to the power of it'), branches: (out) => oneAnswer(power(E, out)) };
    case 'sinh': return simple('asinh', 'sinh', 'sinh^-1');
    case 'tanh': return simple('atanh', 'tanh', 'tanh^-1');
    case 'cosech': return simple('acosech', 'cosech', 'cosech^-1');
    case 'coth': return simple('acoth', 'coth', 'coth^-1');
    case 'asin': return simple('sin', 'sin^-1', 'sin');
    case 'acos': return simple('cos', 'cos^-1', 'cos');
    case 'atan': return simple('tan', 'tan^-1', 'tan');
    case 'asec': return simple('sec', 'sec^-1', 'sec');
    case 'acosec': return simple('cosec', 'cosec^-1', 'cosec');
    case 'acot': return simple('cot', 'cot^-1', 'cot');
    case 'asinh': return simple('sinh', 'sinh^-1', 'sinh');
    case 'acosh': return simple('cosh', 'cosh^-1', 'cosh');
    case 'atanh': return simple('tanh', 'tanh^-1', 'tanh');
    case 'asech': return simple('sech', 'sech^-1', 'sech');
    case 'acosech': return simple('cosech', 'cosech^-1', 'cosech');
    case 'acoth': return simple('coth', 'coth^-1', 'coth');
    default: {
      const unreachable: never = name;
      return unreachable;
    }
  }
}

function undoLog(base: Expr, argument: Expr): Undoing {
  if (countOfX(argument) === 1) {
    return { inner: argument, words: logWords(toPlainText(base)), branches: (out) => oneAnswer(power(base, out)) };
  }
  const name = toPlainText(argument);
  const words = step(`take the log of ${name} to base it`, `raise ${name} to the power 1 over it`);
  return { inner: base, words, branches: (out) => oneAnswer(power(argument, divide(numberExpr(1), out))) };
}

/** The outermost step of an expression with one x in it. null if it cannot be undone. */
function undoingOf(expr: Expr, unit: AngleUnit, parameters: ParameterValues): Undoing | null {
  switch (expr.kind) {
    case 'negate': return { inner: expr.operand, words: step('change the sign', 'change the sign'), branches: (out) => oneAnswer(negate(out)) };
    case 'binary': return undoBinary(expr, parameters);
    case 'call': return undoCall(expr.name, expr.argument, unit);
    case 'log': return undoLog(expr.base, expr.argument);
    case 'root': {
      const { degree } = expr;
      return { inner: expr.argument, words: step(rootName(degree), powerName(degree)), branches: (out) => oneAnswer(raised(out, degree)) };
    }
    case 'number':
    case 'constant':
    case 'variable':
    case 'parameter':
    case 'restrict':
    case 'reference': return null;
    default: {
      const unreachable: never = expr;
      return unreachable;
    }
  }
}

/** Step 1: undo from the outside in, taking every answer of each step in turn. */
function* undone(expr: Expr, out: Expr, machine: readonly MachineStep[] | null, unit: AngleUnit, parameters: ParameterValues): Generator<Candidate> {
  if (expr.kind === 'restrict') {
    yield* undone(expr.operand, out, machine, unit, parameters);
    return;
  }
  if (expr.kind === 'variable') {
    yield { formula: out, machine: machine ?? [] };
    return;
  }
  const undoing = undoingOf(expr, unit, parameters);
  if (undoing === null) return;
  for (const { inside, isOnlyAnswer } of undoing.branches(out)) {
    const steps = machine === null || !isOnlyAnswer ? null : [undoing.words, ...machine];
    yield* undone(undoing.inner, inside, steps, unit, parameters);
  }
}

// ---------- Steps 2 and 3: the forms where x is written more than once ----------

/** Coefficients from the constant term up, to degree 2. */
type Polynomial = readonly [Amount, Amount, Amount];
/** (a x + b) / (c x + d) */
interface Ratio { readonly a: Amount; readonly b: Amount; readonly c: Amount; readonly d: Amount }

const NONE = amountOf(0);
const UNIT = amountOf(1);

const constantOf = (expr: Expr, parameters: ParameterValues): Amount | null => (countOfX(expr) === 0 ? amountOf(compile(expr, 'x', parameters)(0)) : null);
const mapped = ([p0, p1, p2]: Polynomial, each: (amount: Amount) => Amount): Polynomial => [each(p0), each(p1), each(p2)];
const degreeOf = ([, p1, p2]: Polynomial): number => (!isZero(p2) ? 2 : !isZero(p1) ? 1 : 0);

function product(first: Polynomial, second: Polynomial): Polynomial | null {
  if (degreeOf(first) + degreeOf(second) > 2) return null;
  return [
    times(first[0], second[0]),
    sum(times(first[0], second[1]), times(first[1], second[0])),
    sum(sum(times(first[0], second[2]), times(first[1], second[1])), times(first[2], second[0])),
  ];
}

/** The expression as a polynomial in x of degree 2 or less, or null. */
function polynomialOf(expr: Expr, parameters: ParameterValues): Polynomial | null {
  const constant = constantOf(expr, parameters);
  if (constant !== null) return [constant, NONE, NONE];
  switch (expr.kind) {
    case 'variable': return [NONE, UNIT, NONE];
    case 'restrict': return polynomialOf(expr.operand, parameters);
    case 'negate': {
      const operand = polynomialOf(expr.operand, parameters);
      return operand && mapped(operand, minus);
    }
    case 'binary': {
      const left = polynomialOf(expr.left, parameters);
      const right = polynomialOf(expr.right, parameters);
      if (left === null || right === null) return null;
      if (expr.operator === 'power') {
        const exponent = degreeOf(right) === 0 ? valueOf(right[0]) : NaN;
        return exponent === 1 ? left : exponent === 2 ? product(left, left) : null;
      }
      if (expr.operator === 'add') return [sum(left[0], right[0]), sum(left[1], right[1]), sum(left[2], right[2])];
      if (expr.operator === 'subtract') return [difference(left[0], right[0]), difference(left[1], right[1]), difference(left[2], right[2])];
      if (expr.operator === 'multiply') return product(left, right);
      return degreeOf(right) === 0 && !isZero(right[0]) ? mapped(left, (amount) => over(amount, right[0])) : null;
    }
    default: return null;
  }
}

/** ax^2 + bx + c, with a not 0. */
export interface Quadratic { readonly squareCoefficient: number; readonly linearCoefficient: number; readonly constantTerm: number }

const inX = (expr: Expr): Expr => (expr.kind === 'variable' ? X : withParts(expr, inX));

/**
 * The expression as a quadratic in its one variable, worked out exactly from the way it is written, with sliders at their
 * values. null for anything else, such as |x^2 - 9|, x^2 + sin x or x^2 - x^2 + x.
 */
export function quadraticOf(expr: Expr, parameters: ParameterValues): Quadratic | null {
  const polynomial = polynomialOf(inX(expr), parameters);
  if (polynomial === null || degreeOf(polynomial) !== 2) return null;
  const [constantTerm, linearCoefficient, squareCoefficient] = [valueOf(polynomial[0]), valueOf(polynomial[1]), valueOf(polynomial[2])];
  const isFinite = [squareCoefficient, linearCoefficient, constantTerm].every(Number.isFinite);
  return isFinite ? { squareCoefficient, linearCoefficient, constantTerm } : null;
}

/** A ratio with a number added to it, taken from it, or multiplied or divided on. */
function withNumber({ a, b, c, d }: Ratio, operator: 'add' | 'subtract' | 'multiply' | 'divide', number: Amount, isNumberFirst: boolean): Ratio | null {
  switch (operator) {
    case 'add': return { a: sum(a, times(number, c)), b: sum(b, times(number, d)), c, d };
    case 'subtract':
      return isNumberFirst
        ? { a: difference(times(number, c), a), b: difference(times(number, d), b), c, d }
        : { a: difference(a, times(number, c)), b: difference(b, times(number, d)), c, d };
    case 'multiply': return { a: times(a, number), b: times(b, number), c, d };
    case 'divide': return isNumberFirst || isZero(number) ? null : { a: over(a, number), b: over(b, number), c, d };
    default: {
      const unreachable: never = operator;
      return unreachable;
    }
  }
}

/** The expression as (a x + b)/(c x + d), perhaps with a number added or multiplied on. */
function ratioOf(expr: Expr, parameters: ParameterValues): Ratio | null {
  if (expr.kind === 'restrict') return ratioOf(expr.operand, parameters);
  if (expr.kind === 'negate') {
    const operand = ratioOf(expr.operand, parameters);
    return operand && { ...operand, a: minus(operand.a), b: minus(operand.b) };
  }
  if (expr.kind !== 'binary' || expr.operator === 'power') return null;
  const { operator, left, right } = expr;
  if (operator === 'divide' && countOfX(right) > 0) {
    const top = polynomialOf(left, parameters);
    const bottom = polynomialOf(right, parameters);
    if (top === null || bottom === null || degreeOf(top) > 1 || degreeOf(bottom) !== 1) return null;
    return { a: top[1], b: top[0], c: bottom[1], d: bottom[0] };
  }
  const rightNumber = constantOf(right, parameters);
  const number = rightNumber ?? constantOf(left, parameters);
  const inner = ratioOf(rightNumber === null ? right : left, parameters);
  return number === null || inner === null ? null : withNumber(inner, operator, number, rightNumber === null);
}

/** slope x + constant, leaving out nothing terms and writing the positive term first where there is one. null if either has no short way of being written. */
function line(slope: Amount, constant: Amount): Expr | null {
  const rise = valueOf(slope);
  const height = valueOf(constant);
  const size = writtenNumber(Math.abs(rise));
  const added = writtenNumber(Math.abs(height));
  if (size === null || added === null) return null;
  if (rise === 0) return height < 0 ? negate(added.expr) : added.expr;
  const term = Math.abs(rise) === 1 ? X : multiply(size.expr, X);
  if (rise < 0 && height > 0) return subtract(added.expr, term);
  const first = rise < 0 ? negate(term) : term;
  if (height === 0) return first;
  return binary(height > 0 ? 'add' : 'subtract', first, added.expr);
}

/** Step 2: the inverse of (ax + b)/(cx + d) is (b - dx)/(cx - a), with a positive x term underneath. */
function ratioCandidates({ a, b, c, d }: Ratio): readonly Candidate[] {
  if (isZero(c) || isZero(difference(times(a, d), times(b, c)))) return [];
  const sign = amountOf(Math.sign(valueOf(c)));
  const top = line(minus(times(sign, d)), times(sign, b));
  const bottom = line(times(sign, c), minus(times(sign, a)));
  return top === null || bottom === null ? [] : [{ formula: divide(top, bottom), machine: [] }];
}

/** Step 3: complete the square. A line is the same with no square term. */
function polynomialCandidates([c, b, a]: Polynomial): readonly Candidate[] {
  if (isZero(a)) {
    const top = isZero(b) ? null : line(UNIT, minus(c));
    const bottom = writtenNumber(valueOf(b));
    return top === null || bottom === null ? [] : [{ formula: divide(top, bottom.expr), machine: [] }];
  }
  const middle = over(minus(b), times(amountOf(2), a));
  const least = difference(c, over(times(b, b), times(amountOf(4), a)));
  const scale = valueOf(a);
  const shifted = line(scale === -1 ? minus(UNIT) : UNIT, scale === -1 ? least : minus(least));
  const centre = writtenNumber(valueOf(middle));
  const divisor = writtenNumber(scale);
  if (shifted === null || centre === null || divisor === null) return [];
  const root = rootOf(Math.abs(scale) === 1 ? shifted : divide(shifted, divisor.expr), 2);
  const around = (isPlus: boolean): Expr => {
    if (isZero(middle)) return isPlus ? root : negate(root);
    return binary(isPlus ? 'add' : 'subtract', centre.expr, root);
  };
  return [{ formula: around(true), machine: [] }, { formula: around(false), machine: [] }];
}

/** Every formula worth checking, in the order of spec 2.9. */
export function* candidatesFor(expr: Expr, unit: AngleUnit, parameters: ParameterValues): Generator<Candidate> {
  const count = countOfX(expr);
  if (count === 1) yield* undone(expr, X, [], unit, parameters);
  if (count < 2) return;
  const ratio = ratioOf(expr, parameters);
  if (ratio !== null) yield* ratioCandidates(ratio);
  const polynomial = polynomialOf(expr, parameters);
  if (polynomial !== null) yield* polynomialCandidates(polynomial);
}
