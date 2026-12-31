// KNOWN FAULTS IN THE APP, found by the property tests and not yet fixed. Each entry is one exact input: the tree as
// show() in support.ts writes it. Any other input that fails, even in the same way, is a new fault and fails the tests.
// known-faults.test.ts says how many there are and checks that each still happens. When one is fixed, take it out.

export interface KnownFault {
  /** The whole tree that failed, as show() writes it. It may hold what cannot be typed, such as a sixth root. */
  readonly input: string;
  /** A line a student could type that does it. */
  readonly typed: string;
  /** What known-faults.test.ts looks for: a feature with no height, or a minimum where the curve has no value. */
  readonly symptom: 'feature-with-no-height' | 'minimum-at-a-hole';
  readonly reason: string;
}

// All are one kind of curve: it oscillates without end as x comes to the edge of its domain, and features near that edge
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
];
