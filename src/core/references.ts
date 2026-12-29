import { containsVariable, countParts, differentiate, isGivenUp } from './differentiate.ts';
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
function withParts(expr: Expr, replace: (part: Expr) => Expr): Expr {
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

/** Puts an expression in place of x. */
function substituteForX(body: Expr, replacement: Expr): Expr {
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
      result = { ...result, left: { kind: 'restrict', operand: result.left, argument: result.left, domain: NEVER_NEGATIVE } };
    }
    done.set(expr, result);
    return result;
  };
  return substitute(body);
}

/** Replaces f(...) and g(...) with the curve they name. Everything must have been through normaliseAngles first (spec 2.1). */
export function expandReferences(expr: Expr, definitions: Readonly<Partial<Record<CurveName, Expr>>>): Expansion {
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
    const definition = definitions[name];
    if (definition === undefined) throw new ExpansionFailure('not-defined', name);
    if (namesBeingExpanded.includes(name)) throw new ExpansionFailure('circular', name);
    let body = expand(definition, [...namesBeingExpanded, name]);
    latestName = name;
    for (let order = 0; order < derivativeOrder; order += 1) {
      body = differentiate(body, 'x');
      if (isGivenUp(body)) throw new ExpansionFailure('too-big', name);
    }
    return checkSize(substituteForX(body, argument));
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
export function substituteParameters(_expr: Expr, _parameters: ParameterValues): Expr {
  throw new Error('substituteParameters is not written yet');
}
