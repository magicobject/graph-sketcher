// KNOWN FAULTS IN THE APP, found by the property tests and not yet fixed. Each entry is one exact input: the tree as
// show() in support.ts writes it. Any other input that fails, even in the same way, is a new fault and fails the tests.
// known-faults.test.ts says how many there are and checks that each still happens. When one is fixed, take it out.

export interface KnownFault {
  /** The whole tree that failed, as show() writes it. It may hold what cannot be typed, such as a sixth root. */
  readonly input: string;
  /** The smallest line a student could type that does it. */
  readonly typed: string;
  readonly reason: string;
}

const NO_CURVE_FEATURE = 'Turning points or points of inflection are labelled where there is no curve, with a height that is not a number, '
  + 'on a curve that oscillates without end near the edge of its domain.';

export const KNOWN_FAULTS: readonly KnownFault[] = [
  {
    input: 'ln(sin(ln(x)))',
    typed: 'ln(sin(ln x))',
    reason: `${NO_CURVE_FEATURE} At x = 4.72e-15, ln x is -10.5 pi, so sin(ln x) is -1 and there is no curve: a maximum is reported there.`,
  },
  {
    input: 'acosh(cosec(atanh(root6(x))))',
    typed: 'cosh^-1(cosec(tanh^-1(x^(1/6))))',
    reason: `${NO_CURVE_FEATURE} Found with PROPERTY_SEED=8 (case 849). It also calls a corner near x = 1 a minimum of height 0.`,
  },
];
