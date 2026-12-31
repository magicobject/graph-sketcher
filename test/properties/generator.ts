// Random expressions from the whole language of types.ts, at most 5 operations deep (f and g, put in for references, can
// make them deeper). Half are the sort a student types (built from
// patterns), half are wild: any node anywhere.
import type { BinaryOperator, CurveName, Expr, FunctionName, Interval, ParameterName, ParameterValues, VariableName } from '../../src/core/types.ts';
import { PARAMETER_NAMES } from '../../src/core/types.ts';
import { randomFor, type Random } from './random.ts';

export const CASE_COUNT = 2000;
export const POINT_COUNT = 20;
export const MOST_DEPTH = 5;

export const FUNCTION_NAMES: readonly FunctionName[] = [
  'sin', 'cos', 'tan', 'sec', 'cosec', 'cot', 'asin', 'acos', 'atan', 'asec', 'acosec', 'acot',
  'sinh', 'cosh', 'tanh', 'sech', 'cosech', 'coth', 'asinh', 'acosh', 'atanh', 'asech', 'acosech', 'acoth', 'ln', 'abs',
];
const OPERATORS: readonly BinaryOperator[] = ['add', 'subtract', 'multiply', 'divide', 'power'];

export const num = (value: number): Expr => ({ kind: 'number', value });
export const negate = (operand: Expr): Expr => ({ kind: 'negate', operand });
export const binary = (operator: BinaryOperator, left: Expr, right: Expr): Expr => ({ kind: 'binary', operator, left, right });
export const call = (name: FunctionName, argument: Expr): Expr => ({ kind: 'call', name, argument });
export const X: Expr = { kind: 'variable', name: 'x' };

export interface Case {
  readonly index: number;
  readonly flavour: 'student' | 'wild';
  readonly expr: Expr;
  /** The one variable the expression is written in. */
  readonly variable: VariableName;
  readonly parameters: ParameterValues;
  /** What f and g are, for the references in expr. */
  readonly definitions: Readonly<Record<CurveName, Expr>>;
  readonly points: readonly number[];
}

// ---------- Leaves ----------

const PLAIN_NUMBERS = [0, 1, 1, 2, 2, 2, 3, 3, 4, 5, 6, 8, 9, 10, 0.5, 0.25, 0.1, 1.5, 2.5];
const ODD_NUMBERS = [100, 1000, 1000000, 0.001, 0.0000001, 12345.678, 3.14159, 1e21];

function numberLeaf(random: Random): Expr {
  if (random.chance(0.06)) return num(random.pick(ODD_NUMBERS));
  if (random.chance(0.08)) return num(Number(random.between(0, 20).toFixed(1 + random.below(3))));
  // A negative number is not something the parser makes, but transforms do.
  const value = random.pick(PLAIN_NUMBERS);
  return num(random.chance(0.05) && value !== 0 ? -value : value);
}

function leaf(random: Random, variable: VariableName): Expr {
  const roll = random.next();
  if (roll < 0.52) return { kind: 'variable', name: variable };
  if (roll < 0.82) return numberLeaf(random);
  if (roll < 0.91) return { kind: 'constant', name: random.chance(0.5) ? 'pi' : 'e' };
  return { kind: 'parameter', name: random.pick(PARAMETER_NAMES) };
}

// ---------- Wild expressions ----------

function randomDomain(random: Random): Interval {
  const from = random.chance(0.2) ? -Infinity : random.below(9) - 5;
  const to = random.chance(0.2) ? Infinity : (Number.isFinite(from) ? from : -2) + 1 + random.below(6);
  return { from, to, includesFrom: Number.isFinite(from) && random.chance(0.5), includesTo: Number.isFinite(to) && random.chance(0.5) };
}

/** An exponent: mostly the whole numbers and fractions that people write. */
function exponent(random: Random, depth: number, variable: VariableName, mayRefer: boolean): Expr {
  const roll = random.next();
  if (roll < 0.45) return num(random.pick([2, 2, 3, 3, 4, 0, 1, 5]));
  if (roll < 0.55) return negate(num(random.pick([1, 2, 3])));
  if (roll < 0.7) {
    const fraction = binary('divide', num(random.pick([1, 1, 2, 3, 4])), num(random.pick([2, 3, 3, 4, 5, 6])));
    return random.chance(0.2) ? negate(fraction) : fraction;
  }
  return wild(random, depth, variable, mayRefer);
}

function wild(random: Random, depth: number, variable: VariableName, mayRefer: boolean): Expr {
  if (depth <= 0 || random.chance(0.22)) return leaf(random, variable);
  const inner = (): Expr => wild(random, depth - 1, variable, mayRefer);
  // The same thing twice (u/u, u - u, 0u + u, a fraction to the power 0) is where tidying has work to do, and where it
  // could fill a gap.
  if (random.chance(0.07)) {
    const repeated = inner();
    if (random.chance(0.2)) return binary('power', binary('divide', random.chance(0.5) ? num(1) : repeated, repeated), num(0));
    const other = random.chance(0.5) ? repeated : binary('multiply', numberLeaf(random), repeated);
    return binary(random.pick(['add', 'subtract', 'multiply', 'divide'] as const), repeated, other);
  }
  const roll = random.next();
  if (roll < 0.5) {
    const operator = random.pick(OPERATORS);
    return binary(operator, inner(), operator === 'power' ? exponent(random, depth - 1, variable, mayRefer) : inner());
  }
  if (roll < 0.76) return call(random.pick(FUNCTION_NAMES), inner());
  if (roll < 0.83) return negate(inner());
  if (roll < 0.88) {
    const base = random.chance(0.7) ? num(random.pick([10, 2, 3, 5])) : inner();
    return { kind: 'log', base, argument: inner() };
  }
  if (roll < 0.93) return { kind: 'root', degree: random.pick([2, 2, 3, 3, 4, 5, 6, 7]), argument: inner() };
  if (roll < 0.95) return { kind: 'restrict', operand: inner(), argument: { kind: 'variable', name: variable }, domain: randomDomain(random) };
  if (mayRefer) {
    const derivativeOrder = random.pick([0, 0, 0, 1, 2] as const);
    return { kind: 'reference', name: random.pick(['f', 'g'] as const), derivativeOrder, argument: inner() };
  }
  return call('abs', inner());
}

// ---------- Student expressions ----------

const wholeFrom = (random: Random, from: number, to: number): number => from + random.below(to - from + 1);
/** A whole number that is not 0, written with a minus sign if it is negative. */
function coefficient(random: Random): Expr {
  const size = num(random.pick([1, 2, 2, 3, 4, 5, 0.5]));
  return random.chance(0.3) ? negate(size) : size;
}
const plusConstant = (random: Random, expr: Expr): Expr =>
  random.chance(0.25) ? expr : binary(random.chance(0.5) ? 'add' : 'subtract', expr, num(wholeFrom(random, 1, 9)));
const linear = (random: Random): Expr => plusConstant(random, random.chance(0.4) ? X : binary('multiply', coefficient(random), X));
const xPower = (random: Random, degree: number): Expr => (degree === 1 ? X : binary('power', X, num(degree)));
const bracket = (random: Random): Expr => binary(random.chance(0.5) ? 'add' : 'subtract', X, num(wholeFrom(random, 1, 5)));

function polynomial(random: Random): Expr {
  const degree = wholeFrom(random, 1, 4);
  let total: Expr = random.chance(0.5) ? xPower(random, degree) : binary('multiply', coefficient(random), xPower(random, degree));
  for (let lower = degree - 1; lower >= 1; lower -= 1) {
    if (random.chance(0.5)) total = binary(random.chance(0.5) ? 'add' : 'subtract', total, binary('multiply', num(wholeFrom(random, 1, 6)), xPower(random, lower)));
  }
  return plusConstant(random, total);
}

/** One function machine step: a chain of these has x once, so it often has an inverse formula. */
function machineStep(random: Random, inside: Expr): Expr {
  const amount = num(wholeFrom(random, 1, 6));
  switch (random.below(14)) {
    case 0: return binary('add', inside, amount);
    case 1: return binary('subtract', inside, amount);
    case 2: return binary('subtract', amount, inside);
    case 3: return binary('multiply', coefficient(random), inside);
    case 4: return binary('divide', inside, amount);
    case 5: return binary('divide', amount, inside);
    case 6: return binary('power', inside, num(random.pick([2, 3, 3, 5])));
    case 7: return { kind: 'root', degree: random.pick([2, 3]), argument: inside };
    case 8: return binary('power', { kind: 'constant', name: 'e' }, inside);
    case 9: return call('ln', inside);
    case 10: return binary('power', num(random.pick([2, 10])), inside);
    case 11: return { kind: 'log', base: num(random.pick([10, 2])), argument: inside };
    case 12: return call(random.pick(['sin', 'cos', 'tan', 'asin', 'atan', 'sinh', 'cosh', 'tanh', 'asinh'] as const), inside);
    default: return call('abs', inside);
  }
}

const slider = (random: Random): Expr => ({ kind: 'parameter', name: random.pick(PARAMETER_NAMES) });
const shiftedX = (random: Random): Expr => binary('subtract', X, num(wholeFrom(random, -3, 3)));

function plainStudent(random: Random): Expr {
  switch (random.below(16)) {
    // |x|^2 and cos|x|, where tidying may take the modulus away.
    case 14: return plusConstant(random, binary('power', call('abs', random.chance(0.6) ? X : linear(random)), num(2)));
    case 15: return plusConstant(random, call('cos', call('abs', random.chance(0.6) ? X : linear(random))));
    // (x - a)^3 + b
    case 10: return plusConstant(random, binary('power', shiftedX(random), num(random.pick([2, 3, 3, 4]))));
    // A jump, as in x + |x - 1|/(x - 1).
    case 11: {
      const from = shiftedX(random);
      const step = binary('divide', call('abs', from), from);
      const base: Expr = random.chance(0.6) ? X : polynomial(random);
      return binary(random.chance(0.7) ? 'add' : 'subtract', base, random.chance(0.7) ? step : binary('multiply', X, step));
    }
    case 12: return plusConstant(random, call(random.pick(['asin', 'sinh', 'cosh'] as const), random.chance(0.6) ? X : linear(random)));
    // Sliders: ax^2 + b, a sin(bx) + c.
    case 13: {
      const inside: Expr = binary('multiply', slider(random), X);
      const shape = random.chance(0.5) ? binary('multiply', slider(random), xPower(random, 2)) : binary('multiply', slider(random), call(random.pick(['sin', 'cos'] as const), inside));
      return binary('add', shape, slider(random));
    }
    case 0: return polynomial(random);
    case 1: {
      const product = binary('multiply', bracket(random), bracket(random));
      return random.chance(0.4) ? binary('multiply', product, bracket(random)) : product;
    }
    case 2: return plusConstant(random, binary('divide', random.chance(0.5) ? num(wholeFrom(random, 1, 5)) : linear(random), random.chance(0.7) ? linear(random) : polynomial(random)));
    case 3: {
      const inside = random.chance(0.5) ? X : linear(random);
      const wave = call(random.pick(['sin', 'cos', 'sin', 'cos', 'tan', 'sec', 'cosec', 'cot'] as const), inside);
      return plusConstant(random, random.chance(0.5) ? wave : binary('multiply', coefficient(random), wave));
    }
    case 4: {
      const base: Expr = random.chance(0.7) ? { kind: 'constant', name: 'e' } : num(random.pick([2, 3, 0.5]));
      const grow = binary('power', base, random.chance(0.5) ? linear(random) : negate(xPower(random, random.pick([1, 2]))));
      return plusConstant(random, random.chance(0.6) ? grow : binary('multiply', random.chance(0.5) ? X : coefficient(random), grow));
    }
    case 5: {
      const logarithm: Expr = random.chance(0.6) ? call('ln', linear(random)) : { kind: 'log', base: num(random.pick([10, 2])), argument: linear(random) };
      return plusConstant(random, random.chance(0.6) ? logarithm : binary('multiply', X, logarithm));
    }
    case 6: return plusConstant(random, { kind: 'root', degree: random.pick([2, 2, 3]), argument: random.chance(0.6) ? linear(random) : polynomial(random) });
    case 7: return plusConstant(random, call('abs', random.chance(0.6) ? linear(random) : polynomial(random)));
    case 8: return binary(random.pick(['add', 'subtract', 'multiply'] as const), polynomial(random), call(random.pick(['sin', 'cos', 'ln', 'atan', 'tanh'] as const), X));
    default: {
      let chain: Expr = X;
      const length = wholeFrom(random, 1, 3);
      for (let step = 0; step < length; step += 1) chain = machineStep(random, chain);
      return chain;
    }
  }
}

/** A student's curve, sometimes over a domain of its own, and sometimes made from f or g. */
function student(random: Random, mayRefer: boolean): Expr {
  if (mayRefer && random.chance(0.08)) {
    const derivativeOrder = random.pick([0, 0, 1, 2] as const);
    const reference: Expr = { kind: 'reference', name: random.pick(['f', 'g'] as const), derivativeOrder, argument: random.chance(0.6) ? X : linear(random) };
    return plusConstant(random, reference);
  }
  const curve = plainStudent(random);
  return random.chance(0.08) ? { kind: 'restrict', operand: curve, argument: X, domain: randomDomain(random) } : curve;
}

// ---------- A case ----------

/** How many operations deep the tree is: x is 0, x + 1 is 1. */
export function depthOf(expr: Expr): number {
  const parts = partsOf(expr);
  return parts.length === 0 ? 0 : 1 + Math.max(...parts.map(depthOf));
}

export function partsOf(expr: Expr): readonly Expr[] {
  switch (expr.kind) {
    case 'number':
    case 'constant':
    case 'variable':
    case 'parameter': return [];
    case 'negate':
    case 'restrict': return [expr.operand];
    case 'binary': return [expr.left, expr.right];
    case 'call':
    case 'root':
    case 'reference': return [expr.argument];
    case 'log': return [expr.base, expr.argument];
    default: {
      const unreachable: never = expr;
      return unreachable;
    }
  }
}

/** Makes expressions until one is shallow enough: the patterns that write u twice can go past what was asked for. */
function withinDepth(make: () => Expr): Expr {
  for (;;) {
    const expr = make();
    if (depthOf(expr) <= MOST_DEPTH) return expr;
  }
}

const SPECIAL_POINTS = [0, 1, -1, 2, -2, 0.5, 3, -3, 10, -10, Math.PI, Math.PI / 2, -Math.PI / 2, Math.E, 100];

export function pointsFor(random: Random): readonly number[] {
  // Always 0, where most gaps a student meets are.
  const special = [0, ...Array.from({ length: 6 }, () => random.pick(SPECIAL_POINTS))];
  const near = Array.from({ length: 8 }, () => random.between(-3, 3));
  const wider = Array.from({ length: POINT_COUNT - special.length - near.length }, () => random.between(-12, 12));
  return [...special, ...near, ...wider];
}

function parameterValues(random: Random): ParameterValues {
  const values: Partial<Record<ParameterName, number>> = {};
  for (const name of PARAMETER_NAMES) if (random.chance(0.8)) values[name] = random.pick([-3, -2, -1, -0.5, 0, 0.5, 1, 2, 3, 4]);
  return values;
}

export function makeCase(index: number): Case {
  const random = randomFor('expression', index);
  const flavour = index % 2 === 0 ? 'student' : 'wild';
  const variable: VariableName = flavour === 'wild' && random.chance(0.15) ? random.pick(['y', 't', 'theta'] as const) : 'x';
  const definitions = { f: flavour === 'wild' ? wild(random, 2, variable, false) : student(random, false), g: polynomial(random) };
  const expr = withinDepth(() => (flavour === 'student' ? student(random, true) : wild(random, MOST_DEPTH, variable, variable === 'x')));
  return { index, flavour, expr, variable, parameters: parameterValues(random), definitions, points: pointsFor(random) };
}

export const corpus = (count: number = CASE_COUNT): readonly Case[] => Array.from({ length: count }, (_, index) => makeCase(index));
