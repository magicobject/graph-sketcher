import { parseCommand } from '../src/core/command.ts';
import { defaultState, encodeState } from '../src/core/link.ts';
import { parseStatement } from '../src/core/parse.ts';
import type { AngleUnit, AppState, Level } from '../src/core/types.ts';

export type CliRequest =
  | { readonly kind: 'open' | 'print'; readonly url: string }
  | { readonly kind: 'help'; readonly message: string }
  | { readonly kind: 'mistake'; readonly message: string };

export const HELP_TEXT = [
  'Usage: sketch "curve" ["curve" ...] [command] [options]',
  '',
  'Opens Graph sketcher in your browser with the curves you type. Each word, or quoted phrase, is one curve or one command.',
  '',
  'Examples:',
  '  sketch "y = x^2 - 4" "y = x" "area 0 to 3" --level a-level',
  '  sketch "sin x" --degrees --print',
  '  sketch "x^2" "window -5 to 5" --local',
  '',
  'Options:',
  '  --degrees, --radians   the angle unit (a level gives its usual unit when neither is given)',
  '  --level gcse|a-level|further',
  '  --sketch               exam-style sketch: no grid, only the key features labelled',
  '  --print                print the address instead of opening the browser',
  '  --local                use the copy built on this computer (run npm run build first)',
  '  --help                 show this help',
].join('\n');

const HELP_OPTION = '--help';
const MAX_LINES = 6;
const LEVELS: readonly Level[] = ['gcse', 'a-level', 'further'];
const OPTIONS_SUMMARY = 'Options are --degrees, --radians, --level, --sketch, --print, --local and --help.';
const LEVEL_MESSAGE = 'Type --level with gcse, a-level or further after it.';
const TOO_MANY_LINES_MESSAGE = 'Use at most 6 lines.';
const CLEAR_MESSAGE = 'There is nothing to clear here. Each word is drawn as a curve, so leave out clear.';

/** What the words so far have set. The address is worked out from this once every word has been read. */
interface Reading {
  readonly state: AppState;
  /** Set by --degrees or --radians. null: the level's usual unit. */
  readonly angleUnitChosen: AngleUnit | null;
  readonly printOnly: boolean;
  readonly useLocal: boolean;
}

/** One step: the reading it leads to and how many words it used (--level takes the word after it too). */
type ReadStep =
  | { readonly kind: 'read'; readonly reading: Reading; readonly wordsUsed: 1 | 2 }
  | { readonly kind: 'mistake'; readonly message: string };

const STARTING_READING: Reading = { state: defaultState(), angleUnitChosen: null, printOnly: false, useLocal: false };

/**
 * Turns the words after "sketch" into an address, or into the help text or the one mistake to explain.
 * Pure: it opens nothing. Curves and commands go through the app's own parser (docs/spec/3-tools.md, sections 8 and 9).
 */
export function requestFromArguments(words: readonly string[], liveUrl: string, localUrl: string): CliRequest {
  if (words.includes(HELP_OPTION)) return { kind: 'help', message: HELP_TEXT };
  let reading = STARTING_READING;
  let position = 0;
  while (position < words.length) {
    const word = words[position] ?? '';
    const step = word.startsWith('--') ? readOption(reading, word, words[position + 1]) : readCurveWord(reading, word);
    if (step.kind === 'mistake') return { kind: 'mistake', message: step.message };
    reading = step.reading;
    position += step.wordsUsed;
  }
  return addressFor(reading, liveUrl, localUrl);
}

function read(reading: Reading, wordsUsed: 1 | 2 = 1): ReadStep {
  return { kind: 'read', reading, wordsUsed };
}

function mistake(message: string): ReadStep {
  return { kind: 'mistake', message };
}

function withState(reading: Reading, changes: Partial<AppState>): Reading {
  return { ...reading, state: { ...reading.state, ...changes } };
}

function readOption(reading: Reading, option: string, nextWord: string | undefined): ReadStep {
  switch (option) {
    case '--degrees': return read({ ...reading, angleUnitChosen: 'degrees' });
    case '--radians': return read({ ...reading, angleUnitChosen: 'radians' });
    case '--sketch': return read(withState(reading, { sketchStyle: true }));
    case '--print': return read({ ...reading, printOnly: true });
    case '--local': return read({ ...reading, useLocal: true });
    case '--level': return readLevel(reading, nextWord);
    default: return mistake(`Unknown option ${JSON.stringify(option)}. ${OPTIONS_SUMMARY}`);
  }
}

function readLevel(reading: Reading, levelWord: string | undefined): ReadStep {
  const level = LEVELS.find((candidate) => candidate === levelWord);
  if (level === undefined) return mistake(LEVEL_MESSAGE);
  return read(withState(reading, { level }), 2);
}

function readCurveWord(reading: Reading, word: string): ReadStep {
  const command = parseCommand(word);
  switch (command.kind) {
    case 'draw': return readLine(reading, command.text);
    case 'use-tool': return read(withState(reading, { tool: command.tool }));
    case 'set-window': return read(withState(reading, { window: windowWithXRange(command.left, command.right) }));
    case 'fit': return read(withState(reading, { window: null }));
    case 'clear': return mistake(CLEAR_MESSAGE);
    case 'not-understood': return mistake(command.message);
    default: {
      const unhandled: never = command;
      return unhandled;
    }
  }
}

function readLine(reading: Reading, text: string): ReadStep {
  if (reading.state.lines.length >= MAX_LINES) return mistake(TOO_MANY_LINES_MESSAGE);
  const parsed = parseStatement(text);
  if (!parsed.ok) return mistake(parsed.message);
  return read(withState(reading, { lines: [...reading.state.lines, text] }));
}

/** The y range is as wide as the x range and centred on 0 (docs/spec/3-tools.md, L6). */
function windowWithXRange(left: number, right: number): NonNullable<AppState['window']> {
  const widthUnits = right - left;
  return { left, right, bottom: -widthUnits / 2, top: widthUnits / 2 };
}

/** Same as the app's own rule (docs/spec/5-architecture.md, 5.2): the GCSE level is in degrees, the others in radians. */
function angleUnitForLevel(level: Level): AngleUnit {
  return level === 'gcse' ? 'degrees' : 'radians';
}

function addressFor(reading: Reading, liveUrl: string, localUrl: string): CliRequest {
  const state: AppState = { ...reading.state, angleUnit: reading.angleUnitChosen ?? angleUnitForLevel(reading.state.level) };
  const baseUrl = reading.useLocal ? localUrl : liveUrl;
  const link = encodeState(state);
  const url = link === encodeState(defaultState()) ? baseUrl : `${baseUrl}#${link}`;
  return reading.printOnly ? { kind: 'print', url } : { kind: 'open', url };
}
