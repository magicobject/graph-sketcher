// The graph in words: each equation as typed set out as maths, and as speech (spec 4.6, X3 and X9), and the list of
// facts that a screen reader hears and that anyone can open as a table.
import { toMathNode, toPlainText, toSpokenText, type MathNode } from '../core/format.ts';
import type { Expr, Interval, Relation, Statement } from '../core/types.ts';
import type { FeatureSet } from './features.ts';
import { writeValue } from './numbers.ts';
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
  const end = (value: number): string => (value === Infinity ? '\u221e' : value === -Infinity ? '\u2212\u221e' : writeValue(value).text);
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

export interface FactRow { readonly curve: string; readonly fact: string }

/** One row for each feature of each curve, and where curves meet. */
export function factRows(lines: readonly PreparedLine[], features: FeatureSet): readonly FactRow[] {
  const equations = equationsOf(lines);
  const rows = equations.flatMap(({ line, equation }) => {
    const found = features.byLine[line];
    if (found === undefined || found === null) return [];
    return [...found.spots.map((spot) => spot.full), ...found.asymptotes.map((asymptote) => asymptote.full)].map((fact) => ({ curve: equation.plain, fact }));
  });
  return [...rows, ...features.meetings.map((spot) => ({ curve: 'Both', fact: spot.full }))];
}

/** What the graph shows, as a screen reader hears it (X3). */
export function textVersion(lines: readonly PreparedLine[], features: FeatureSet, traceWords: string | null): string {
  const equations = equationsOf(lines);
  if (equations.length === 0) return 'Empty graph.';
  const sentences = equations.map(({ line, equation }) => {
    const found = features.byLine[line];
    const facts = found === undefined || found === null ? [] : [...found.spots.map((spot) => spot.full), ...found.asymptotes.map((asymptote) => asymptote.full)];
    return [`Graph of ${equation.spoken}`, ...facts].join('. ');
  });
  const meetings = features.meetings.map((spot) => spot.full);
  const trace = traceWords === null ? [] : [`Point on the curve ${traceWords}`];
  return `${[...sentences, ...meetings, ...trace].join('. ')}.`;
}
