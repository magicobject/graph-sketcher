// The shared vocabulary of the whole app. Every module speaks in these types and nothing else.
// Changing this file changes the contract between work packages: only the lead does that (CLAUDE.md).

// ---------- Expressions ----------

export type VariableName = 'x' | 'y' | 't' | 'theta';

/** Letters that become sliders. Not here: e (the constant), f and g (functions), x, y, t, r (coordinates). */
export const PARAMETER_NAMES = ['a', 'b', 'c', 'd', 'h', 'k', 'm', 'n', 'p', 'q'] as const;
export type ParameterName = (typeof PARAMETER_NAMES)[number];
export type ParameterValues = Readonly<Partial<Record<ParameterName, number>>>;
/** The ends of a slider, and how far apart its stops are, counted from the left end. null means it moves freely (spec 3, E7a). */
export interface SliderRange { readonly from: number; readonly to: number; readonly step: number | null }
/** Only the sliders whose range is not the usual one, -5 to 5 with no step. */
export type SliderRanges = Readonly<Partial<Record<ParameterName, SliderRange>>>;

export type FunctionName =
  | 'sin' | 'cos' | 'tan' | 'sec' | 'cosec' | 'cot'
  | 'asin' | 'acos' | 'atan' | 'asec' | 'acosec' | 'acot'
  | 'sinh' | 'cosh' | 'tanh' | 'sech' | 'cosech' | 'coth'
  | 'asinh' | 'acosh' | 'atanh' | 'asech' | 'acosech' | 'acoth'
  | 'ln' | 'abs';

export type BinaryOperator = 'add' | 'subtract' | 'multiply' | 'divide' | 'power';

export type Expr =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'constant'; readonly name: 'pi' | 'e' }
  | { readonly kind: 'variable'; readonly name: VariableName }
  | { readonly kind: 'parameter'; readonly name: ParameterName }
  | { readonly kind: 'negate'; readonly operand: Expr }
  | { readonly kind: 'binary'; readonly operator: BinaryOperator; readonly left: Expr; readonly right: Expr }
  | { readonly kind: 'call'; readonly name: FunctionName; readonly argument: Expr }
  /** log to a base: "log x" has base 10. ln is a call, not this. */
  | { readonly kind: 'log'; readonly base: Expr; readonly argument: Expr }
  /** A real nth root, n a whole number from 2. An odd root of a negative number is real. */
  | { readonly kind: 'root'; readonly degree: number; readonly argument: Expr }
  /** operand where argument is inside domain, and no value elsewhere. How a typed domain travels with a curve (spec 2.1). */
  | { readonly kind: 'restrict'; readonly operand: Expr; readonly argument: Expr; readonly domain: Interval }
  /** f(x + 2) or g'(x): another curve in the list. Removed by expandReferences before anything is calculated. */
  | { readonly kind: 'reference'; readonly name: CurveName; readonly derivativeOrder: 0 | 1 | 2; readonly argument: Expr };

export type CurveName = 'f' | 'g';

// ---------- What a line of input means ----------

/** Ends may be -Infinity or Infinity. An infinite end is never included. */
export interface Interval {
  readonly from: number;
  readonly to: number;
  readonly includesFrom: boolean;
  readonly includesTo: boolean;
}

export type Relation = 'less' | 'lessOrEqual' | 'greater' | 'greaterOrEqual';

export type Statement =
  /** y = ..., f(x) = ..., or a bare expression in x. domain is null when none was typed. */
  | { readonly kind: 'cartesian'; readonly name: CurveName | null; readonly body: Expr; readonly domain: Interval | null }
  /** x = 3 or x = y^2: x given in terms of y. */
  | { readonly kind: 'sideways'; readonly body: Expr; readonly domain: Interval | null }
  | { readonly kind: 'polar'; readonly body: Expr; readonly domain: Interval | null }
  /** θ = π/3: a half-line from the pole. */
  | { readonly kind: 'polar-line'; readonly angle: Expr }
  | { readonly kind: 'parametric'; readonly x: Expr; readonly y: Expr; readonly domain: Interval | null }
  | { readonly kind: 'implicit'; readonly left: Expr; readonly right: Expr }
  | { readonly kind: 'region'; readonly left: Expr; readonly relation: Relation; readonly right: Expr }
  | { readonly kind: 'point'; readonly x: Expr; readonly y: Expr };

export type ParseErrorCode =
  | 'empty'
  | 'unknown-word'
  | 'unknown-symbol'
  | 'extra-bracket'
  | 'missing-value'
  | 'two-equals'
  | 'missing-equals'
  | 'bad-domain'
  | 'unsupported-form'
  | 'mixed-variables'
  | 'too-long';

export interface TextRange { readonly start: number; readonly end: number }

/** "You typed e^2x, which means (e^2)x. Did you mean e^(2x)?" */
export interface Suggestion { readonly reads: string; readonly replacement: string }

export type ParseResult =
  | { readonly ok: true; readonly statement: Statement; readonly suggestions: readonly Suggestion[] }
  | { readonly ok: false; readonly code: ParseErrorCode; readonly range: TextRange; readonly message: string };

// ---------- Numbers and geometry ----------

export type AngleUnit = 'degrees' | 'radians';

/** Returns NaN wherever the function has no real value. Never returns Infinity and never throws. */
export type RealFunction = (input: number) => number;

export interface Point { readonly x: number; readonly y: number }

/** The part of the plane on screen. */
export interface Viewport {
  readonly left: number; readonly right: number; readonly bottom: number; readonly top: number;
  readonly widthPx: number; readonly heightPx: number;
}

/** One unbroken stretch of a curve. */
export interface CurvePiece {
  readonly points: readonly Point[];
  /** 'negative-r' marks the part of a polar curve where r < 0. */
  readonly part: 'normal' | 'negative-r';
}

/** text is in the site's notation: "3/2", "π/3", "2√3", "ln 2", "e^2". Sums such as "2 + √5" are not attempted. */
export interface ExactValue { readonly text: string; readonly value: number; readonly expr: Expr }

// ---------- Features of a curve ----------

export type Feature =
  | { readonly kind: 'root'; readonly x: number; readonly touches: boolean }
  | { readonly kind: 'y-intercept'; readonly y: number }
  | { readonly kind: 'turning-point'; readonly nature: 'maximum' | 'minimum'; readonly x: number; readonly y: number }
  | { readonly kind: 'inflection'; readonly stationary: boolean; readonly x: number; readonly y: number }
  | { readonly kind: 'corner'; readonly x: number; readonly y: number }
  | { readonly kind: 'hole'; readonly x: number; readonly y: number }
  | { readonly kind: 'vertical-asymptote'; readonly x: number }
  /** y = gradient x + intercept. gradient 0 is a horizontal asymptote. */
  | { readonly kind: 'end-asymptote'; readonly gradient: number; readonly intercept: number; readonly side: 'left' | 'right' | 'both' };

export interface FeatureReport {
  readonly features: readonly Feature[];
  /** Kinds left out because there are more than 40 of them, or because they could not be searched for fully (spec 2.5). */
  readonly tooMany: readonly Feature['kind'][];
}

// ---------- Areas ----------

export type AreaRefusal = 'asymptote-in-range' | 'undefined-in-range' | 'range-not-finite' | 'not-accurate-enough';

export type AreaResult =
  | {
      readonly ok: true;
      /** Every region between the limits, left to right, split where the curve crosses the axis. */
      readonly regions: readonly AreaRegion[];
      /** Sum of the regions above the axis. Never negative. */
      readonly above: number;
      /** Sum of the sizes of the regions below the axis. Never negative. */
      readonly below: number;
      /** The value of the integral: above - below (with its sign swapped if the limits run backwards). */
      readonly integral: number;
      /** above + below. */
      readonly totalArea: number;
    }
  | { readonly ok: false; readonly reason: AreaRefusal; readonly at: number | null };

export interface AreaRegion {
  readonly from: number; readonly to: number;
  readonly side: 'above' | 'below';
  /** Never negative. */
  readonly size: number;
}

export interface StripEstimate {
  readonly estimate: number;
  /** Compared with the exact integral. */
  readonly verdict: 'overestimate' | 'underestimate' | 'equal';
}

// ---------- Transformations ----------

/** Applied in the order of the list. Factors are never 0. */
export type TransformStep =
  | { readonly kind: 'translate'; readonly right: number; readonly up: number }
  | { readonly kind: 'stretch-x'; readonly factor: number }
  | { readonly kind: 'stretch-y'; readonly factor: number }
  | { readonly kind: 'reflect-in-x-axis' }
  | { readonly kind: 'reflect-in-y-axis' }
  /** y = |f(x)| */
  | { readonly kind: 'modulus-of-output' }
  /** y = f(|x|) */
  | { readonly kind: 'modulus-of-input' }
  /** y = 1/f(x) */
  | { readonly kind: 'reciprocal' };

export interface StepDescription {
  /** What the step does to y = f(x), for example "y = f(x - 3)". */
  readonly notation: string;
  /** In exam words, for example "Translation 3 units right". */
  readonly words: string;
}

// ---------- Inverses ----------

/** The function machine: what f does to x in order, and how each step is undone. */
export interface MachineStep { readonly does: string; readonly undoneBy: string }

export interface InverseFormula {
  readonly formula: Expr;
  /** Empty when the formula was not found by undoing steps, or an undo step has two answers to choose from. */
  readonly machine: readonly MachineStep[];
}

// ---------- The state of the app (everything a link can hold) ----------

export type Level = 'gcse' | 'a-level' | 'further';

export type Tool =
  | { readonly kind: 'explore' }
  | { readonly kind: 'transform'; readonly steps: readonly TransformStep[] }
  /** stretchAt is any x inside the one-to-one stretch the student chose. null: none chosen. */
  | { readonly kind: 'inverse'; readonly stretchAt: number | null }
  /** chord is the distance h to the second point. null: just the tangent. */
  | { readonly kind: 'gradient'; readonly at: number; readonly chord: number | null }
  /** against is the line number of the other curve. null: the x-axis. */
  | { readonly kind: 'area'; readonly from: number; readonly to: number; readonly strips: number | null; readonly against: number | null };

export interface AppState {
  readonly level: Level;
  readonly angleUnit: AngleUnit;
  /** What was typed, at most 6 lines of at most 200 characters. */
  readonly lines: readonly string[];
  /** Which line the tool acts on (0 is the first). */
  readonly selectedLine: number;
  readonly parameters: ParameterValues;
  readonly sliderRanges: SliderRanges;
  readonly tool: Tool;
  /** null means "fit the curves". */
  readonly window: { readonly left: number; readonly right: number; readonly bottom: number; readonly top: number } | null;
  /** Exam-style sketch: no grid, only the key features labelled. */
  readonly sketchStyle: boolean;
  /** Leaves out the parts of polar curves where r < 0, instead of drawing them dashed. */
  readonly hidesNegativeR: boolean;
}
