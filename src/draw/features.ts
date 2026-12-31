// What is worth marking on the curves in view: their features, where they meet, and what could not be worked out.
// The slow part of a picture, so it is kept apart from drawing (spec 4.8).
import { findFeatures, findIntersections, findZeros } from '../core/analyse.ts';
import { compile } from '../core/evaluate.ts';
import { findTroubleSpots } from '../core/trouble-spots.ts';
import type { Expr, Feature, FeatureReport, Interval, ParameterValues, Viewport } from '../core/types.ts';
import { coordinates, writeApproximately, writeValue, type Written } from './numbers.ts';
import type { PreparedLine } from './prepare.ts';

/** How close to an asymptote counts as having settled on it, and how far further out it must stay (spec 2.7). */
const SETTLED = 1e-9;
const FURTHER_OUT = [0, 1.37, 3.91] as const;
/** A looked-for zero near a traced value of 0 is looked for this far either side. */
const ZERO_SEARCH_SHARE = 1e-3;

export type EndAsymptote = Extract<Feature, { kind: 'end-asymptote' }>;

/** A dot with a label: one place, which may be several things at once (the minimum of x^2 is also a root). */
export interface Spot {
  readonly line: number;
  readonly x: number;
  readonly y: number;
  readonly hollow: boolean;
  readonly kinds: readonly Feature['kind'][];
  /** "(0, \u22124)" */
  readonly where: string;
  /** "min (0, \u22124)" */
  readonly short: string;
  /** "Minimum point and y-intercept (0, \u22124)" */
  readonly full: string;
}

/** A dashed line with its equation. */
export interface AsymptoteLine {
  readonly line: number;
  /** x = at, or y = gradient x + intercept on one side or both. */
  readonly shape: { readonly kind: 'upright'; readonly at: number } | { readonly kind: 'end'; readonly gradient: number; readonly intercept: number; readonly side: EndAsymptote['side'] };
  /** "x = 1", "y = 2" */
  readonly equation: string;
  /** "Vertical asymptote x = 1" */
  readonly full: string;
}

export interface LineFeatures {
  readonly spots: readonly Spot[];
  readonly asymptotes: readonly AsymptoteLine[];
  /** Sentences saying what could not be found or drawn. */
  readonly notes: readonly string[];
}

export interface FeatureSet {
  readonly byLine: readonly (LineFeatures | null)[];
  /** Where two y = ... curves meet. */
  readonly meetings: readonly Spot[];
  readonly notes: readonly string[];
}

export const NO_FEATURES: FeatureSet = { byLine: [], meetings: [], notes: [] };

const KIND_PLURALS: Readonly<Record<Feature['kind'], string>> = {
  root: 'roots', 'y-intercept': 'y-intercepts', 'turning-point': 'turning points', inflection: 'points of inflection',
  corner: 'corners', hole: 'holes', 'vertical-asymptote': 'vertical asymptotes', 'end-asymptote': 'asymptotes at the ends',
};

/** "y = 2x \u2212 1", "y = \u2212x", "y = 1/2", "y = (1/2)x + 3". */
export function lineEquation(gradient: number, intercept: number): string {
  const slope = writeValue(gradient);
  const rest = writeValue(intercept);
  if (gradient === 0) return `y ${rest.isExact ? '=' : '\u2248'} ${rest.text}`;
  const coefficient = gradient === 1 ? '' : gradient === -1 ? '\u2212' : slope.text.includes('/') ? `(${slope.text})` : slope.text;
  const sign = intercept < 0 ? '\u2212' : '+';
  const tail = intercept === 0 ? '' : ` ${sign} ${writeValue(Math.abs(intercept)).text}`;
  return `y ${slope.isExact && rest.isExact ? '=' : '\u2248'} ${coefficient}x${tail}`;
}

function isSettledNear(value: (x: number) => number, x: number, asymptote: Pick<EndAsymptote, 'gradient' | 'intercept' | 'side'>): boolean {
  const away = asymptote.side === 'left' ? -1 : asymptote.side === 'right' ? 1 : x < 0 ? -1 : 1;
  return FURTHER_OUT.every((step) => {
    const at = x + away * step;
    const line = asymptote.gradient * at + asymptote.intercept;
    return Math.abs(value(at) - line) <= SETTLED * Math.max(1, Math.abs(line));
  });
}

/**
 * How to write the height of y = expr at x (spec 2.7, "only getting close"): the curve is asked, not just the number.
 * A height that has settled on an asymptote, or that comes to 0 where the curve has no zero, is never called exact.
 */
export function writeHeight(expr: Expr, parameters: ParameterValues, x: number, y: number, asymptotes: readonly AsymptoteLine[]): Written {
  const value = compile(expr, 'x', parameters);
  const settled = asymptotes.some(({ shape }) => shape.kind === 'end' && isSettledNear(value, x, shape));
  if (settled) return writeApproximately(y);
  const written = writeValue(y);
  if (written.isExact && written.text === '0') {
    const reach = ZERO_SEARCH_SHARE * Math.max(1, Math.abs(x));
    const { zeros } = findZeros(expr, parameters, { from: x - reach, to: x + reach, includesFrom: true, includesTo: true });
    const isConstant = value(x - reach) === y && value(x + reach) === y;
    if (zeros.length === 0 && !isConstant) return writeApproximately(y);
  }
  return written;
}

const PRIORITY: readonly Feature['kind'][] = ['turning-point', 'inflection', 'corner', 'hole', 'root', 'y-intercept'];

interface PointFeature {
  readonly kind: Feature['kind'];
  readonly x: number;
  readonly y: number;
  readonly name: string;
  readonly shortName: string;
  readonly hollow: boolean;
}

function pointFeature(feature: Feature): PointFeature | null {
  switch (feature.kind) {
    case 'root': return { kind: 'root', x: feature.x, y: 0, name: 'Root', shortName: '', hollow: false };
    case 'y-intercept': return { kind: 'y-intercept', x: 0, y: feature.y, name: 'y-intercept', shortName: '', hollow: false };
    case 'turning-point': {
      const isMaximum = feature.nature === 'maximum';
      return { kind: feature.kind, x: feature.x, y: feature.y, name: isMaximum ? 'Maximum point' : 'Minimum point', shortName: isMaximum ? 'max' : 'min', hollow: false };
    }
    case 'inflection':
      return { kind: feature.kind, x: feature.x, y: feature.y, name: feature.stationary ? 'Stationary point of inflection' : 'Point of inflection', shortName: 'inflection', hollow: false };
    case 'corner': return { kind: feature.kind, x: feature.x, y: feature.y, name: 'Corner', shortName: 'corner', hollow: false };
    case 'hole': return { kind: feature.kind, x: feature.x, y: feature.y, name: 'Hole (no point here)', shortName: 'hole', hollow: true };
    case 'vertical-asymptote':
    case 'end-asymptote': return null;
    default: {
      const unreachable: never = feature;
      return unreachable;
    }
  }
}

const isSamePlace = (first: PointFeature, second: PointFeature): boolean =>
  Math.abs(first.x - second.x) <= 1e-9 * Math.max(1, Math.abs(first.x)) && Math.abs(first.y - second.y) <= 1e-9 * Math.max(1, Math.abs(first.y));

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** One spot for each place, named after everything that happens there. */
function spotsFrom(line: number, expr: Expr, parameters: ParameterValues, found: readonly PointFeature[], asymptotes: readonly AsymptoteLine[]): readonly Spot[] {
  const groups: PointFeature[][] = [];
  for (const feature of found) {
    const group = groups.find((members) => members[0] !== undefined && isSamePlace(members[0], feature));
    if (group === undefined) groups.push([feature]);
    else group.push(feature);
  }
  return groups.map((members) => {
    const ordered = [...members].sort((first, second) => PRIORITY.indexOf(first.kind) - PRIORITY.indexOf(second.kind));
    const [main] = ordered;
    if (main === undefined) throw new Error('A spot has at least one feature.');
    const x = writeValue(main.x);
    const y = main.kind === 'root' ? writeValue(0) : writeHeight(expr, parameters, main.x, main.y, asymptotes);
    const where = coordinates(x, y);
    const names = ordered.map((member, index) => (index === 0 ? member.name : lowerFirst(member.name)));
    const joined = names.length === 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;
    const kinds = ordered.map((member) => member.kind);
    // A bend that is also a root is plain enough from its place: "inflection" on every root of sin x is noise.
    const isPlain = main.shortName === '' || (main.shortName === 'inflection' && kinds.includes('root'));
    return { line, x: main.x, y: main.y, hollow: main.hollow, kinds, where, short: isPlain ? where : `${main.shortName} ${where}`, full: `${joined} ${where}` };
  });
}

function asymptoteFrom(line: number, feature: Feature): AsymptoteLine | null {
  if (feature.kind === 'vertical-asymptote') {
    const equation = `x ${writeValue(feature.x).isExact ? '=' : '\u2248'} ${writeValue(feature.x).text}`;
    return { line, shape: { kind: 'upright', at: feature.x }, equation, full: `Vertical asymptote ${equation}` };
  }
  if (feature.kind !== 'end-asymptote') return null;
  const equation = lineEquation(feature.gradient, feature.intercept);
  const name = feature.gradient === 0 ? 'Horizontal asymptote' : 'Slant asymptote';
  const side = feature.side === 'both' ? '' : ` on the ${feature.side}`;
  return { line, shape: { kind: 'end', gradient: feature.gradient, intercept: feature.intercept, side: feature.side }, equation, full: `${name} ${equation}${side}` };
}

function missingNotes(report: FeatureReport): readonly string[] {
  return report.tooMany.map((kind) => `I can't label all the ${KIND_PLURALS[kind]} here. Zooming in may help.`);
}

export const TOO_BROKEN_NOTE = 'This curve breaks too often to draw all of it here, so parts are left blank. Zooming in may help.';

function lineFeatures(line: number, expr: Expr, parameters: ParameterValues, range: Interval): LineFeatures {
  const report = findFeatures(expr, parameters, range);
  const asymptotes = report.features.map((feature) => asymptoteFrom(line, feature)).filter((found) => found !== null);
  const points = report.features.map(pointFeature).filter((found) => found !== null);
  const broken = findTroubleSpots(expr, parameters, range).isComplete ? [] : [TOO_BROKEN_NOTE];
  return { spots: spotsFrom(line, expr, parameters, points, asymptotes), asymptotes, notes: [...broken, ...missingNotes(report)] };
}

function meetingsOf(curves: readonly { readonly line: number; readonly expr: Expr }[], parameters: ParameterValues, range: Interval): { readonly spots: readonly Spot[]; readonly notes: readonly string[] } {
  const spots: Spot[] = [];
  let isComplete = true;
  curves.forEach((first, index) => {
    for (const second of curves.slice(index + 1)) {
      const found = findIntersections(first.expr, second.expr, parameters, range);
      isComplete &&= found.isComplete;
      for (const { x, y } of found.points) {
        const where = coordinates(writeValue(x), writeValue(y));
        spots.push({ line: first.line, x, y, hollow: false, kinds: [], where, short: where, full: `The curves meet at ${where}` });
      }
    }
  });
  return { spots, notes: isComplete ? [] : ["I can't mark every point where these curves meet. Zooming in may help."] };
}

export function visibleRange(view: Viewport): Interval {
  return { from: view.left, to: view.right, includesFrom: true, includesTo: true };
}

export function findAllFeatures(lines: readonly PreparedLine[], parameters: ParameterValues, view: Viewport): FeatureSet {
  const range = visibleRange(view);
  const curves = lines.flatMap((prepared, line) => (prepared.status === 'ready' && prepared.drawable.kind === 'cartesian' ? [{ line, expr: prepared.drawable.expr }] : []));
  const byLine = lines.map((_, line) => {
    const curve = curves.find((found) => found.line === line);
    return curve === undefined ? null : lineFeatures(line, curve.expr, parameters, range);
  });
  const { spots, notes } = meetingsOf(curves, parameters, range);
  const ownSpots = byLine.flatMap((found) => found?.spots ?? []);
  // A meeting at a marked feature needs no second dot.
  const meetings = spots.filter((meeting) => !ownSpots.some((spot) => Math.abs(spot.x - meeting.x) <= 1e-9 && Math.abs(spot.y - meeting.y) <= 1e-9));
  return { byLine, meetings, notes };
}
