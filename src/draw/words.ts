// The graph in words: each equation as typed set out as maths, and as speech (spec 4.6, X3 and X9), and the list of
// facts that a screen reader hears and that anyone can open as a table.
import { toMathNode, toPlainText, toSpokenText, type MathNode } from '../core/format.ts';
import type { Expr, Interval, ParameterValues, Relation, Statement } from '../core/types.ts';
import type { FeatureSet, LineFeatures } from './features.ts';
import { PARAMETER_NAMES } from '../core/types.ts';
import { APPROXIMATELY, shown, writeTyped } from './numbers.ts';
import type { PreparedLine } from './prepare.ts';

export interface Equation {
  readonly math: MathNode;
  /** "y equals x squared minus 4" */
  readonly spoken: string;
  /** "y = x^2 - 4" */
  readonly plain: string;
}

const RELATIONS: Readonly<Record<Relation | 'equals', { readonly sign: string; readonly spoken: string }>> = {
  equals: { sign: '=', spoken: 'equals' },
  less: { sign: '<', spoken: 'is less than' },
  lessOrEqual: { sign: '\u2264', spoken: 'is at most' },
  greater: { sign: '>', spoken: 'is greater than' },
  greaterOrEqual: { sign: '\u2265', spoken: 'is at least' },
};

interface Part { readonly math: MathNode; readonly spoken: string; readonly plain: string }

const letter = (symbol: string, spoken = symbol): Part => ({ math: { tag: 'mi', text: symbol }, spoken, plain: symbol });
const written = (expr: Expr): Part => ({ math: toMathNode(expr), spoken: toSpokenText(expr), plain: toPlainText(expr) });
const operator = (text: string): MathNode => ({ tag: 'mo', text });
const row = (...children: readonly MathNode[]): MathNode => ({ tag: 'mrow', children });

function joined(left: Part, relation: Relation | 'equals', right: Part): Part {
  const { sign, spoken } = RELATIONS[relation];
  return { math: row(left.math, operator(sign), right.math), spoken: `${left.spoken} ${spoken} ${right.spoken}`, plain: `${left.plain} ${sign} ${right.plain}` };
}

function pair(x: Part, y: Part): Part {
  return { math: row(operator('('), x.math, operator(','), y.math, operator(')')), spoken: `the point ${x.spoken}, ${y.spoken}`, plain: `(${x.plain}, ${y.plain})` };
}

function withDomain(equation: Part, variable: string, domain: Interval | null): Part {
  if (domain === null) return equation;
  const end = (value: number): string => (value === Infinity ? '\u221e' : value === -Infinity ? '\u2212\u221e' : shown(writeTyped(value)));
  const from = domain.includesFrom ? '\u2264' : '<';
  const to = domain.includesTo ? '\u2264' : '<';
  const text = domain.from === -Infinity ? `${variable} ${to} ${end(domain.to)}`
    : domain.to === Infinity ? `${variable} ${domain.includesFrom ? '\u2265' : '>'} ${end(domain.from)}`
      : `${end(domain.from)} ${from} ${variable} ${to} ${end(domain.to)}`;
  return {
    math: row(equation.math, { tag: 'mo', text: ',' }, { tag: 'mi', text: '\u2003for\u00a0' }, { tag: 'mn', text }),
    spoken: `${equation.spoken} for ${text}`,
    plain: `${equation.plain} for ${text}`,
  };
}

export function equationOf(statement: Statement): Equation {
  switch (statement.kind) {
    case 'cartesian': {
      const left: Part = statement.name === null ? letter('y')
        : { math: row(letter(statement.name).math, operator('('), letter('x').math, operator(')')), spoken: `${statement.name} of x`, plain: `${statement.name}(x)` };
      return withDomain(joined(left, 'equals', written(statement.body)), 'x', statement.domain);
    }
    case 'sideways': return withDomain(joined(letter('x'), 'equals', written(statement.body)), 'y', statement.domain);
    case 'polar': return withDomain(joined(letter('r'), 'equals', written(statement.body)), '\u03b8', statement.domain);
    case 'polar-line': return joined(letter('\u03b8', 'theta'), 'equals', written(statement.angle));
    case 'parametric': return withDomain(pair(written(statement.x), written(statement.y)), 't', statement.domain);
    case 'implicit': return joined(written(statement.left), 'equals', written(statement.right));
    case 'region': return joined(written(statement.left), statement.relation, written(statement.right));
    case 'point': return pair(written(statement.x), written(statement.y));
    default: {
      const unreachable: never = statement;
      return unreachable;
    }
  }
}

const equationsOf = (lines: readonly PreparedLine[]): readonly { readonly line: number; readonly equation: Equation }[] =>
  lines.flatMap((prepared, line) => (prepared.status === 'ready' ? [{ line, equation: equationOf(prepared.statement) }] : []));

/** "a = 3" for each slider the curves use, so that a graph read aloud or printed is complete (spec 3, K4). */
export function parameterWords(lines: readonly PreparedLine[], parameters: ParameterValues): readonly string[] {
  const names = PARAMETER_NAMES.filter((name) => lines.some((line) => line.status === 'ready' && line.parameters.includes(name)));
  return names.map((name) => {
    const { text, isExact } = writeTyped(parameters[name] ?? 1);
    return `${name} ${isExact ? '=' : APPROXIMATELY} ${text}`;
  });
}

const factsOf = (found: LineFeatures | null | undefined): readonly string[] =>
  (found === undefined || found === null ? [] : [...found.spots.map((spot) => spot.full), ...found.asymptotes.map((asymptote) => asymptote.full)]);

/** The facts that belong together in the table, under the curve they are about, or both curves where they meet. */
export interface FactGroup { readonly curves: readonly Equation[]; readonly facts: readonly string[] }

export function factGroups(lines: readonly PreparedLine[], features: FeatureSet): readonly FactGroup[] {
  const equations = equationsOf(lines);
  const own = equations.map(({ line, equation }): FactGroup => ({ curves: [equation], facts: factsOf(features.byLine[line]) }));
  const met = equations.flatMap((first) => equations.map((second): FactGroup => ({
    curves: [first.equation, second.equation],
    facts: features.meetings.filter((spot) => spot.line === first.line && spot.otherLine === second.line).map((spot) => `Meet at ${spot.where}`),
  })));
  return [...own, ...met].filter((group) => group.facts.length > 0);
}

/** What the graph shows, as a screen reader hears it (X3). */
export function textVersion(lines: readonly PreparedLine[], features: FeatureSet, traceWords: string | null, parameters: ParameterValues = {}): string {
  const equations = equationsOf(lines);
  if (equations.length === 0) return 'Empty graph.';
  const spokenOf = (line: number): string => equations.find((found) => found.line === line)?.equation.spoken ?? '';
  const sentences = [
    ...equations.flatMap(({ line, equation }) => [`Graph of ${equation.spoken}`, ...factsOf(features.byLine[line])]),
    ...features.meetings.map((spot) => `${spokenOf(spot.line)} and ${spokenOf(spot.otherLine)} meet at ${spot.where}`),
    ...parameterWords(lines, parameters),
    ...(traceWords === null ? [] : [`Point on the curve ${traceWords}`]),
  ];
  return `${sentences.join('. ')}.`;
}

const countOf = (count: number, one: string, many: string): readonly string[] => (count === 0 ? [] : [`${count} ${count === 1 ? one : many}`]);

/** The same in a few words, to be announced (X4): "Graph of y equals sin x. 5 roots, 5 turning points." */
export function briefWords(lines: readonly PreparedLine[], selectedLine: number, features: FeatureSet, traceWords: string | null): string {
  if (traceWords !== null) return `Point on the curve ${traceWords}.`;
  const equations = equationsOf(lines);
  const chosen = equations.find(({ line }) => line === selectedLine) ?? equations[0];
  if (chosen === undefined) return 'Empty graph.';
  const found = features.byLine[chosen.line];
  const countSpots = (kind: string): number => found?.spots.filter((spot) => spot.kinds.some((own) => own === kind)).length ?? 0;
  const counts = [
    ...countOf(countSpots('root'), 'root', 'roots'), ...countOf(countSpots('turning-point'), 'turning point', 'turning points'),
    ...countOf(found?.asymptotes.length ?? 0, 'asymptote', 'asymptotes'),
    ...countOf(features.meetings.filter((spot) => spot.line === chosen.line || spot.otherLine === chosen.line).length, 'meeting point', 'meeting points'),
  ];
  const others = countOf(equations.length - 1, 'other curve', 'other curves');
  return `${[`Graph of ${chosen.equation.spoken}`, ...(counts.length === 0 ? [] : [counts.join(', ')]), ...others].join('. ')}.`;
}
