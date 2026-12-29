// Decides what kind of line was typed (spec 1.1), and reads its domain.
import { constantOfTokens } from './parse-constant.ts';
import { readExpression, type Segment } from './parse-expression.ts';
import {
  curveInT, domainNotAllowed, equationsInT, gradientNotation, lettersInDomain, lettersInPair, missingEquals, mixedVariables,
  notACurveName, nothingToDraw, onlyOfX, onlyXInDefinition, ParseFailure, polarForm, settingSlider, twoEquals, twoSigns, unreadableDomain,
} from './parse-failure.ts';
import { isSymbol, isVariable, partnerIndex, type Token } from './parse-tokens.ts';
import type { Interval, Relation, Statement, TextRange, VariableName } from './types.ts';

type Letter = VariableName | 'r';
type VariableToken = Extract<Token, { readonly kind: 'variable' }>;

/** What the line says, before its domain: the statement, and the variable a domain would be about (null: it takes none). */
export interface Reading {
  readonly statement: Statement;
  readonly domainVariable: VariableName | null;
}

const rangeOf = (tokens: readonly Token[]): TextRange => ({ start: tokens[0]?.start ?? 0, end: tokens.at(-1)?.end ?? 0 });

const variablesIn = (tokens: readonly Token[]): VariableToken[] => tokens.filter((token) => token.kind === 'variable');
const usesVariable = (tokens: readonly Token[], name: Letter): boolean => tokens.some((token) => isVariable(token, name));

const familyOf = (name: Letter): 'x and y' | 't' | 'r and theta' => {
  if (name === 'x' || name === 'y') return 'x and y';
  return name === 't' ? 't' : 'r and theta';
};

/** The message for a letter that does not belong. It only names letters that are really in the line. */
function strayLetter(stray: VariableToken, line: readonly Token[], expected: Letter): ParseFailure {
  const others = variablesIn(line).filter((token) => familyOf(token.name) !== familyOf(stray.name));
  const partner = others.find((token) => token.name === expected) ?? others[0];
  const range = { start: stray.start, end: stray.end };
  if (partner !== undefined) return mixedVariables(stray.name, partner.name, range);
  if (stray.name === 't') return curveInT(rangeOf(line));
  if (stray.name === 'theta') return polarForm(rangeOf(line));
  return mixedVariables(stray.name, expected, range);
}

/** Refuses the first variable of "tokens" that does not belong in this kind of line. */
function allowOnly(tokens: readonly Token[], allowed: readonly VariableName[], line: readonly Token[], expected: Letter): void {
  const stray = variablesIn(tokens).find((token) => !allowed.some((name) => name === token.name));
  if (stray !== undefined) throw strayLetter(stray, line, expected);
}

/** r may only stand alone before "=". */
function refuseOtherUsesOfR(tokens: readonly Token[]): void {
  const index = tokens.findIndex((token, at) => {
    const following = tokens[at + 1];
    const isSubject = at === 0 && following?.kind === 'relation' && following.relation === 'equals';
    return isVariable(token, 'r') && !isSubject;
  });
  const letter = tokens[index];
  if (letter === undefined) return;
  const exponent = isSymbol(tokens[index + 1], '^') ? tokens[index + 2] : undefined;
  throw polarForm({ start: letter.start, end: exponent?.end ?? letter.end });
}

/** dy/dx, d/dx and d^2y/dx^2, wherever they are typed. */
function refuseGradientNotation(tokens: readonly Token[]): void {
  const isD = (at: number): boolean => {
    const token = tokens[at];
    return token?.kind === 'parameter' && token.name === 'd';
  };
  const isSquaredAt = (at: number): boolean => {
    const exponent = tokens[at + 1];
    return isSymbol(tokens[at], '^') && exponent?.kind === 'number' && exponent.value === 2;
  };
  /** The index of the last token of the derivative that starts at "from", or null. */
  const derivativeEnd = (from: number): number | null => {
    if (!isD(from)) return null;
    const isSecond = isSquaredAt(from + 1);
    let at = from + (isSecond ? 3 : 1);
    if (isVariable(tokens[at], 'y')) at += 1;
    // d/dx has no y, but the second derivative is only d^2y/dx^2.
    else if (isSecond) return null;
    if (!isSymbol(tokens[at], '/') || !isD(at + 1) || !isVariable(tokens[at + 2], 'x')) return null;
    if (!isSecond) return at + 2;
    return isSquaredAt(at + 3) ? at + 4 : null;
  };
  for (const from of tokens.keys()) {
    const end = derivativeEnd(from);
    if (end !== null) throw gradientNotation(rangeOf(tokens.slice(from, end + 1)));
  }
}

/** "(2, 3)" or "(cos t, sin t)", or null when the line is not one pair of brackets with a comma inside. */
function splitPair(body: Segment): readonly [Segment, Segment] | null {
  const { tokens } = body;
  if (!isSymbol(tokens[0], '(')) return null;
  let depth = 0;
  let commaIndex = -1;
  let closerIndex = tokens.length;
  for (const [index, token] of tokens.entries()) {
    if (isSymbol(token, '(')) depth += 1;
    if (isSymbol(token, ')')) depth -= 1;
    if (depth === 0) {
      closerIndex = index;
      break;
    }
    if (depth === 1 && commaIndex < 0 && isSymbol(token, ',')) commaIndex = index;
  }
  const comma = tokens[commaIndex];
  if (comma === undefined || closerIndex < tokens.length - 1) return null;
  return [
    { ...body, tokens: tokens.slice(1, commaIndex), endPosition: comma.start },
    { ...body, tokens: tokens.slice(commaIndex + 1, closerIndex), endPosition: tokens[closerIndex]?.start ?? body.endPosition },
  ];
}

function readPair([first, second]: readonly [Segment, Segment]): Reading {
  const both = [...first.tokens, ...second.tokens];
  const isParametric = usesVariable(both, 't');
  if (isParametric) allowOnly(both, ['t'], both, 't');
  else {
    const [letter] = variablesIn(both);
    if (letter !== undefined) throw lettersInPair({ start: letter.start, end: letter.end });
  }
  const x = readExpression(first);
  const y = readExpression(second);
  return isParametric
    ? { statement: { kind: 'parametric', x, y, domain: null }, domainVariable: 't' }
    : { statement: { kind: 'point', x, y }, domainVariable: null };
}

/** Left sides that look like defining a function, or setting a slider, in a way that cannot be typed. */
function refuseDefinition(left: Segment, right: Segment): void {
  const { tokens } = left;
  const [first] = tokens;
  if (first === undefined) return;
  const isOfX = (openAt: number): boolean => tokens.length === openAt + 3 && isSymbol(tokens[openAt], '(') && isVariable(tokens[openAt + 1], 'x') && isSymbol(tokens[openAt + 2], ')');
  if (first.kind === 'parameter') {
    if (isOfX(1)) throw notACurveName(rangeOf(tokens));
    const isValue = right.tokens.every((token) => token.kind !== 'variable' && token.kind !== 'reference');
    if (tokens.length === 1 && right.tokens.length > 0 && isValue) throw settingSlider(first.name, rangeOf(tokens));
  }
  if (first.kind === 'reference') {
    let openAt = 1;
    while (isSymbol(tokens[openAt], "'")) openAt += 1;
    const isApplication = isSymbol(tokens[openAt], '(') && partnerIndex(tokens, openAt, 1) === tokens.length - 1;
    if (isApplication && !(openAt === 1 && isOfX(1))) throw onlyOfX(first.name, rangeOf(tokens));
  }
}

function readEquation(left: Segment, right: Segment, line: readonly Token[]): Reading {
  refuseDefinition(left, right);
  const [first, second, third, fourth] = left.tokens;
  const isDefinition = left.tokens.length === 4 && first?.kind === 'reference' && isSymbol(second, '(') && isVariable(third, 'x') && isSymbol(fourth, ')');
  if (isDefinition) {
    const other = variablesIn(right.tokens).find((token) => token.name !== 'x');
    if (other !== undefined) throw onlyXInDefinition(first.name, { start: other.start, end: other.end });
    return { statement: { kind: 'cartesian', name: first.name, body: readExpression(right), domain: null }, domainVariable: 'x' };
  }
  const subject = left.tokens.length === 1 && first?.kind === 'variable' ? first.name : null;
  if (subject === 'y' && !usesVariable(right.tokens, 'y') && !usesVariable(right.tokens, 't') && !usesVariable(right.tokens, 'theta')) {
    return { statement: { kind: 'cartesian', name: null, body: readExpression(right), domain: null }, domainVariable: 'x' };
  }
  if (subject === 'x' && variablesIn(right.tokens).every((token) => token.name === 'y')) {
    return { statement: { kind: 'sideways', body: readExpression(right), domain: null }, domainVariable: 'y' };
  }
  if (subject === 'r') {
    allowOnly(right.tokens, ['theta'], line, 'r');
    return { statement: { kind: 'polar', body: readExpression(right), domain: null }, domainVariable: 'theta' };
  }
  if (subject === 'theta') {
    allowOnly(right.tokens, [], line, 'theta');
    return { statement: { kind: 'polar-line', angle: readExpression(right) }, domainVariable: null };
  }
  allowOnly(line, ['x', 'y'], line, 'x');
  const statement: Statement = { kind: 'implicit', left: readExpression(left), right: readExpression(right) };
  if (variablesIn(line).length === 0) throw nothingToDraw(rangeOf(line));
  return { statement, domainVariable: null };
}

/** A line with no equals or inequality sign. */
function readBare(body: Segment): Reading {
  const { tokens } = body;
  if (usesVariable(tokens, 'theta')) {
    allowOnly(tokens, ['theta'], tokens, 'theta');
    return { statement: { kind: 'polar', body: readExpression(body), domain: null }, domainVariable: 'theta' };
  }
  const hasY = usesVariable(tokens, 'y');
  allowOnly(tokens, hasY ? ['x', 'y'] : ['x'], tokens, 'x');
  const expr = readExpression(body);
  if (hasY) throw missingEquals({ start: body.endPosition, end: body.endPosition });
  return { statement: { kind: 'cartesian', name: null, body: expr, domain: null }, domainVariable: 'x' };
}

/** More than one equals or inequality sign. */
function severalSigns(tokens: readonly Token[]): ParseFailure {
  const signs = tokens.filter((token) => token.kind === 'relation');
  const second = signs[1] ?? tokens[0];
  const range = { start: second?.start ?? 0, end: second?.end ?? 0 };
  if (signs.some((sign) => sign.relation !== 'equals')) return twoSigns(range);
  const commaAt = tokens.findIndex((token) => isSymbol(token, ','));
  const startsEquation = (at: number, name: Letter): boolean => isVariable(tokens[at], name) && tokens[at + 1]?.kind === 'relation';
  const isXThenY = startsEquation(0, 'x') && startsEquation(commaAt + 1, 'y');
  const isYThenX = startsEquation(0, 'y') && startsEquation(commaAt + 1, 'x');
  const isPairOfEquations = commaAt > 0 && (isXThenY || isYThenX) && usesVariable(tokens, 't');
  return isPairOfEquations ? equationsInT(rangeOf(tokens)) : twoEquals(range);
}

/** Decides the kind of line, in the order of spec 1.1. */
export function readBody(body: Segment): Reading {
  refuseOtherUsesOfR(body.tokens);
  refuseGradientNotation(body.tokens);
  const pair = splitPair(body);
  if (pair !== null) return readPair(pair);

  const signs = body.tokens.flatMap((token, index) => (token.kind === 'relation' ? [{ token, index }] : []));
  const [sign, secondSign] = signs;
  if (secondSign !== undefined) throw severalSigns(body.tokens);
  if (sign === undefined) return readBare(body);

  const left: Segment = { ...body, tokens: body.tokens.slice(0, sign.index), endPosition: sign.token.start };
  const right: Segment = { ...body, tokens: body.tokens.slice(sign.index + 1) };
  const { relation } = sign.token;
  if (relation === 'equals') return readEquation(left, right, body.tokens);
  allowOnly(body.tokens, ['x', 'y'], body.tokens, 'x');
  const statement: Statement = { kind: 'region', left: readExpression(left), relation, right: readExpression(right) };
  if (variablesIn(body.tokens).length === 0) throw nothingToDraw(rangeOf(body.tokens));
  return { statement, domainVariable: null };
}

/** The range typed after "for", about the curve's own variable. null when there is no "for". */
export function readDomain(domainTokens: readonly Token[], forToken: Token | undefined, variable: VariableName | null): Interval | null {
  if (forToken === undefined) return null;
  refuseGradientNotation(domainTokens);
  const range: TextRange = { start: domainTokens[0]?.start ?? forToken.start, end: domainTokens.at(-1)?.end ?? forToken.end };
  if (variable === null) throw domainNotAllowed({ start: forToken.start, end: range.end });

  const sides: Token[][] = [[]];
  const relations: Relation[] = [];
  for (const token of domainTokens) {
    if (token.kind !== 'relation') sides.at(-1)?.push(token);
    else {
      if (token.relation === 'equals') throw unreadableDomain(range);
      relations.push(token.relation);
      sides.push([]);
    }
  }
  const variableSide = sides.findIndex((side) => side.length === 1 && isVariable(side[0], variable));
  const isLessThan = relations.map((relation) => relation === 'less' || relation === 'lessOrEqual');
  const isOneWay = isLessThan.every((isLess) => isLess === isLessThan[0]);
  const isWellFormed = (sides.length === 2 && variableSide >= 0) || (sides.length === 3 && variableSide === 1 && isOneWay);
  if (!isWellFormed) throw unreadableDomain(range);

  let interval: Interval = { from: -Infinity, to: Infinity, includesFrom: false, includesTo: false };
  for (const [index, relation] of relations.entries()) {
    const isVariableOnLeft = index === variableSide;
    const endTokens = sides[isVariableOnLeft ? index + 1 : index] ?? [];
    if (endTokens.some((token) => token.kind === 'variable' || token.kind === 'parameter' || token.kind === 'reference')) throw lettersInDomain(range);
    const end = constantOfTokens(endTokens);
    if (end === null) throw unreadableDomain(range);
    const isIncluded = relation === 'lessOrEqual' || relation === 'greaterOrEqual';
    const isUpperEnd = isLessThan[index] === isVariableOnLeft;
    interval = isUpperEnd ? { ...interval, to: end, includesTo: isIncluded } : { ...interval, from: end, includesFrom: isIncluded };
  }
  if (interval.from >= interval.to) throw unreadableDomain(range);
  return interval;
}
