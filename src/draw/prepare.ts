// Takes each typed line along the path of spec 2.1: parse, angles to radians, f and g put in, the domain put on.
// What comes out is ready to draw or analyse; the line as typed is kept for showing back.
import { normaliseAngles, compile } from '../core/evaluate.ts';
import { expandReferences, restrictTo, substituteParameters, withParts } from '../core/references.ts';
import { parseStatement } from '../core/parse.ts';
import { defaultRange } from '../core/sample.ts';
import type { AngleUnit, CurveName, Expr, Interval, ParameterName, ParameterValues, Relation, Statement, Suggestion, TextRange } from '../core/types.ts';
import { PARAMETER_NAMES } from '../core/types.ts';

/** A curve ready for the core: angles in radians, no references left. Parameter letters are still in it. */
export type Drawable =
  | { readonly kind: 'cartesian'; readonly expr: Expr }
  | { readonly kind: 'sideways'; readonly expr: Expr; readonly domain: Interval | null }
  | { readonly kind: 'polar'; readonly expr: Expr; readonly range: Interval }
  | { readonly kind: 'polar-line'; readonly angle: number }
  | { readonly kind: 'parametric'; readonly x: Expr; readonly y: Expr; readonly range: Interval }
  | { readonly kind: 'implicit'; readonly left: Expr; readonly right: Expr }
  | { readonly kind: 'region'; readonly left: Expr; readonly relation: Relation; readonly right: Expr }
  | { readonly kind: 'point'; readonly x: number; readonly y: number };

export interface LineProblem {
  readonly message: string;
  /** The characters at fault, or null when the whole line is the trouble. */
  readonly range: TextRange | null;
}

export type PreparedLine =
  | { readonly status: 'empty' }
  | { readonly status: 'problem'; readonly problem: LineProblem }
  | {
      readonly status: 'ready';
      readonly statement: Statement;
      readonly suggestions: readonly Suggestion[];
      readonly drawable: Drawable;
      /** Slider letters this line uses, in the order of the alphabet. */
      readonly parameters: readonly ParameterName[];
      /** True when a trig function is in it that the degrees setting would change. */
      readonly hasSettableTrig: boolean;
    };

const TRIG: ReadonlySet<string> = new Set(['sin', 'cos', 'tan', 'sec', 'cosec', 'cot', 'asin', 'acos', 'atan', 'asec', 'acosec', 'acot']);
const DIRECT_TRIG: ReadonlySet<string> = new Set(['sin', 'cos', 'tan', 'sec', 'cosec', 'cot']);

/** Visits every part of an expression. */
export function visit(expr: Expr, see: (part: Expr) => void): void {
  see(expr);
  withParts(expr, (part) => {
    visit(part, see);
    return part;
  });
}

export function containsCall(expr: Expr, names: ReadonlySet<string>): boolean {
  let found = false;
  visit(expr, (part) => {
    if (part.kind === 'call' && names.has(part.name)) found = true;
  });
  return found;
}

export const hasTrig = (expr: Expr): boolean => containsCall(expr, TRIG);
export const hasWaves = (expr: Expr): boolean => containsCall(expr, DIRECT_TRIG);

function parametersIn(exprs: readonly Expr[]): readonly ParameterName[] {
  const found = new Set<ParameterName>();
  for (const expr of exprs) {
    visit(expr, (part) => {
      if (part.kind === 'parameter') found.add(part.name);
    });
  }
  return PARAMETER_NAMES.filter((name) => found.has(name));
}

/** Every expression in a statement, as typed. */
export function expressionsOf(statement: Statement): readonly Expr[] {
  switch (statement.kind) {
    case 'cartesian':
    case 'sideways':
    case 'polar': return [statement.body];
    case 'polar-line': return [statement.angle];
    case 'parametric':
    case 'point': return [statement.x, statement.y];
    case 'implicit':
    case 'region': return [statement.left, statement.right];
    default: {
      const unreachable: never = statement;
      return unreachable;
    }
  }
}

class ExpansionFailure extends Error {}

const EXPANSION_MESSAGES: Readonly<Record<'not-defined' | 'circular' | 'too-big', (name: CurveName) => string>> = {
  'not-defined': (name) => `You haven't said what ${name} is yet. Add a line ${name}(x) = ...`,
  circular: (name) => `${name} is defined using itself.`,
  'too-big': () => 'This is too long for me.',
};

function drawableOf(statement: Statement, unit: AngleUnit, parameters: ParameterValues, definitions: Readonly<Partial<Record<CurveName, Expr>>>): Drawable {
  const ready = (expr: Expr, angleUnit: AngleUnit = unit): Expr => {
    const expansion = expandReferences(normaliseAngles(expr, angleUnit), definitions);
    if (!expansion.ok) throw new ExpansionFailure(EXPANSION_MESSAGES[expansion.reason](expansion.name));
    return expansion.expr;
  };
  const constant = (expr: Expr, angleUnit: AngleUnit = unit): number => compile(ready(expr, angleUnit), 'x', parameters)(0);
  const rangeOf = (kind: 'polar' | 'parametric', asTyped: readonly Expr[], domain: Interval | null): Interval =>
    domain ?? defaultRange(kind, asTyped.map((expr) => substituteParameters(expr, parameters)), unit);
  switch (statement.kind) {
    case 'cartesian': return { kind: 'cartesian', expr: restrictTo(ready(statement.body), statement.domain) };
    case 'sideways': return { kind: 'sideways', expr: ready(statement.body), domain: statement.domain };
    // Polar angles are always radians, whatever the setting (spec 2.2).
    case 'polar': return { kind: 'polar', expr: ready(statement.body, 'radians'), range: rangeOf('polar', [statement.body], statement.domain) };
    case 'polar-line': return { kind: 'polar-line', angle: constant(statement.angle, 'radians') };
    case 'parametric': return { kind: 'parametric', x: ready(statement.x), y: ready(statement.y), range: rangeOf('parametric', [statement.x, statement.y], statement.domain) };
    case 'implicit': return { kind: 'implicit', left: ready(statement.left), right: ready(statement.right) };
    case 'region': return { kind: 'region', left: ready(statement.left), relation: statement.relation, right: ready(statement.right) };
    case 'point': return { kind: 'point', x: constant(statement.x), y: constant(statement.y) };
    default: {
      const unreachable: never = statement;
      return unreachable;
    }
  }
}

/** The curves that f and g name, with their domains already on (spec 2.1). */
function definitionsFrom(statements: readonly (Statement | null)[], unit: AngleUnit): Readonly<Partial<Record<CurveName, Expr>>> {
  const definitions: Partial<Record<CurveName, Expr>> = {};
  for (const statement of statements) {
    if (statement?.kind === 'cartesian' && statement.name !== null && definitions[statement.name] === undefined) {
      definitions[statement.name] = restrictTo(normaliseAngles(statement.body, unit), statement.domain);
    }
  }
  return definitions;
}

export function prepareLines(lines: readonly string[], unit: AngleUnit, parameters: ParameterValues): readonly PreparedLine[] {
  const results = lines.map((line) => (line.trim() === '' ? null : parseStatement(line)));
  const definitions = definitionsFrom(results.map((result) => (result?.ok === true ? result.statement : null)), unit);
  const namesSoFar = new Set<CurveName>();
  return results.map((result): PreparedLine => {
    if (result === null) return { status: 'empty' };
    if (!result.ok) return { status: 'problem', problem: { message: result.message, range: result.range } };
    const { statement, suggestions } = result;
    if (statement.kind === 'cartesian' && statement.name !== null) {
      const { name } = statement;
      if (namesSoFar.has(name)) return { status: 'problem', problem: { message: `${name} is already defined on another line. Start this one with y = instead.`, range: null } };
      namesSoFar.add(name);
    }
    try {
      const drawable = drawableOf(statement, unit, parameters, definitions);
      const typed = expressionsOf(statement);
      const expanded = typed.map((expr) => {
        const expansion = expandReferences(expr, definitions);
        return expansion.ok ? expansion.expr : expr;
      });
      return {
        status: 'ready', statement, suggestions, drawable,
        parameters: parametersIn(expanded),
        hasSettableTrig: statement.kind !== 'polar' && statement.kind !== 'polar-line' && expanded.some(hasTrig),
      };
    } catch (error) {
      if (error instanceof ExpansionFailure) return { status: 'problem', problem: { message: error.message, range: null } };
      throw error;
    }
  });
}
