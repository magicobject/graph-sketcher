import { isAllowedRange, isUsualRange } from './slider-range.ts';
import { PARAMETER_NAMES, type AngleUnit, type AppState, type Level, type ParameterName, type ParameterValues, type SliderRange, type SliderRanges, type Tool, type TransformStep } from './types.ts';

// A link is untrusted text: anyone can send a student one. Decoding never throws, never loops over its input more than
// once or twice, and checks every value against what the spec allows, ignoring what it cannot use (docs/spec/5-architecture.md, 5.2).

const LINK_VERSION = '1';
/** Most curves a link holds. The command refuses a seventh (docs/spec/3-tools.md, L7). */
export const MAX_LINES = 6;
/** A link longer than this is ignored as a whole, before anything else is done with it (spec 5.2). */
const MAX_LINK_CHARACTERS = 20000;
const MAX_LINE_CHARACTERS = 200;
const MAX_SELECTED_LINE = 5;
const MAX_NUMBER = 1e6;
const MAX_STRIPS = 100;
const MAX_AGAINST_LINE = 5;
const MAX_TRANSFORM_STEPS = 8;
const MIN_STRETCH_FACTOR = 1e-3;
const MAX_STRETCH_FACTOR = 1e3;
const MIN_WINDOW_SIDE = 1e-7;
const MAX_WINDOW_SIDE = 1e8;
/** A window side must be at least this fraction of the furthest edge from 0 on its axis, so the zoom never makes an unshowable view. */
const MIN_WINDOW_SIDE_RATIO = 1e-10;
/** Longer than any number a link can use; checked first so a huge value costs nothing to reject. */
const MAX_NUMBER_TEXT_LENGTH = 64;
const DECIMAL_NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
/** Control characters and characters that change the direction of text, U+061C among them. A line shows them as a space; a link escapes them. */
const CONTROL_OR_DIRECTION_CHARACTERS = '\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069';
const CONTROL_OR_DIRECTION_CHARACTER = new RegExp(`[${CONTROL_OR_DIRECTION_CHARACTERS}]`, 'g');
/** What an address must escape: the separators, the escape character, spaces, the quote, angle brackets and backtick (which could end a link early when pasted), and the characters above. Commas, = + ^ | and brackets stay readable. */
const CHARACTER_TO_ESCAPE = new RegExp(`[%&#\\s"<>\`${CONTROL_OR_DIRECTION_CHARACTERS}]`, 'g');

type NameValuePair = readonly [name: string, value: string];
type LinkValues = Map<string, string[]>;

/** The levels, in the order the course gives them. A link and the command both name a level with one of these. */
export const LEVELS: readonly Level[] = ['gcse', 'a-level', 'further'];
const LEVEL_BY_NAME = new Map<string, Level>(LEVELS.map((level) => [level, level]));
const ANGLE_UNIT_BY_NAME = new Map<string, AngleUnit>([['deg', 'degrees'], ['rad', 'radians']]);
const TOOL_KIND_BY_NAME = new Map<string, Tool['kind']>([
  ['explore', 'explore'], ['transform', 'transform'], ['inverse', 'inverse'], ['gradient', 'gradient'], ['area', 'area'],
]);

/** The part of the address after "#". It is never sent to a server. */
export function encodeState(state: AppState): string {
  const pairs: NameValuePair[] = [['v', LINK_VERSION]];
  if (state.level !== 'a-level') pairs.push(['level', state.level]);
  if (state.angleUnit !== defaultAngleUnitFor(state.level)) pairs.push(['unit', state.angleUnit === 'degrees' ? 'deg' : 'rad']);
  for (const line of state.lines.slice(0, MAX_LINES)) pairs.push(['line', cutToLineLength(line)]);
  if (state.selectedLine !== 0) pairs.push(['selected', String(state.selectedLine)]);
  for (const name of PARAMETER_NAMES) {
    const value = state.parameters[name];
    if (value !== undefined) pairs.push([name, String(value)]);
  }
  pairs.push(...encodeRanges(state.sliderRanges));
  pairs.push(...encodeTool(state.tool));
  if (state.window !== null) {
    const { left, right, bottom, top } = state.window;
    pairs.push(['window', [left, right, bottom, top].map(String).join(',')]);
  }
  if (state.sketchStyle) pairs.push(['sketch', '1']);
  if (state.hidesNegativeR) pairs.push(['negr', 'hide']);
  return pairs.map(([name, value]) => `${name}=${escapeValue(value)}`).join('&');
}

/** Treats the text as untrusted: a part that is wrong falls back to its default, and it never throws. */
export function decodeState(hash: string): AppState {
  if (hash.length > MAX_LINK_CHARACTERS) return defaultState();
  const values = readLinkValues(hash);
  const version = firstValue(values, 'v');
  if (version !== undefined && version !== LINK_VERSION) return defaultState();

  const level = LEVEL_BY_NAME.get(firstValue(values, 'level') ?? '') ?? 'a-level';
  const angleUnit = ANGLE_UNIT_BY_NAME.get(firstValue(values, 'unit') ?? '') ?? defaultAngleUnitFor(level);
  const lines = (values.get('line') ?? []).slice(0, MAX_LINES).map(cleanLine);
  const selectedLine = readWholeNumber(firstValue(values, 'selected'), 0, MAX_SELECTED_LINE);
  const usableSelectedLine = selectedLine !== null && selectedLine < lines.length ? selectedLine : 0;
  return {
    level,
    angleUnit,
    lines,
    selectedLine: usableSelectedLine,
    parameters: readParameters(values),
    sliderRanges: readRanges(values.get('range') ?? []),
    tool: readTool(values, lines.length, usableSelectedLine),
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
    sliderRanges: {},
    tool: { kind: 'explore' },
    window: null,
    sketchStyle: false,
    hidesNegativeR: false,
  };
}

/** Whether one side of a window can be shown: between 1e-7 and 1e8, and not tiny beside the axis's furthest edge. */
export function isWindowSideUsable(side: number, furthestEdgeFromZero: number): boolean {
  return side >= MIN_WINDOW_SIDE && side <= MAX_WINDOW_SIDE && side >= MIN_WINDOW_SIDE_RATIO * furthestEdgeFromZero;
}

export function defaultAngleUnitFor(level: Level): AngleUnit {
  return level === 'gcse' ? 'degrees' : 'radians';
}

function escapeValue(text: string): string {
  return text.toWellFormed().replace(CHARACTER_TO_ESCAPE, (character) => encodeURIComponent(character));
}

// ---------- Reading the address ----------

/** Splits "name=value" pairs. A pair whose name cannot be decoded is skipped. A value that cannot be decoded is kept as written. */
function readLinkValues(hash: string): LinkValues {
  const values: LinkValues = new Map();
  const text = hash.startsWith('#') ? hash.slice(1) : hash;
  for (const pair of text.split('&')) {
    const equalsAt = pair.indexOf('=');
    if (equalsAt < 0) continue;
    const name = decodeOrNull(pair.slice(0, equalsAt));
    if (name === null) continue;
    const value = decodeOrNull(pair.slice(equalsAt + 1)) ?? pair.slice(equalsAt + 1);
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

function readNumberWithin(text: string | undefined, least: number, most: number): number | null {
  const value = readNumber(text);
  return value !== null && value >= least && value <= most ? value : null;
}

function readWholeNumber(text: string | undefined, least: number, most: number): number | null {
  const value = readNumber(text);
  return value !== null && Number.isInteger(value) && value >= least && value <= most ? value : null;
}

/** A value of a slider, at, from, to or a move: from -1e6 to 1e6. */
function readLimitedNumber(text: string | undefined): number | null {
  return readNumberWithin(text, -MAX_NUMBER, MAX_NUMBER);
}

/** At most 200 characters, counted as characters, so a cut never splits a pair. */
function cutToLineLength(text: string): string {
  return Array.from(text.slice(0, MAX_LINE_CHARACTERS * 2)).slice(0, MAX_LINE_CHARACTERS).join('');
}

/** A line as read from a link: cut, then control and direction characters shown as spaces. */
function cleanLine(text: string): string {
  return cutToLineLength(text).replace(CONTROL_OR_DIRECTION_CHARACTER, ' ');
}

function readParameters(values: LinkValues): ParameterValues {
  const parameters: Partial<Record<ParameterName, number>> = {};
  for (const name of PARAMETER_NAMES) {
    const value = readLimitedNumber(firstValue(values, name));
    if (value !== null) parameters[name] = value;
  }
  return parameters;
}

const isParameterName = (text: string): text is ParameterName => PARAMETER_NAMES.some((name) => name === text);

/** "k,0,5" or "n,1,8,1". The first for a letter wins, even if it is bad; a bad one is ignored whole. */
function readRanges(texts: readonly string[]): SliderRanges {
  const ranges: Partial<Record<ParameterName, SliderRange>> = {};
  const seen = new Set<ParameterName>();
  for (const text of texts) {
    const [name = '', ...numberTexts] = text.split(',');
    if (!isParameterName(name) || seen.has(name)) continue;
    seen.add(name);
    const range = readRange(numberTexts);
    if (range !== null && !isUsualRange(range)) ranges[name] = range;
  }
  return ranges;
}

/** The two ends and perhaps a step, within the limits of spec 3, E7a. */
function readRange(numberTexts: readonly string[]): SliderRange | null {
  const [from = null, to = null, step = null] = numberTexts.map((text) => readNumber(text));
  const hasStep = numberTexts.length === 3;
  if (from === null || to === null || (!hasStep && numberTexts.length !== 2) || (hasStep && step === null)) return null;
  const range: SliderRange = { from: from + 0, to: to + 0, step };
  return isAllowedRange(range) ? range : null;
}

function readTool(values: LinkValues, lineCount: number, selectedLine: number): Tool {
  const kind = TOOL_KIND_BY_NAME.get(firstValue(values, 'tool') ?? '');
  if (kind === 'transform') return { kind, steps: readTransformSteps(values.get('step') ?? []) };
  if (kind === 'inverse') return { kind, stretchAt: readLimitedNumber(firstValue(values, 'at')) };
  if (kind === 'gradient') return { kind, at: readLimitedNumber(firstValue(values, 'at')) ?? 0, chord: readChord(firstValue(values, 'chord')) };
  if (kind === 'area') return readAreaTool(values, lineCount, selectedLine);
  return { kind: 'explore' };
}

/** The distance h to the second point: from 0 to 1e6. */
function readChord(text: string | undefined): number | null {
  return readNumberWithin(text, 0, MAX_NUMBER);
}

/** An area without both limits is not an area: the tool falls back to explore. */
function readAreaTool(values: LinkValues, lineCount: number, selectedLine: number): Tool {
  const from = readLimitedNumber(firstValue(values, 'from'));
  const to = readLimitedNumber(firstValue(values, 'to'));
  if (from === null || to === null) return { kind: 'explore' };
  const againstLine = readWholeNumber(firstValue(values, 'against'), 0, MAX_AGAINST_LINE);
  const isUsableAgainst = againstLine !== null && againstLine < lineCount && againstLine !== selectedLine;
  return {
    kind: 'area',
    from,
    to,
    strips: readWholeNumber(firstValue(values, 'strips'), 1, MAX_STRIPS),
    against: isUsableAgainst ? againstLine : null,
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
  if (name === 'move' && numberTexts.length === 2) {
    const right = readLimitedNumber(numberTexts[0]);
    const up = readLimitedNumber(numberTexts[1]);
    return right === null || up === null ? null : { kind: 'translate', right, up };
  }
  if ((name === 'sx' || name === 'sy') && numberTexts.length === 1) {
    const factor = readStretchFactor(numberTexts[0]);
    if (factor === null) return null;
    return name === 'sx' ? { kind: 'stretch-x', factor } : { kind: 'stretch-y', factor };
  }
  if (numberTexts.length !== 0) return null;
  if (name === 'rx') return { kind: 'reflect-in-x-axis' };
  if (name === 'ry') return { kind: 'reflect-in-y-axis' };
  if (name === 'modout') return { kind: 'modulus-of-output' };
  if (name === 'modin') return { kind: 'modulus-of-input' };
  if (name === 'recip') return { kind: 'reciprocal' };
  return null;
}

/** A stretch factor's size is from 1e-3 to 1e3; it may be negative. */
function readStretchFactor(text: string | undefined): number | null {
  const factor = readNumber(text);
  if (factor === null) return null;
  const size = Math.abs(factor);
  return size >= MIN_STRETCH_FACTOR && size <= MAX_STRETCH_FACTOR ? factor : null;
}

/** "left,right,bottom,top". Both ends in order, and each side usable (see isWindowSideUsable). */
function readWindow(text: string | undefined): AppState['window'] {
  if (text === undefined) return null;
  const numbers = text.split(',').map((part) => readNumber(part));
  const [left = null, right = null, bottom = null, top = null] = numbers;
  if (numbers.length !== 4 || left === null || right === null || bottom === null || top === null) return null;
  if (!(left < right && bottom < top)) return null;
  const isXUsable = isWindowSideUsable(right - left, Math.max(Math.abs(left), Math.abs(right)));
  const isYUsable = isWindowSideUsable(top - bottom, Math.max(Math.abs(bottom), Math.abs(top)));
  return isXUsable && isYUsable ? { left, right, bottom, top } : null;
}

// ---------- Writing the address ----------

/** Only ranges that reading would give back, in the order of the letters. */
function encodeRanges(ranges: SliderRanges): NameValuePair[] {
  return PARAMETER_NAMES.flatMap((name): NameValuePair[] => {
    const range = ranges[name];
    if (range === undefined || isUsualRange(range) || !isAllowedRange(range)) return [];
    const { from, to, step } = range;
    return [['range', [name, from, to, ...(step === null ? [] : [step])].join(',')]];
  });
}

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
