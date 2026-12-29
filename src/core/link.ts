import { PARAMETER_NAMES, type AngleUnit, type AppState, type Level, type ParameterName, type ParameterValues, type Tool, type TransformStep } from './types.ts';

// A link is untrusted text: anyone can send a student one. Decoding never throws, never loops over its input more than
// once or twice, and checks every value against what the spec allows, ignoring what it cannot use (docs/spec/5-architecture.md, 5.2).

const LINK_VERSION = '1';
const MAX_LINES = 6;
const MAX_LINE_CHARACTERS = 200;
const MAX_SELECTED_LINE = 5;
const MAX_SLIDER_VALUE = 1e6;
const MAX_STRIPS = 100;
const MAX_AGAINST_LINE = 5;
const MAX_TRANSFORM_STEPS = 8;
const MIN_WINDOW_WIDTH = 1e-6;
const MAX_WINDOW_WIDTH = 1e7;
/** Longer than any number a link can use; checked first so a huge value costs nothing to reject. */
const MAX_NUMBER_TEXT_LENGTH = 64;
const DECIMAL_NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;

type NameValuePair = readonly [name: string, value: string];
type LinkValues = Map<string, string[]>;

const LEVEL_BY_NAME = new Map<string, Level>([['gcse', 'gcse'], ['a-level', 'a-level'], ['further', 'further']]);
const ANGLE_UNIT_BY_NAME = new Map<string, AngleUnit>([['deg', 'degrees'], ['rad', 'radians']]);
const TOOL_KIND_BY_NAME = new Map<string, Tool['kind']>([
  ['explore', 'explore'], ['transform', 'transform'], ['inverse', 'inverse'], ['gradient', 'gradient'], ['area', 'area'],
]);
const PARAMETER_BY_NAME = new Map<string, ParameterName>(PARAMETER_NAMES.map((name): [string, ParameterName] => [name, name]));

/** The part of the address after "#". It is never sent to a server. */
export function encodeState(state: AppState): string {
  const pairs: NameValuePair[] = [['v', LINK_VERSION]];
  if (state.level !== 'a-level') pairs.push(['level', state.level]);
  if (state.angleUnit !== defaultAngleUnitFor(state.level)) pairs.push(['unit', state.angleUnit === 'degrees' ? 'deg' : 'rad']);
  for (const line of state.lines) pairs.push(['line', line]);
  if (state.selectedLine !== 0) pairs.push(['selected', String(state.selectedLine)]);
  for (const name of PARAMETER_NAMES) {
    const value = state.parameters[name];
    if (value !== undefined) pairs.push([name, String(value)]);
  }
  pairs.push(...encodeTool(state.tool));
  if (state.window !== null) {
    const { left, right, bottom, top } = state.window;
    pairs.push(['window', [left, right, bottom, top].map(String).join(',')]);
  }
  if (state.sketchStyle) pairs.push(['sketch', '1']);
  if (state.hidesNegativeR) pairs.push(['negr', 'hide']);
  return pairs.map(([name, value]) => `${name}=${encodeURIComponent(value.toWellFormed())}`).join('&');
}

/** Treats the text as untrusted: a part that is wrong falls back to its default, and it never throws. */
export function decodeState(hash: string): AppState {
  const values = readLinkValues(hash);
  const version = firstValue(values, 'v');
  if (version !== undefined && version !== LINK_VERSION) return defaultState();

  const level = LEVEL_BY_NAME.get(firstValue(values, 'level') ?? '') ?? 'a-level';
  const angleUnit = ANGLE_UNIT_BY_NAME.get(firstValue(values, 'unit') ?? '') ?? defaultAngleUnitFor(level);
  const lines = (values.get('line') ?? []).slice(0, MAX_LINES).map(cutToLineLength);
  const selectedLine = readWholeNumber(firstValue(values, 'selected'), 0, MAX_SELECTED_LINE);
  return {
    level,
    angleUnit,
    lines,
    selectedLine: selectedLine !== null && selectedLine < lines.length ? selectedLine : 0,
    parameters: readParameters(values),
    tool: readTool(values, lines.length),
    window: readWindow(firstValue(values, 'window')),
    sketchStyle: firstValue(values, 'sketch') === '1',
    hidesNegativeR: firstValue(values, 'negr') === 'hide',
  };
}

export function defaultState(): AppState {
  return {
    level: 'a-level',
    angleUnit: 'radians',
    lines: [],
    selectedLine: 0,
    parameters: {},
    tool: { kind: 'explore' },
    window: null,
    sketchStyle: false,
    hidesNegativeR: false,
  };
}

function defaultAngleUnitFor(level: Level): AngleUnit {
  return level === 'gcse' ? 'degrees' : 'radians';
}

// ---------- Reading the address ----------

/** Splits "name=value" pairs. A pair that cannot be decoded is skipped. Names are kept in a Map, so "__proto__" is only a name. */
function readLinkValues(hash: string): LinkValues {
  const values: LinkValues = new Map();
  const text = hash.startsWith('#') ? hash.slice(1) : hash;
  for (const pair of text.split('&')) {
    const equalsAt = pair.indexOf('=');
    if (equalsAt < 0) continue;
    const name = decodeOrNull(pair.slice(0, equalsAt));
    const value = decodeOrNull(pair.slice(equalsAt + 1));
    if (name === null || value === null) continue;
    const existing = values.get(name);
    if (existing === undefined) values.set(name, [value]);
    else existing.push(value);
  }
  return values;
}

function decodeOrNull(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** The first value of a name that appears once or more. */
function firstValue(values: LinkValues, name: string): string | undefined {
  return values.get(name)?.[0];
}

/** A plain decimal number that is finite. "NaN", "Infinity", "0x10" and "" are refused. */
function readNumber(text: string | undefined): number | null {
  if (text === undefined || text.length > MAX_NUMBER_TEXT_LENGTH || !DECIMAL_NUMBER.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function readWholeNumber(text: string | undefined, least: number, most: number): number | null {
  const value = readNumber(text);
  return value !== null && Number.isInteger(value) && value >= least && value <= most ? value : null;
}

function readSliderValue(text: string | undefined): number | null {
  const value = readNumber(text);
  return value !== null && Math.abs(value) <= MAX_SLIDER_VALUE ? value : null;
}

/** Counts characters as code points, so a cut never splits a pair of surrogates. Looks at no more than twice the limit. */
function cutToLineLength(line: string): string {
  return Array.from(line.slice(0, MAX_LINE_CHARACTERS * 2)).slice(0, MAX_LINE_CHARACTERS).join('');
}

function readParameters(values: LinkValues): ParameterValues {
  const parameters: Partial<Record<ParameterName, number>> = {};
  for (const name of PARAMETER_NAMES) {
    const value = readSliderValue(firstValue(values, name));
    if (value !== null) parameters[name] = value;
  }
  return parameters;
}

function readTool(values: LinkValues, lineCount: number): Tool {
  const kind = TOOL_KIND_BY_NAME.get(firstValue(values, 'tool') ?? '');
  if (kind === 'transform') return { kind, steps: readTransformSteps(values.get('step') ?? []) };
  if (kind === 'inverse') return { kind, stretchAt: readNumber(firstValue(values, 'at')) };
  if (kind === 'gradient') return { kind, at: readNumber(firstValue(values, 'at')) ?? 0, chord: readChord(firstValue(values, 'chord')) };
  if (kind === 'area') return readAreaTool(values, lineCount);
  return { kind: 'explore' };
}

function readChord(text: string | undefined): number | null {
  const distance = readNumber(text);
  return distance !== null && distance >= 0 ? distance : null;
}

/** An area without both limits is not an area: the tool falls back to explore. */
function readAreaTool(values: LinkValues, lineCount: number): Tool {
  const from = readNumber(firstValue(values, 'from'));
  const to = readNumber(firstValue(values, 'to'));
  if (from === null || to === null) return { kind: 'explore' };
  const againstLine = readWholeNumber(firstValue(values, 'against'), 0, MAX_AGAINST_LINE);
  return {
    kind: 'area',
    from,
    to,
    strips: readWholeNumber(firstValue(values, 'strips'), 1, MAX_STRIPS),
    against: againstLine !== null && againstLine < lineCount ? againstLine : null,
  };
}

function readTransformSteps(texts: readonly string[]): readonly TransformStep[] {
  const steps: TransformStep[] = [];
  for (const text of texts) {
    if (steps.length >= MAX_TRANSFORM_STEPS) break;
    const step = readTransformStep(text);
    if (step !== null) steps.push(step);
  }
  return steps;
}

/** "move,3,-2", "sx,0.5", "sy,3", "rx", "ry", "modout", "modin", "recip". Anything else is dropped. */
function readTransformStep(text: string): TransformStep | null {
  const [name = '', ...numberTexts] = text.split(',');
  const numbers = numberTexts.map((part) => readNumber(part));
  const [first = null, second = null] = numbers;
  if (name === 'move' && numbers.length === 2 && first !== null && second !== null) return { kind: 'translate', right: first, up: second };
  if (name === 'sx' && numbers.length === 1 && first !== null && first !== 0) return { kind: 'stretch-x', factor: first };
  if (name === 'sy' && numbers.length === 1 && first !== null && first !== 0) return { kind: 'stretch-y', factor: first };
  if (name === 'rx' && numbers.length === 0) return { kind: 'reflect-in-x-axis' };
  if (name === 'ry' && numbers.length === 0) return { kind: 'reflect-in-y-axis' };
  if (name === 'modout' && numbers.length === 0) return { kind: 'modulus-of-output' };
  if (name === 'modin' && numbers.length === 0) return { kind: 'modulus-of-input' };
  if (name === 'recip' && numbers.length === 0) return { kind: 'reciprocal' };
  return null;
}

/** "left,right,bottom,top". Both ends in order, and each width within what the axes can show (spec 2.10). */
function readWindow(text: string | undefined): AppState['window'] {
  if (text === undefined) return null;
  const numbers = text.split(',').map((part) => readNumber(part));
  const [left = null, right = null, bottom = null, top = null] = numbers;
  if (numbers.length !== 4 || left === null || right === null || bottom === null || top === null) return null;
  if (!(left < right && bottom < top)) return null;
  if (!isWidthShowable(right - left) || !isWidthShowable(top - bottom)) return null;
  return { left, right, bottom, top };
}

function isWidthShowable(width: number): boolean {
  return width >= MIN_WINDOW_WIDTH && width <= MAX_WINDOW_WIDTH;
}

// ---------- Writing the address ----------

function encodeTool(tool: Tool): NameValuePair[] {
  switch (tool.kind) {
    case 'explore':
      return [];
    case 'transform':
      return [['tool', 'transform'], ...tool.steps.map((step): NameValuePair => ['step', encodeTransformStep(step)])];
    case 'inverse':
      return tool.stretchAt === null ? [['tool', 'inverse']] : [['tool', 'inverse'], ['at', String(tool.stretchAt)]];
    case 'gradient': {
      const pairs: NameValuePair[] = [['tool', 'gradient']];
      if (tool.at !== 0) pairs.push(['at', String(tool.at)]);
      if (tool.chord !== null) pairs.push(['chord', String(tool.chord)]);
      return pairs;
    }
    case 'area': {
      const pairs: NameValuePair[] = [['tool', 'area'], ['from', String(tool.from)], ['to', String(tool.to)]];
      if (tool.strips !== null) pairs.push(['strips', String(tool.strips)]);
      if (tool.against !== null) pairs.push(['against', String(tool.against)]);
      return pairs;
    }
    default:
      return assertNever(tool);
  }
}

function encodeTransformStep(step: TransformStep): string {
  switch (step.kind) {
    case 'translate':
      return `move,${step.right},${step.up}`;
    case 'stretch-x':
      return `sx,${step.factor}`;
    case 'stretch-y':
      return `sy,${step.factor}`;
    case 'reflect-in-x-axis':
      return 'rx';
    case 'reflect-in-y-axis':
      return 'ry';
    case 'modulus-of-output':
      return 'modout';
    case 'modulus-of-input':
      return 'modin';
    case 'reciprocal':
      return 'recip';
    default:
      return assertNever(step);
  }
}

function assertNever(unhandled: never): never {
  throw new Error(`No link form for ${JSON.stringify(unhandled)}`);
}
