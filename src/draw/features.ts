// What is worth marking on the curves in view: their features, where they meet, and what could not be worked out.
// The slow part of a picture, so it is kept apart from drawing (spec 4.8).
import { findFeatures, findIntersections, findZeros } from '../core/analyse.ts';
import { compile } from '../core/evaluate.ts';
import { findTroubleSpots } from '../core/trouble-spots.ts';
import type { Expr, Feature, FeatureReport, Interval, ParameterValues, Viewport } from '../core/types.ts';
import { countParts } from '../core/differentiate.ts';
import { coordinates, writeApproximately, writeValue, type Written } from './numbers.ts';
import type { PreparedLine } from './prepare.ts';
import { scan } from './scan.ts';
import { equationOf } from './words.ts';

/** How close to an asymptote counts as having settled on it, and how far further out it must stay (spec 2.7). */
const SETTLED = 1e-9;
const FURTHER_OUT = [0, 1.37, 3.91] as const;
/** A looked-for zero near a traced value of 0 is looked for this far either side. */
const ZERO_SEARCH_SHARE = 1e-3;
/** The sine of 180 degrees comes out as 10^-16: a height below this may be only rounding, if the curve has a zero this near. */
export const ROUNDING_HEIGHT = 1e-12;
export const ROUNDING_SHARE = 1e-9;
/** x = 0 has no size to take a share of. */
const LEAST_ROUNDING = 1e-15;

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

/** Where two y = ... curves meet. The first of them is `line`. */
export interface Meeting extends Spot { readonly otherLine: number }

export interface FeatureSet {
  readonly byLine: readonly (LineFeatures | null)[];
  /** Every place, for every pair, even where something else is marked there. */
  readonly meetings: readonly Meeting[];
  readonly notes: readonly string[];
}

export const NO_FEATURES: FeatureSet = { byLine: [], meetings: [], notes: [] };

const KIND_PLURALS: Readonly<Record<Feature['kind'], string>> = {
  root: 'roots', 'y-intercept': 'y-intercepts', 'turning-point': 'turning points', inflection: 'points of inflection',
  corner: 'corners', hole: 'holes', 'vertical-asymptote': 'vertical asymptotes', 'end-asymptote': 'asymptotes at the ends',
};

/** A number that may stand straight before x: "2" and "2\u03c0", but not "\u221a2", "ln 2" or "1/2", which x would seem to join. */
const STANDS_BEFORE_X = /^\d+(\.\d+)?\u03c0?$|^\u03c0$/;

/** "y = 2x \u2212 1", "y = \u2212x", "y = 1/2", "y = (1/2)x + 3", "y = (ln 2)x". */
export function lineEquation(gradient: number, intercept: number): string {
  const slope = writeValue(gradient);
  const rest = writeValue(intercept);
  if (gradient === 0) return `y ${rest.isExact ? '=' : '\u2248'} ${rest.text}`;
  const size = writeValue(Math.abs(gradient)).text;
  const coefficient = `${gradient < 0 ? '\u2212' : ''}${size === '1' ? '' : STANDS_BEFORE_X.test(size) ? size : `(${size})`}`;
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
  if (y !== 0 && Math.abs(y) < ROUNDING_HEIGHT) {
    const reach = ROUNDING_SHARE * Math.max(1, Math.abs(x));
    const { zeros } = findZeros(expr, parameters, { from: x - reach, to: x + reach, includesFrom: true, includesTo: true });
    // A share of x itself, or e^x - 1 at 10^-13 would be taken for 0.
    if (zeros.some((zero) => Math.abs(zero.x - x) <= Math.max(LEAST_ROUNDING, ROUNDING_SHARE * Math.abs(x)))) return writeValue(0);
  }
  const written = writeValue(y);
  if (written.isExact && written.text === '0') {
    const reach = ZERO_SEARCH_SHARE * Math.max(1, Math.abs(x));
    const { zeros } = findZeros(expr, parameters, { from: x - reach, to: x + reach, includesFrom: true, includesTo: true });
    const isConstant = value(x - reach) === y && value(x + reach) === y;
    // A curve that is one point alone, such as \u221a(\u2212x^2), has no stretch to search. Its height is what it is.
    const isAlone = !Number.isFinite(value(x - reach)) && !Number.isFinite(value(x + reach));
    if (zeros.length === 0 && !isConstant && !isAlone) return writeApproximately(y);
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

/** A line that would take too long to search (spec 4.8), or that there was no time left for. */
const UNSEARCHED: LineFeatures = { spots: [], asymptotes: [], notes: ["I can't label all the key features here. Zooming in may help."] };
const MISSING_MEETINGS_NOTE = "I can't mark every point where these curves meet. Zooming in may help.";

interface SearchedCurve { readonly line: number; readonly expr: Expr; readonly name: string }

function meetingsOf(first: SearchedCurve, second: SearchedCurve, parameters: ParameterValues, range: Interval, asymptotes: readonly AsymptoteLine[]): { readonly meetings: readonly Meeting[]; readonly isComplete: boolean } {
  const { points, isComplete } = findIntersections(first.expr, second.expr, parameters, range);
  const meetings = points.map(({ x, y }): Meeting => {
    const where = coordinates(writeValue(x), writeHeight(first.expr, parameters, x, y, asymptotes));
    return { line: first.line, otherLine: second.line, x, y, hollow: false, kinds: [], where, short: where, full: `${first.name} and ${second.name} meet at ${where}` };
  });
  return { meetings, isComplete };
}

export function visibleRange(view: Viewport): Interval {
  return { from: view.left, to: view.right, includesFrom: true, includesTo: true };
}

/** One line, or one pair of lines, to search: a piece of work small enough for one turn of the clock. */
export interface FeatureJob {
  /** A guess at how long it takes, from the length of the expression and how often the curve turns and breaks. */
  readonly expectedMs: number;
  run(): void;
}

export interface FeatureSearch {
  readonly jobs: readonly FeatureJob[];
  /** What has been found. Lines and pairs that were not run are said to be missing. */
  result(): FeatureSet;
}

/** Found by timing some forty curves (spec 4.8): each part of the expression costs this, and more for each turn and each asymptote. */
const MS_FOR_A_PART = 1.5;
const MS_FOR_A_TURN = 0.035;
const MS_FOR_A_POLE = 1;

interface Effort { readonly parts: number; readonly turns: number; readonly poles: number }
const expectedMsOf = ({ parts, turns, poles }: Effort): number => parts * (MS_FOR_A_PART + MS_FOR_A_TURN * turns + MS_FOR_A_POLE * poles);

/** Everything there is to look for, cut into jobs, so that the page can draw and listen between them. */
export function searchForFeatures(lines: readonly PreparedLine[], parameters: ParameterValues, view: Viewport): FeatureSearch {
  const range = visibleRange(view);
  const curves = lines.flatMap((prepared, line): readonly SearchedCurve[] => (prepared.status === 'ready' && prepared.drawable.kind === 'cartesian'
    ? [{ line, expr: prepared.drawable.expr, name: equationOf(prepared.statement).plain }] : []));
  const byLine = new Map<number, LineFeatures>();
  const meetings = new Map<string, readonly Meeting[]>();
  let areMeetingsComplete = true;
  const efforts = curves.map(({ expr }): Effort => {
    const { turnCount, poles } = scan(compile(expr, 'x', parameters), range.from, range.to);
    return { parts: countParts(expr), turns: turnCount, poles: poles.length };
  });

  const lineJobs = curves.map((curve, index): FeatureJob => ({
    expectedMs: expectedMsOf(efforts[index] ?? { parts: 0, turns: 0, poles: 0 }),
    run: () => void byLine.set(curve.line, lineFeatures(curve.line, curve.expr, parameters, range)),
  }));
  const pairs = curves.flatMap((first, index) => curves.slice(index + 1).map((second, offset) => ({ first, second, efforts: [efforts[index], efforts[index + 1 + offset]] })));
  const pairJobs = pairs.map(({ first, second, efforts: both }): FeatureJob => {
    const sum = (part: keyof Effort): number => both.reduce((total, effort) => total + (effort?.[part] ?? 0), 0);
    return {
      expectedMs: expectedMsOf({ parts: sum('parts'), turns: sum('turns'), poles: sum('poles') }),
      run() {
        const found = meetingsOf(first, second, parameters, range, byLine.get(first.line)?.asymptotes ?? []);
        areMeetingsComplete &&= found.isComplete;
        meetings.set(`${first.line} ${second.line}`, found.meetings);
      },
    };
  });

  return {
    jobs: [...lineJobs, ...pairJobs],
    result: () => ({
      byLine: lines.map((_, line) => (curves.some((curve) => curve.line === line) ? (byLine.get(line) ?? UNSEARCHED) : null)),
      meetings: pairs.flatMap(({ first, second }) => meetings.get(`${first.line} ${second.line}`) ?? []),
      notes: areMeetingsComplete && meetings.size === pairs.length ? [] : [MISSING_MEETINGS_NOTE],
    }),
  };
}

/** Everything at once, however long it takes: for tests, and for a page that is about to be printed. */
export function findAllFeatures(lines: readonly PreparedLine[], parameters: ParameterValues, view: Viewport): FeatureSet {
  const search = searchForFeatures(lines, parameters, view);
  for (const job of search.jobs) job.run();
  return search.result();
}
