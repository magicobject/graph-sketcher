// Transformations of y = f(x) (spec 2.9). Each step acts on the graph as it is after the steps before it.
import { simplify } from './differentiate.ts';
import { exactNumberExpr, exactUnlessLost } from './exact-number.ts';
import { toPlainText } from './format.ts';
import { substituteForX } from './references.ts';
import type { BinaryOperator, Expr, Point, StepDescription, TransformStep } from './types.ts';

/** A y this close to 0 is a root seen through rounding, such as sin of pi, so 1/y has nowhere to go. */
const ROOT_HEIGHT = 1e-12;

const X: Expr = { kind: 'variable', name: 'x' };
const binary = (operator: BinaryOperator, left: Expr, right: Expr): Expr => ({ kind: 'binary', operator, left, right });
const negate = (operand: Expr): Expr => ({ kind: 'negate', operand });
const modulus = (argument: Expr): Expr => ({ kind: 'call', name: 'abs', argument });

/** expr + shift, written as a subtraction when the shift is negative. */
function shiftedBy(expr: Expr, shift: number): Expr {
  if (shift === 0) return expr;
  return binary(shift > 0 ? 'add' : 'subtract', expr, exactNumberExpr(Math.abs(shift)));
}

function applyStep(curve: Expr, step: TransformStep): Expr {
  switch (step.kind) {
    case 'translate': return shiftedBy(substituteForX(curve, shiftedBy(X, -step.right)), step.up);
    case 'stretch-x': return substituteForX(curve, binary('divide', X, exactNumberExpr(step.factor)));
    case 'stretch-y': return binary('multiply', exactNumberExpr(step.factor), curve);
    case 'reflect-in-x-axis': return negate(curve);
    case 'reflect-in-y-axis': return substituteForX(curve, negate(X));
    case 'modulus-of-output': return modulus(curve);
    case 'modulus-of-input': return substituteForX(curve, modulus(X));
    case 'reciprocal': return binary('divide', { kind: 'number', value: 1 }, curve);
    default: {
      const unreachable: never = step;
      return unreachable;
    }
  }
}

/** The equation after every step, in order, simplified. Takes the expression before normaliseAngles. Numbers with an exact form keep it: \u03c0/6, not 0.5236. */
export function applySteps(expr: Expr, steps: readonly TransformStep[]): Expr {
  return simplify(steps.reduce(applyStep, expr));
}

function movedTo(point: Point, step: TransformStep): Point | null {
  const { x, y } = point;
  switch (step.kind) {
    case 'translate': return { x: x + step.right, y: y + step.up };
    case 'stretch-x': return { x: x * step.factor, y };
    case 'stretch-y': return { x, y: y * step.factor };
    case 'reflect-in-x-axis': return { x, y: -y };
    case 'reflect-in-y-axis': return { x: -x, y };
    case 'modulus-of-output': return { x, y: Math.abs(y) };
    case 'modulus-of-input': return x < 0 ? null : point;
    case 'reciprocal': return Math.abs(y) < ROOT_HEIGHT ? null : { x, y: 1 / y };
    default: {
      const unreachable: never = step;
      return unreachable;
    }
  }
}

/** Where a point of y = f(x) goes. null when it disappears (f(|x|) drops x < 0, and 1/f(x) drops the roots). */
export function movePoint(point: Point, step: TransformStep): Point | null {
  const moved = movedTo(point, step);
  return moved !== null && Number.isFinite(moved.x) && Number.isFinite(moved.y) ? moved : null;
}

/** A number in words: its exact form, or else 2 decimal places (2 figures if that would show nothing). */
function numberText(value: number): string {
  const exact = exactUnlessLost(value);
  if (exact !== null) return exact.text;
  const rounded = value.toFixed(2);
  return Number(rounded) === 0 ? value.toPrecision(2) : rounded;
}

const unitsOf = (distance: number): string => {
  const written = numberText(Math.abs(distance));
  return `${written} ${written === '1' ? 'unit' : 'units'}`;
};

function describeTranslation(right: number, up: number): StepDescription {
  const inside = right === 0 ? 'x' : `x ${right > 0 ? '-' : '+'} ${numberText(Math.abs(right))}`;
  const after = up === 0 ? '' : ` ${up > 0 ? '+' : '-'} ${numberText(Math.abs(up))}`;
  const moves = [
    ...(right === 0 ? [] : [`${unitsOf(right)} ${right > 0 ? 'right' : 'left'}`]),
    ...(up === 0 ? [] : [`${unitsOf(up)} ${up > 0 ? 'up' : 'down'}`]),
  ];
  return { notation: `y = f(${inside})${after}`, words: `Translation ${moves.length === 0 ? unitsOf(0) : moves.join(' and ')}` };
}

/** What goes inside f( ) for a stretch in x: x divided by the factor. */
function stretchedArgument(factor: number): string {
  const exact = exactUnlessLost(factor);
  if (exact !== null) return toPlainText(simplify(binary('divide', X, exact.expr)));
  const reciprocal = exactUnlessLost(1 / factor);
  if (reciprocal !== null) return toPlainText(simplify(binary('multiply', reciprocal.expr, X)));
  return `${numberText(1 / factor)}x`;
}

/** What is written in front of f(x) for a stretch in y. Anything but a plain number, \u03c0 or e is bracketed. */
function coefficientText(factor: number): string {
  const size = numberText(Math.abs(factor));
  const sign = factor < 0 ? '-' : '';
  if (size === '1') return sign;
  return /^(\d+(\.\d+)?|\u03c0|e)$/.test(size) ? `${sign}${size}` : `${sign}(${size})`;
}

export function describeStep(step: TransformStep): StepDescription {
  switch (step.kind) {
    case 'translate': return describeTranslation(step.right, step.up);
    case 'stretch-x': return { notation: `y = f(${stretchedArgument(step.factor)})`, words: `Stretch parallel to the x-axis, scale factor ${numberText(step.factor)}` };
    case 'stretch-y': return { notation: `y = ${coefficientText(step.factor)}f(x)`, words: `Stretch parallel to the y-axis, scale factor ${numberText(step.factor)}` };
    case 'reflect-in-x-axis': return { notation: 'y = -f(x)', words: 'Reflection in the x-axis' };
    case 'reflect-in-y-axis': return { notation: 'y = f(-x)', words: 'Reflection in the y-axis' };
    case 'modulus-of-output': return { notation: 'y = |f(x)|', words: 'The parts below the x-axis are reflected in it' };
    case 'modulus-of-input': return { notation: 'y = f(|x|)', words: 'The part right of the y-axis is kept and reflected in it' };
    case 'reciprocal': return { notation: 'y = 1/f(x)', words: 'Reciprocal: each y becomes 1/y' };
    default: {
      const unreachable: never = step;
      return unreachable;
    }
  }
}
