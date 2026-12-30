import { containsVariable, countParts, differentiate, isGivenUp, writtenFractionOf } from './differentiate.ts';
import type { CurveName, Expr, Interval, ParameterValues } from './types.ts';

export type Expansion =
  | { readonly ok: true; readonly expr: Expr }
  | { readonly ok: false; readonly reason: 'not-defined' | 'circular' | 'too-big'; readonly name: CurveName };

/** The most parts an expression may have once references are expanded (spec 5, limits). */
const EXPANDED_PART_LIMIT = 2000;

const NEVER_NEGATIVE: Interval = { from: 0, to: Infinity, includesFrom: true, includesTo: false };

class ExpansionFailure extends Error {
  readonly reason: Extract<Expansion, { ok: false }>['reason'];
  readonly curveName: CurveName;

  constructor(reason: Extract<Expansion, { ok: false }>['reason'], curveName: CurveName) {
    super(`${curveName}: ${reason}`);
    this.reason = reason;
    this.curveName = curveName;
  }
}

/** The same expression with each inner expression replaced. Returns the original when nothing inside changed. */
export function withParts(expr: Expr, replace: (part: Expr) => Expr): Expr {
  switch (expr.kind) {
    case 'number':
    case 'constant':
    case 'variable':
    case 'parameter':
      return expr;
    case 'negate': {
      const operand = replace(expr.operand);
      return operand === expr.operand ? expr : { ...expr, operand };
    }
    case 'binary': {
      const left = replace(expr.left);
      const right = replace(expr.right);
      return left === expr.left && right === expr.right ? expr : { ...expr, left, right };
    }
    case 'call':
    case 'root':
    case 'reference': {
      const argument = replace(expr.argument);
      return argument === expr.argument ? expr : { ...expr, argument };
    }
    case 'log': {
      const base = replace(expr.base);
      const argument = replace(expr.argument);
      return base === expr.base && argument === expr.argument ? expr : { ...expr, base, argument };
    }
    case 'restrict': {
      const operand = replace(expr.operand);
      const argument = replace(expr.argument);
      return operand === expr.operand && argument === expr.argument ? expr : { ...expr, operand, argument };
    }
    default: {
      const unreachable: never = expr;
      return unreachable;
    }
  }
}

/** A power that has no value for a negative base, whatever the exponent now looks like (spec 2.3). */
function withBaseNeverNegative(powerExpr: Extract<Expr, { kind: 'binary' }>): Expr {
  const base = powerExpr.left;
  return { ...powerExpr, left: { kind: 'restrict', operand: base, argument: base, domain: NEVER_NEGATIVE } };
}

/** Puts an expression in place of x. */
export function substituteForX(body: Expr, replacement: Expr): Expr {
  const done = new Map<Expr, Expr>();
  const substitute = (expr: Expr): Expr => {
    let result = done.get(expr);
    if (result !== undefined) return result;
    result = expr.kind === 'variable' && expr.name === 'x' ? replacement : withParts(expr, substitute);
    // x^x has no value at -2. f(-2) must not gain one just because no x is left in the exponent (spec 2.3).
    if (
      result.kind === 'binary' && result.operator === 'power' &&
      expr.kind === 'binary' && containsVariable(expr.right) && !containsVariable(result.right)
    ) {
      result = withBaseNeverNegative(result);
    }
    done.set(expr, result);
    return result;
  };
  return substitute(body);
}

/** Replaces f(...) and g(...) with the curve they name. Everything must have been through normaliseAngles first (spec 2.1). */
export function expandReferences(expr: Expr, definitions: Readonly<Partial<Record<CurveName, Expr>>>): Expansion {
  /** Each curve and derivative is worked out once however often it is used. Only successes are kept. */
  const bodies = new Map<string, Expr>();

  /** The named curve, or its first or second derivative, with no references left in it. */
  const bodyOfCurve = (name: CurveName, derivativeOrder: 0 | 1 | 2, namesBeingExpanded: readonly CurveName[]): Expr => {
    const definition = definitions[name];
    if (definition === undefined) throw new ExpansionFailure('not-defined', name);
    if (namesBeingExpanded.includes(name)) throw new ExpansionFailure('circular', name);
    const key = `${name} ${derivativeOrder}`;
    let body = bodies.get(key);
    if (body === undefined) {
      if (derivativeOrder === 0) {
        body = expand(definition, [...namesBeingExpanded, name]);
      } else {
        body = differentiate(bodyOfCurve(name, derivativeOrder === 2 ? 1 : 0, namesBeingExpanded), 'x');
        if (isGivenUp(body)) throw new ExpansionFailure('too-big', name);
      }
      bodies.set(key, body);
    }
    return body;
  };

  /** The derived curves as they are put into a line: f' + 0 x f. Kept so that copies share one expression. */
  const blankedBodies = new Map<string, Expr>();

  /**
   * A derivative can have values where its curve has none (1/x for ln x), so adding 0 times the curve leaves it
   * blank there (spec 2.4). simplify keeps that term unless the curve certainly has a value everywhere.
   */
  const bodyAsPutIn = (name: CurveName, derivativeOrder: 0 | 1 | 2, namesBeingExpanded: readonly CurveName[]): Expr => {
    const derivative = bodyOfCurve(name, derivativeOrder, namesBeingExpanded);
    if (derivativeOrder === 0) return derivative;
    const key = `${name} ${derivativeOrder}`;
    let blanked = blankedBodies.get(key);
    if (blanked === undefined) {
      const curve = bodyOfCurve(name, 0, namesBeingExpanded);
      const nothing: Expr = { kind: 'binary', operator: 'multiply', left: { kind: 'number', value: 0 }, right: curve };
      blanked = { kind: 'binary', operator: 'add', left: derivative, right: nothing };
      blankedBodies.set(key, blanked);
    }
    return blanked;
  };

  /** The last curve put in, which is the one to name if the whole becomes too long. */
  let latestName: CurveName = 'f';

  const checkSize = (result: Expr): Expr => {
    if (countParts(result) > EXPANDED_PART_LIMIT) throw new ExpansionFailure('too-big', latestName);
    return result;
  };

  const expand = (part: Expr, namesBeingExpanded: readonly CurveName[]): Expr => {
    if (part.kind !== 'reference') {
      const result = withParts(part, (inner) => expand(inner, namesBeingExpanded));
      return result === part ? part : checkSize(result);
    }
    const { name, derivativeOrder } = part;
    const argument = expand(part.argument, namesBeingExpanded);
    const body = bodyAsPutIn(name, derivativeOrder, namesBeingExpanded);
    latestName = name;
    // f(x) is the curve itself. Sharing it, not copying it, lets each later step work it out once.
    const isPlainX = argument.kind === 'variable' && argument.name === 'x';
    return checkSize(isPlainX ? body : substituteForX(body, argument));
  };

  try {
    return { ok: true, expr: expand(expr, []) };
  } catch (error) {
    if (error instanceof ExpansionFailure) return { ok: false, reason: error.reason, name: error.curveName };
    throw error;
  }
}

/** Wraps a curve in x with its typed domain. null leaves it as it is. */
export function restrictTo(expr: Expr, domain: Interval | null): Expr {
  return domain === null ? expr : { kind: 'restrict', operand: expr, argument: { kind: 'variable', name: 'x' }, domain };
}

/** Puts each slider's value into the expression, 1 for a slider with no value set (spec 2.4). Not simplified. */
export function substituteParameters(expr: Expr, parameters: ParameterValues): Expr {
  const done = new Map<Expr, Expr>();
  const substitute = (part: Expr): Expr => {
    let result = done.get(part);
    if (result !== undefined) return result;
    if (part.kind === 'parameter') {
      const value = parameters[part.name] ?? 1;
      const size: Expr = { kind: 'number', value: Math.abs(value) };
      result = value < 0 ? { kind: 'negate', operand: size } : size;
    } else {
      result = withParts(part, substitute);
      // With a = 1, x^(a/3) must not become x^(1/3), which has values for negative x that x^(a/3) does not.
      if (
        result.kind === 'binary' && result.operator === 'power' && part.kind === 'binary' &&
        writtenFractionOf(part.right) === null && (writtenFractionOf(result.right)?.denominator ?? 1) !== 1
      ) {
        result = withBaseNeverNegative(result);
      }
    }
    done.set(part, result);
    return result;
  };
  return substitute(expr);
}
