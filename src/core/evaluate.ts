import type { AngleUnit, BinaryOperator, Expr, FunctionName, Interval, ParameterValues, RealFunction, VariableName } from './types.ts';

/** Below this, cos or sin counts as zero, so tan, sec, cot and cosec have no value (spec 2.3). */
const NEAR_ZERO_TOLERANCE = 1e-12;

/** Below this, 1/x is so large that its inverse hyperbolic function is worked out from ln 2 - ln |x| instead. */
const TINY_MAGNITUDE_LIMIT = 1e-300;

/** Rounding grows with the angle, so a value that should be zero can be this far from zero (spec 2.3). */
function isNearZero(sineOrCosine: number, angleRadians: number): boolean {
  return Math.abs(sineOrCosine) < Math.max(NEAR_ZERO_TOLERANCE, 4 * Number.EPSILON * Math.abs(angleRadians));
}

/** Turns an answer that is infinite into NaN, so NaN spreads and Infinity never reaches a caller (spec 2.3). */
function checked(value: number): number {
  return Number.isFinite(value) ? value : NaN;
}

/** A value that takes the variable's current value(s). Built once by buildEvaluator, then called many times. */
type Evaluator = (first: number, second: number) => number;

/** Which variables the two arguments of an Evaluator stand for. Anything else has no value. */
interface VariableSlots {
  readonly first: VariableName;
  readonly second: VariableName | null;
}

/** A fraction of two whole numbers, cancelled down, with a positive denominator. */
interface ExactFraction {
  readonly numerator: number;
  readonly denominator: number;
}

const FUNCTION_ON_RADIANS: Readonly<Record<FunctionName, (value: number) => number>> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: (angleRadians) => {
    const cosine = Math.cos(angleRadians);
    return isNearZero(cosine, angleRadians) ? NaN : Math.sin(angleRadians) / cosine;
  },
  sec: (angleRadians) => {
    const cosine = Math.cos(angleRadians);
    return isNearZero(cosine, angleRadians) ? NaN : 1 / cosine;
  },
  cosec: (angleRadians) => {
    const sine = Math.sin(angleRadians);
    return isNearZero(sine, angleRadians) ? NaN : 1 / sine;
  },
  cot: (angleRadians) => {
    const sine = Math.sin(angleRadians);
    return isNearZero(sine, angleRadians) ? NaN : Math.cos(angleRadians) / sine;
  },
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  asec: inverseSecant,
  acosec: (value) => Math.asin(1 / value),
  acot: inverseCotangent,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sech: (value) => 1 / Math.cosh(value),
  cosech: (value) => 1 / Math.sinh(value),
  coth: (value) => 1 / Math.tanh(value),
  asinh: Math.asinh,
  acosh: Math.acosh,
  atanh: Math.atanh,
  asech: inverseSechant,
  acosech: inverseCosech,
  acoth: inverseCotanh,
  ln: Math.log,
  abs: Math.abs,
};

/** Between 0 and pi: the branch that goes through pi/2 at 0, not the one that jumps there. */
function inverseCotangent(value: number): number {
  if (value === 0) return Math.PI / 2;
  return value > 0 ? Math.atan(1 / value) : Math.atan(1 / value) + Math.PI;
}

/** Between 0 and pi/2 for x >= 1, and pi minus that for x <= -1. Written as atan so it keeps its accuracy just above 1. */
function inverseSecant(value: number): number {
  const magnitude = Math.abs(value);
  if (!(magnitude >= 1)) return NaN;
  const angleFromZero = Math.atan(Math.sqrt(magnitude - 1) * Math.sqrt(magnitude + 1));
  return value > 0 ? angleFromZero : Math.PI - angleFromZero;
}

/** acosh(1/x) for 0 < x <= 1, written so that it keeps its accuracy just below 1. */
function inverseSechant(value: number): number {
  if (!(value > 0) || value > 1) return NaN;
  if (value < TINY_MAGNITUDE_LIMIT) return Math.LN2 - Math.log(value);
  return Math.log1p(((1 - value) + Math.sqrt((1 - value) * (1 + value))) / value);
}

/** asinh(1/x), with the sign of x, written from ln 2 - ln |x| when x is so small that 1/x would overflow. */
function inverseCosech(value: number): number {
  if (value === 0) return NaN;
  const magnitude = Math.abs(value);
  if (magnitude < TINY_MAGNITUDE_LIMIT) return Math.sign(value) * (Math.LN2 - Math.log(magnitude));
  return Math.asinh(1 / value);
}

/** atanh(1/x) for |x| > 1, written so that it keeps its accuracy just above 1. */
function inverseCotanh(value: number): number {
  const magnitude = Math.abs(value);
  if (!(magnitude > 1)) return NaN;
  const halfLogarithm = 0.5 * Math.log1p(2 / (magnitude - 1));
  return value > 0 ? halfLogarithm : -halfLogarithm;
}

/** Bases 10 and 2 have their own functions, so that log 1000 is exactly 3. A base must be positive and not 1 (spec 2.3). */
function logarithm(base: number, value: number): number {
  if (!(base > 0) || base === 1) return NaN;
  if (base === 10) return Math.log10(value);
  if (base === 2) return Math.log2(value);
  return Math.log(value) / Math.log(base);
}

/** The nth root, real for a negative number only when n is odd (spec 2.3). */
function realRoot(value: number, degree: number): number {
  if (degree === 2) return Math.sqrt(value);
  if (degree === 3) return Math.cbrt(value);
  if (value >= 0) return Math.pow(value, 1 / degree);
  if (degree % 2 === 0) return NaN;
  return -Math.pow(-value, 1 / degree);
}

/** A power whose exponent has no variable: the exponent is worked out first, and a fraction is cancelled down. */
function powerWithFixedExponent(base: number, exponentValue: number, fraction: ExactFraction | null): number {
  if (Number.isNaN(base)) return NaN;
  if (base >= 0 || Number.isInteger(exponentValue)) return checked(Math.pow(base, exponentValue));
  if (fraction === null || fraction.denominator % 2 === 0) return NaN;
  const magnitude = checked(Math.pow(-base, fraction.numerator / fraction.denominator));
  return Math.abs(fraction.numerator) % 2 === 1 ? -magnitude : magnitude;
}

/** A power whose exponent has a variable in it: a negative base has no value (spec 2.3). */
function powerWithVariableExponent(base: number, exponent: number): number {
  if (Number.isNaN(base) || base < 0) return NaN;
  return checked(Math.pow(base, exponent));
}

/** Whether a value is inside an interval. An infinite end is never included. */
function isInsideInterval(value: number, interval: Interval): boolean {
  const isAfterStart = interval.includesFrom && Number.isFinite(interval.from) ? value >= interval.from : value > interval.from;
  const isBeforeEnd = interval.includesTo && Number.isFinite(interval.to) ? value <= interval.to : value < interval.to;
  return isAfterStart && isBeforeEnd;
}

/** Whole-number literal, possibly negated. Null for anything else. */
function wholeNumberLiteralOf(expr: Expr): number | null {
  if (expr.kind === 'number') return Number.isInteger(expr.value) ? expr.value : null;
  if (expr.kind === 'negate') {
    const inner = wholeNumberLiteralOf(expr.operand);
    return inner === null ? null : -inner;
  }
  return null;
}

function greatestCommonDivisor(first: number, second: number): number {
  let remainder = Math.abs(second);
  let rest = Math.abs(first);
  while (remainder !== 0) [rest, remainder] = [remainder, rest % remainder];
  return rest;
}

function cancelledFraction(numerator: number, denominator: number): ExactFraction {
  const divisor = greatestCommonDivisor(numerator, denominator);
  const sign = denominator < 0 ? -1 : 1;
  return { numerator: (sign * numerator) / divisor, denominator: (sign * denominator) / divisor };
}

/** The exponent as a fraction of two whole numbers written in the expression (1/3, -2/3, (1/3)), or null. */
function exactFractionOf(expr: Expr): ExactFraction | null {
  if (expr.kind === 'negate') {
    const inner = exactFractionOf(expr.operand);
    return inner === null ? null : { numerator: -inner.numerator, denominator: inner.denominator };
  }
  if (expr.kind === 'binary' && expr.operator === 'divide') {
    const numerator = wholeNumberLiteralOf(expr.left);
    const denominator = wholeNumberLiteralOf(expr.right);
    if (numerator === null || denominator === null || denominator === 0) return null;
    return cancelledFraction(numerator, denominator);
  }
  const whole = wholeNumberLiteralOf(expr);
  return whole === null ? null : { numerator: whole, denominator: 1 };
}

/** True if any variable (x, y, t or theta) appears in the expression. */
function containsVariable(expr: Expr): boolean {
  switch (expr.kind) {
    case 'number':
    case 'constant':
    case 'parameter':
      return false;
    case 'variable':
      return true;
    case 'negate':
      return containsVariable(expr.operand);
    case 'binary':
      return containsVariable(expr.left) || containsVariable(expr.right);
    case 'call':
    case 'root':
    case 'reference':
      return containsVariable(expr.argument);
    case 'log':
      return containsVariable(expr.base) || containsVariable(expr.argument);
    case 'restrict':
      return containsVariable(expr.operand) || containsVariable(expr.argument);
    default: {
      const unreachable: never = expr;
      return unreachable;
    }
  }
}

function buildVariableReader(name: VariableName, slots: VariableSlots): Evaluator {
  if (name === slots.first) return (first) => checked(first);
  if (name === slots.second) return (_first, second) => checked(second);
  return () => NaN;
}

function buildPower(baseExpr: Expr, exponentExpr: Expr, parameters: ParameterValues, slots: VariableSlots): Evaluator {
  const base = buildEvaluator(baseExpr, parameters, slots);
  const exponent = buildEvaluator(exponentExpr, parameters, slots);
  if (containsVariable(exponentExpr)) {
    return (first, second) => powerWithVariableExponent(base(first, second), exponent(first, second));
  }
  const fraction = exactFractionOf(exponentExpr);
  const exponentValue = fraction === null ? exponent(0, 0) : fraction.numerator / fraction.denominator;
  return (first, second) => powerWithFixedExponent(base(first, second), exponentValue, fraction);
}

function buildBinary(expr: Extract<Expr, { kind: 'binary' }>, parameters: ParameterValues, slots: VariableSlots): Evaluator {
  if (expr.operator === 'power') return buildPower(expr.left, expr.right, parameters, slots);
  const left = buildEvaluator(expr.left, parameters, slots);
  const right = buildEvaluator(expr.right, parameters, slots);
  const operation = OPERATION_BY_OPERATOR[expr.operator];
  return (first, second) => checked(operation(left(first, second), right(first, second)));
}

const OPERATION_BY_OPERATOR: Readonly<Record<Exclude<BinaryOperator, 'power'>, (leftValue: number, rightValue: number) => number>> = {
  add: (leftValue, rightValue) => leftValue + rightValue,
  subtract: (leftValue, rightValue) => leftValue - rightValue,
  multiply: (leftValue, rightValue) => leftValue * rightValue,
  divide: (leftValue, rightValue) => leftValue / rightValue,
};

/** Builds the nested closures for an expression once. Nothing is read from text here, only from the tree. */
function buildEvaluator(expr: Expr, parameters: ParameterValues, slots: VariableSlots): Evaluator {
  switch (expr.kind) {
    case 'number': {
      const value = checked(expr.value);
      return () => value;
    }
    case 'constant': {
      const value = expr.name === 'pi' ? Math.PI : Math.E;
      return () => value;
    }
    case 'variable':
      return buildVariableReader(expr.name, slots);
    case 'parameter': {
      // A slider with no value yet is 1 (the spec's default for a slider).
      const value = checked(parameters[expr.name] ?? 1);
      return () => value;
    }
    case 'negate': {
      const operand = buildEvaluator(expr.operand, parameters, slots);
      return (first, second) => -operand(first, second);
    }
    case 'binary':
      return buildBinary(expr, parameters, slots);
    case 'call': {
      const applyFunction = FUNCTION_ON_RADIANS[expr.name];
      const argument = buildEvaluator(expr.argument, parameters, slots);
      return (first, second) => checked(applyFunction(argument(first, second)));
    }
    case 'log': {
      const base = buildEvaluator(expr.base, parameters, slots);
      const argument = buildEvaluator(expr.argument, parameters, slots);
      return (first, second) => checked(logarithm(base(first, second), argument(first, second)));
    }
    case 'root': {
      const degree = expr.degree;
      const argument = buildEvaluator(expr.argument, parameters, slots);
      return (first, second) => checked(realRoot(argument(first, second), degree));
    }
    case 'restrict': {
      const operand = buildEvaluator(expr.operand, parameters, slots);
      const argument = buildEvaluator(expr.argument, parameters, slots);
      const domain = expr.domain;
      return (first, second) => (isInsideInterval(argument(first, second), domain) ? operand(first, second) : NaN);
    }
    case 'reference':
      // Removed by expandReferences before anything is calculated, so it has no value here.
      return () => NaN;
    default: {
      const unreachable: never = expr;
      return unreachable;
    }
  }
}

/** Rewrites trig of degrees as trig of radians, so every later module works in radians only (spec 2.2). */
export function normaliseAngles(expr: Expr, unit: AngleUnit): Expr {
  if (unit === 'radians') return expr;
  return convertDegreeTrigToRadians(expr);
}

const DIRECT_TRIG_NAMES: ReadonlySet<FunctionName> = new Set<FunctionName>(['sin', 'cos', 'tan', 'sec', 'cosec', 'cot']);
const INVERSE_TRIG_NAMES: ReadonlySet<FunctionName> = new Set<FunctionName>(['asin', 'acos', 'atan', 'asec', 'acosec', 'acot']);

function convertDegreeTrigToRadians(expr: Expr): Expr {
  switch (expr.kind) {
    case 'number':
    case 'constant':
    case 'variable':
    case 'parameter':
      return expr;
    case 'negate':
      return { kind: 'negate', operand: convertDegreeTrigToRadians(expr.operand) };
    case 'binary':
      return {
        kind: 'binary',
        operator: expr.operator,
        left: convertDegreeTrigToRadians(expr.left),
        right: convertDegreeTrigToRadians(expr.right),
      };
    case 'call':
      return convertDegreeCall(expr.name, convertDegreeTrigToRadians(expr.argument));
    case 'log':
      return { kind: 'log', base: convertDegreeTrigToRadians(expr.base), argument: convertDegreeTrigToRadians(expr.argument) };
    case 'root':
      return { kind: 'root', degree: expr.degree, argument: convertDegreeTrigToRadians(expr.argument) };
    case 'restrict':
      return {
        kind: 'restrict',
        operand: convertDegreeTrigToRadians(expr.operand),
        argument: convertDegreeTrigToRadians(expr.argument),
        domain: expr.domain,
      };
    case 'reference':
      return { kind: 'reference', name: expr.name, derivativeOrder: expr.derivativeOrder, argument: convertDegreeTrigToRadians(expr.argument) };
    default: {
      const unreachable: never = expr;
      return unreachable;
    }
  }
}

/** sin(u) in degrees is sin(u x pi/180); sin^-1(u) in degrees is sin^-1(u) x 180/pi. Hyperbolic functions are not changed. */
function convertDegreeCall(name: FunctionName, argument: Expr): Expr {
  if (DIRECT_TRIG_NAMES.has(name)) {
    const argumentInRadians: Expr = { kind: 'binary', operator: 'divide', left: { kind: 'binary', operator: 'multiply', left: argument, right: { kind: 'constant', name: 'pi' } }, right: { kind: 'number', value: 180 } };
    return { kind: 'call', name, argument: argumentInRadians };
  }
  if (INVERSE_TRIG_NAMES.has(name)) {
    const inverseInDegrees: Expr = { kind: 'binary', operator: 'multiply', left: { kind: 'call', name, argument }, right: { kind: 'number', value: 180 } };
    return { kind: 'binary', operator: 'divide', left: inverseInDegrees, right: { kind: 'constant', name: 'pi' } };
  }
  return { kind: 'call', name, argument };
}

/** Builds a fast function of one variable. Built from closures: the site's security policy forbids turning text into code. */
export function compile(expr: Expr, variable: VariableName, parameters: ParameterValues): RealFunction {
  const evaluator = buildEvaluator(expr, parameters, { first: variable, second: null });
  return (input) => evaluator(input, NaN);
}

/** The same for an expression in x and y (circles, conics, regions). */
export function compileInXAndY(expr: Expr, parameters: ParameterValues): (x: number, y: number) => number {
  return buildEvaluator(expr, parameters, { first: 'x', second: 'y' });
}
