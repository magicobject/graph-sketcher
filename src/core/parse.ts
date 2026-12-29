// The parser. Its parts are in the parse-*.ts files beside this one.
import { constantOfTokens, mayBarsOpenAfterValue } from './parse-constant.ts';
import { emptyNotes, type ReadingNotes, type Segment } from './parse-expression.ts';
import { emptyLine, ParseFailure, tooLong } from './parse-failure.ts';
import { readBody, readDomain } from './parse-line.ts';
import { findSuggestions } from './parse-suggest.ts';
import { tokenise, type Token } from './parse-tokens.ts';
import type { Interval, ParseResult, Statement } from './types.ts';

const MAX_TEXT_LENGTH = 200;

/** The value of text with no letters in it but pi and e: "2pi", "-3/2", "ln 3". null when it is anything else, or not finite. */
export function constantValue(text: string): number | null {
  if (text.length > MAX_TEXT_LENGTH) return null;
  try {
    return constantOfTokens(tokenise(text));
  } catch (error) {
    if (error instanceof ParseFailure) return null;
    throw error;
  }
}

function withDomain(statement: Statement, domain: Interval | null): Statement {
  switch (statement.kind) {
    case 'cartesian':
    case 'sideways':
    case 'polar':
    case 'parametric': return { ...statement, domain };
    case 'polar-line':
    case 'implicit':
    case 'region':
    case 'point': return statement;
    default: {
      const unhandled: never = statement;
      return unhandled;
    }
  }
}

interface ReadLine {
  readonly statement: Statement;
  /** The tokens before any "for", and how they were read. */
  readonly bodyTokens: readonly Token[];
  readonly notes: ReadingNotes;
}

/** Throws ParseFailure for a line that cannot be read. */
function readLine(text: string): ReadLine {
  if (text.length > MAX_TEXT_LENGTH) throw tooLong({ start: MAX_TEXT_LENGTH, end: text.length });
  const tokens = tokenise(text);
  if (tokens.length === 0) throw emptyLine({ start: 0, end: 0 });

  const forIndex = tokens.findIndex((token) => token.kind === 'for');
  const forToken = tokens[forIndex];
  const body: Segment = {
    tokens: forToken === undefined ? tokens : tokens.slice(0, forIndex),
    endPosition: forToken?.start ?? tokens.at(-1)?.end ?? 0,
    mayBarsOpenAfterValue: mayBarsOpenAfterValue(tokens),
    notes: emptyNotes(),
  };
  const { statement, domainVariable } = readBody(body);
  const domain = readDomain(forToken === undefined ? [] : tokens.slice(forIndex + 1), forToken, domainVariable);
  return { statement: withDomain(statement, domain), bodyTokens: body.tokens, notes: body.notes };
}

/** A suggestion is only worth offering if what a tap puts in the box can be read: it must not be too long or too deep. */
function canBeRead(text: string): boolean {
  try {
    readLine(text);
    return true;
  } catch (error) {
    if (error instanceof ParseFailure) return false;
    throw error;
  }
}

/** Turns one typed line into a statement. Never throws. Rules: docs/spec/1-input-language.md. */
export function parseStatement(text: string): ParseResult {
  try {
    const { statement, bodyTokens, notes } = readLine(text);
    const suggestions = findSuggestions(text, bodyTokens, notes).filter(({ replacement }) => canBeRead(replacement));
    return { ok: true, statement, suggestions };
  } catch (error) {
    if (error instanceof ParseFailure) return { ok: false, code: error.code, range: error.range, message: error.message };
    throw error;
  }
}
