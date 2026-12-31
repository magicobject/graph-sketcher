// KNOWN FAULTS IN THE APP, found by the property tests and not yet fixed: exact inputs (the tree as show() in support.ts
// writes it) and one narrow kind, at the end. Any other input that fails is a new fault and fails the tests.
// known-faults.test.ts says how many there are and checks that each input still happens. When it is fixed, take it out.
import type { Expr, FunctionName } from '../../src/core/types.ts';
import { partsOf } from './generator.ts';

export interface KnownFault {
  /** The whole tree that failed, as show() writes it. It may hold what cannot be typed, such as a sixth root. */
  readonly input: string;
  /** A line a student could type that does it. */
  readonly typed: string;
  /** What known-faults.test.ts looks for: a feature with no height, a minimum where the curve has no value, a root where f is far from 0, or a tidied curve with a value at 0 where the typed one has none. */
  readonly symptom: 'feature-with-no-height' | 'minimum-at-a-hole' | 'root-that-is-not-zero' | 'gap-filled-beside-a-constant';
  readonly reason: string;
}

// All but the last three are one sort of curve: it oscillates without end as x comes to the edge of its domain, and features near that edge
// are wrong. None was met with the default seed.
const NO_HEIGHT = 'Turning points or points of inflection are labelled where there is no curve, with a height that is not a number.';
const AT_A_HOLE = 'A place where the curve has no value is labelled a minimum of height 0 (and one of them a root), instead of a hole.';

export const KNOWN_FAULTS: readonly KnownFault[] = [
  {
    input: 'ln(sin(ln(x)))',
    typed: 'ln(sin(ln x))',
    symptom: 'feature-with-no-height',
    reason: `${NO_HEIGHT} At x = 4.72e-15, ln x is -10.5 pi, so sin(ln x) is -1 and there is no curve: a maximum is reported there.`,
  },
  {
    input: 'acosh(cosec(atanh(root6(x))))',
    typed: 'cosh^-1(cosec(tanh^-1(x^(1/6))))',
    symptom: 'feature-with-no-height',
    reason: `${NO_HEIGHT} It also calls a corner near x = 1 a minimum of height 0. PROPERTY_SEED=8, case 849.`,
  },
  {
    input: 'asech(subtract(multiply(sin(asech(x)), 9), 4))',
    typed: 'sech^-1(9sin(sech^-1 x) - 4)',
    symptom: 'feature-with-no-height',
    reason: `${NO_HEIGHT} PROPERTY_SEED=3, case 1815, seen only with every share at 2,000.`,
  },
  {
    input: 'sech(add(x, acosech(sin(log(3, x)))))',
    typed: 'sech(x + cosech^-1(sin(log_3 x)))',
    symptom: 'minimum-at-a-hole',
    reason: `${AT_A_HOLE} PROPERTY_SEED=1, case 1471, seen only with every share at 2,000.`,
  },
  {
    input: 'sech(acosech(sin(ln(x))))',
    typed: 'sech(cosech^-1(sin(ln x)))',
    symptom: 'minimum-at-a-hole',
    reason: `${AT_A_HOLE} The simplest form of the one above: sin(ln x) is 0 at x = e^(-12 pi), where a minimum is reported.`,
  },
  {
    input: 'cot(log(3, cosech(multiply(subtract(6, x), multiply(1, 1)))))',
    typed: 'cot(ln(6 - x))',
    symptom: 'root-that-is-not-zero',
    reason: 'A root is reported where the curve jumps from one end of the graph to the other. At x = 5.999999999999998, 6 - x is '
      + '2 to the -49, its logarithm is -10.81 pi and f is 1.48. PROPERTY_SEED=5, case 1617, has the same with f = -25.7.',
  },
  {
    input: 'tan(log(3, log(10, x)))',
    typed: 'tan(log_3(log x))',
    symptom: 'root-that-is-not-zero',
    reason: 'The same fault as the one above, beside x = 1: at x = 1.000000000000013 a root is reported where f is 92. '
      + 'Found with PROPERTY_SEED=5150.',
  },
  {
    input: 'cot(atanh(power(add(multiply(x, x), log(x, pi)), subtract(10, x))))',
    typed: 'cot(tanh^-1((x*x + log_x(pi))^(10 - x)))',
    symptom: 'root-that-is-not-zero',
    reason: 'The same fault again, beside x = 10: a root is reported at x = 10.000000000000009, where f is 19. '
      + 'Found with PROPERTY_SEED=1021.',
  },
  {
    input: 'tan(log(2, power(divide(cot((-1.5)), asec(x)), 2)))',
    typed: 'tan(log_2((cot(-1.5)/sec^-1 x)^2))',
    symptom: 'root-that-is-not-zero',
    reason: 'The same fault again, beside x = 1: at x = 1.0000000000000002 a root is reported where f is -0.71. '
      + 'Found with PROPERTY_SEED=40019.',
  },
  {
    input: 'divide(pi, subtract(f(acosech(x)), add(x, divide(divide(x, x), subtract(2, 4)))))',
    typed: 'x/x + f(1/x)',
    symptom: 'gap-filled-beside-a-constant',
    reason: 'With f(x) = 3, tidying drops the gap of x/x because f(1/x) has none at 0 either, and then 3 is put in for f(1/x): '
      + 'the tidied or stretched curve has a value at 0, where there was none. Found with PROPERTY_SEED=40003.',
  },
  // Two more of the same, as the tests met them: f is a constant, so what was written around it goes with its argument.
  {
    input: "add(add(f''(divide(cosech(x), x)), x), subtract(acot(atan(x)), divide(x, multiply(1, x))))",
    typed: 'x/x + f(1/x)',
    symptom: 'gap-filled-beside-a-constant',
    reason: "The same fault with f''(cosech(x)/x), where f is a constant. PROPERTY_SEED=50006.",
  },
  {
    input: 'subtract(add(f(divide(subtract(x, x), x)), 4), divide(x, multiply(9, x)))',
    typed: 'x/x + f(1/x)',
    symptom: 'gap-filled-beside-a-constant',
    reason: 'The same fault with f((x - x)/x), where f is a constant. PROPERTY_SEED=50012.',
  },
];

// ---------- The one known kind ----------

/**
 * One symptom on one sort of curve, so that a nightly run with a new seed is not red every few nights for the same fault:
 * a turning point or point of inflection with no height (NaN), on a curve with a trig function of a logarithm or of an
 * inverse hyperbolic function of x, which oscillates without end. Seeds 9 and 10 met it within ten seeds. Nothing else is
 * excused by it: not a wrong root, gradient, area or height that is a number, and not this on any other curve.
 */
export const KNOWN_KIND = 'a feature with no height, on a curve that oscillates without end';

/** More than this in one test is more than the fault is known to do, and fails. */
export const MOST_OF_THE_KNOWN_KIND = 3;

const TRIG: ReadonlySet<FunctionName> = new Set<FunctionName>(['sin', 'cos', 'tan', 'sec', 'cosec', 'cot']);
/** The functions of x that run off to infinity at a finite x. */
const RUNS_OFF: ReadonlySet<FunctionName> = new Set<FunctionName>(['ln', 'atanh', 'acoth', 'asech', 'acosech']);

const holds = (expr: Expr, isWanted: (part: Expr) => boolean): boolean => isWanted(expr) || partsOf(expr).some((part) => holds(part, isWanted));

const runsOff = (expr: Expr): boolean => expr.kind === 'log' || (expr.kind === 'call' && RUNS_OFF.has(expr.name));

export const oscillatesWithoutEnd = (expr: Expr): boolean =>
  holds(expr, (part) => part.kind === 'call' && TRIG.has(part.name) && holds(part.argument, runsOff));
