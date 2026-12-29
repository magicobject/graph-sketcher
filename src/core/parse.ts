import { PARAMETER_NAMES } from './types.ts';
import type {
  BinaryOperator, CurveName, Expr, FunctionName, Interval, ParameterName, ParseErrorCode, ParseResult,
  Relation, Statement, Suggestion, TextRange, VariableName,
} from './types.ts';

const MAX_TEXT_LENGTH = 200;
const MAX_NESTING_DEPTH = 60;

// ---------- Mistakes ----------

/** Thrown inside this file only: parseStatement and constantValue turn it into their result. */
class ParseFailure extends Error {
  readonly code: ParseErrorCode;
  readonly range: TextRange;
  constructor(code: ParseErrorCode, range: TextRange, message: string) {
    super(message);
    this.code = code;
    this.range = range;
  }
}

const emptyLine = (): ParseFailure => new ParseFailure('empty', { start: 0, end: 0 }, 'Type an equation, such as y = x^2 - 4.');
const missingValue = (range: TextRange): ParseFailure => new ParseFailure('missing-value', range, 'Something is missing here.');
const unknownWord = (word: string, range: TextRange): ParseFailure => new ParseFailure('unknown-word', range, `I don't know the word "${word}".`);
const unknownSymbol = (symbol: string, range: TextRange): ParseFailure => new ParseFailure('unknown-symbol', range, `I don't know the symbol "${symbol}".`);
const extraBracket = (range: TextRange): ParseFailure => new ParseFailure('extra-bracket', range, 'This bracket has no partner.');
const twoEquals = (range: TextRange): ParseFailure => new ParseFailure('two-equals', range, 'There are two equals signs. Use one.');
const missingEquals = (range: TextRange): ParseFailure => new ParseFailure('missing-equals', range, 'This has x and y but no equals sign.');
const badDomain = (range: TextRange): ParseFailure => new ParseFailure('bad-domain', range, 'This range is empty or I can\'t read it. Try 0 <= x < 3.');
const tooLong = (range: TextRange): ParseFailure => new ParseFailure('too-long', range, 'This is too long for me.');

const writtenName = (name: VariableName | 'r'): string => (name === 'theta' ? '\u03b8' : name);

/** partner is the letter this kind of line is about, or 'numbers' where no letter is allowed. */
function mixedVariables(token: TextRange & { readonly name: VariableName | 'r' }, partner: VariableName | 'numbers'): ParseFailure {
  const other = partner === 'numbers' ? 'these numbers' : writtenName(partner);
  return new ParseFailure(
    'mixed-variables', { start: token.start, end: token.end },
    `I can't mix ${writtenName(token.name)} with ${other}. Use x and y, or t, or r and \u03b8.`,
  );
}

// ---------- Splitting the text into tokens ----------

type FunctionWord =
  | { readonly type: 'call'; readonly name: FunctionName }
  | { readonly type: 'log' }
  | { readonly type: 'root'; readonly degree: 2 | 3 }
  | { readonly type: 'exp' };

type PunctuationSymbol = '+' | '-' | '*' | '/' | '^' | '(' | ')' | '|' | ',' | '_' | "'";

type TokenMeaning =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'constant'; readonly name: 'pi' | 'e' }
  /** r is not a VariableName: it may only stand alone before "=", and never becomes part of a tree. */
  | { readonly kind: 'variable'; readonly name: VariableName | 'r' }
  | { readonly kind: 'parameter'; readonly name: ParameterName }
  | { readonly kind: 'function'; readonly word: FunctionWord }
  | { readonly kind: 'reference'; readonly name: CurveName }
  | { readonly kind: 'for' }
  | { readonly kind: 'symbol'; readonly symbol: PunctuationSymbol }
  | { readonly kind: 'relation'; readonly relation: Relation | 'equals' };

type Token = TokenMeaning & TextRange;

const TRIG_NAMES = ['sin', 'cos', 'tan', 'sec', 'cosec', 'cot'] as const;
const HYPERBOLIC_NAMES = ['sinh', 'cosh', 'tanh', 'sech', 'cosech', 'coth'] as const;
const INVERSE_OF: Readonly<Partial<Record<FunctionName, FunctionName>>> = {
  sin: 'asin', cos: 'acos', tan: 'atan', sec: 'asec', cosec: 'acosec', cot: 'acot',
  sinh: 'asinh', cosh: 'acosh', tanh: 'atanh', sech: 'asech', cosech: 'acosech', coth: 'acoth',
};
const OTHER_SPELLINGS: Readonly<Partial<Record<FunctionName, string>>> = { cosec: 'csc', cosech: 'csch' };

function knownWords(): ReadonlyMap<string, TokenMeaning> {
  const words = new Map<string, TokenMeaning>();
  const addFunction = (spelling: string, word: FunctionWord): void => { words.set(spelling, { kind: 'function', word }); };
  const addWithInverses = (name: FunctionName, inversePrefixes: readonly string[]): void => {
    const inverse = INVERSE_OF[name];
    for (const spelling of [name, OTHER_SPELLINGS[name]]) {
      if (spelling === undefined || inverse === undefined) continue;
      addFunction(spelling, { type: 'call', name });
      for (const prefix of inversePrefixes) addFunction(prefix + spelling, { type: 'call', name: inverse });
    }
  };
  for (const name of TRIG_NAMES) addWithInverses(name, ['a', 'arc']);
  for (const name of HYPERBOLIC_NAMES) addWithInverses(name, ['a', 'arc', 'ar']);
  addFunction('ln', { type: 'call', name: 'ln' });
  addFunction('abs', { type: 'call', name: 'abs' });
  addFunction('log', { type: 'log' });
  addFunction('sqrt', { type: 'root', degree: 2 });
  addFunction('cbrt', { type: 'root', degree: 3 });
  addFunction('exp', { type: 'exp' });
  words.set('pi', { kind: 'constant', name: 'pi' });
  words.set('e', { kind: 'constant', name: 'e' });
  words.set('theta', { kind: 'variable', name: 'theta' });
  for (const name of ['x', 'y', 't', 'r'] as const) words.set(name, { kind: 'variable', name });
  for (const name of PARAMETER_NAMES) words.set(name, { kind: 'parameter', name });
  for (const name of ['f', 'g'] as const) words.set(name, { kind: 'reference', name });
  words.set('for', { kind: 'for' });
  return words;
}

const WORDS = knownWords();
const LONGEST_WORD_LENGTH = Math.max(...[...WORDS.keys()].map((word) => word.length));

const symbolMeaning = (symbol: PunctuationSymbol): TokenMeaning => ({ kind: 'symbol', symbol });
const relationMeaning = (relation: Relation | 'equals'): TokenMeaning => ({ kind: 'relation', relation });

/** Signs written with one or two characters. Two-character signs come first. */
const SIGNS: readonly (readonly [string, TokenMeaning])[] = [
  ['<=', relationMeaning('lessOrEqual')], ['>=', relationMeaning('greaterOrEqual')],
  ['\u2264', relationMeaning('lessOrEqual')], ['\u2265', relationMeaning('greaterOrEqual')],
  ['<', relationMeaning('less')], ['>', relationMeaning('greater')], ['=', relationMeaning('equals')],
  ['+', symbolMeaning('+')], ['-', symbolMeaning('-')], ['\u2212', symbolMeaning('-')], ['\u2013', symbolMeaning('-')],
  ['*', symbolMeaning('*')], ['\u00d7', symbolMeaning('*')], ['\u00b7', symbolMeaning('*')],
  ['/', symbolMeaning('/')], ['\u00f7', symbolMeaning('/')], ['^', symbolMeaning('^')],
  ['(', symbolMeaning('(')], [')', symbolMeaning(')')], ['|', symbolMeaning('|')],
  [',', symbolMeaning(',')], ['_', symbolMeaning('_')], ["'", symbolMeaning("'")],
  ['\u03c0', { kind: 'constant', name: 'pi' }], ['\u03b8', { kind: 'variable', name: 'theta' }],
  ['\u221a', { kind: 'function', word: { type: 'root', degree: 2 } }],
  ['\u221b', { kind: 'function', word: { type: 'root', degree: 3 } }],
];

const SUPERSCRIPT_DIGITS: Readonly<Partial<Record<string, string>>> = { '\u00b2': '2', '\u00b3': '3' };

/** Splits a run of letters into known names, longest first. The whole run is refused if any part is unknown. */
function tokeniseWord(lowered: string, typed: string, start: number): Token[] {
  const tokens: Token[] = [];
  let position = 0;
  while (position < lowered.length) {
    let length = Math.min(LONGEST_WORD_LENGTH, lowered.length - position);
    let meaning = WORDS.get(lowered.slice(position, position + length));
    while (meaning === undefined && length > 1) {
      length -= 1;
      meaning = WORDS.get(lowered.slice(position, position + length));
    }
    if (meaning === undefined) throw unknownWord(typed, { start, end: start + typed.length });
    tokens.push({ ...meaning, start: start + position, end: start + position + length });
    position += length;
  }
  return tokens;
}

function tokenise(text: string): Token[] {
  // Only letters are lowered, one for one, so positions in the lowered text are positions in the typed text.
  const lowered = text.replace(/[A-Z\u0398\u03a0]/g, (letter) => letter.toLowerCase());
  const tokens: Token[] = [];
  let position = 0;
  const matchHere = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = position;
    return pattern.exec(lowered)?.[0];
  };
  while (position < lowered.length) {
    const start = position;
    const space = matchHere(/\s+/y);
    if (space !== undefined) {
      position += space.length;
      continue;
    }
    const letters = matchHere(/[a-z]+/y);
    if (letters !== undefined) {
      position += letters.length;
      tokens.push(...tokeniseWord(letters, text.slice(start, position), start));
      continue;
    }
    const digits = matchHere(/\d+(\.\d*)?|\.\d+/y);
    // A full stop straight after a number (1.2.3) is a mistake, not the start of a second number.
    if (digits !== undefined && !(digits.startsWith('.') && /[\d.]/.test(lowered[start - 1] ?? ''))) {
      position += digits.length;
      tokens.push({ kind: 'number', value: Number(digits), start, end: position });
      continue;
    }
    const superscripts = matchHere(/[\u00b2\u00b3]+/y);
    if (superscripts !== undefined) {
      position += superscripts.length;
      const exponent = Number([...superscripts].map((superscript) => SUPERSCRIPT_DIGITS[superscript]).join(''));
      tokens.push({ kind: 'symbol', symbol: '^', start, end: position }, { kind: 'number', value: exponent, start, end: position });
      continue;
    }
    const sign = SIGNS.find(([spelling]) => lowered.startsWith(spelling, position));
    if (sign === undefined) {
      const symbol = String.fromCodePoint(text.codePointAt(start) ?? 0);
      throw unknownSymbol(symbol, { start, end: start + symbol.length });
    }
    position += sign[0].length;
    tokens.push({ ...sign[1], start, end: position });
  }
  return tokens;
}

const isSymbol = (token: Token | undefined, symbol: PunctuationSymbol): boolean => token?.kind === 'symbol' && token.symbol === symbol;
const isVariable = (token: Token | undefined, name: VariableName | 'r'): boolean => token?.kind === 'variable' && token.name === name;

// ---------- Building the tree ----------

const numberExpr = (value: number): Expr => ({ kind: 'number', value });
const binaryExpr = (operator: BinaryOperator, left: Expr, right: Expr): Expr => ({ kind: 'binary', operator, left, right });
const raised = (base: Expr, exponent: Expr | null): Expr => (exponent === null ? base : binaryExpr('power', base, exponent));

function containsUnknown(expr: Expr): boolean {
  switch (expr.kind) {
    case 'number':
    case 'constant': return false;
    case 'variable':
    case 'parameter':
    case 'reference': return true;
    case 'negate':
    case 'restrict': return containsUnknown(expr.operand);
    case 'binary': return containsUnknown(expr.left) || containsUnknown(expr.right);
    case 'call':
    case 'root': return containsUnknown(expr.argument);
    case 'log': return containsUnknown(expr.base) || containsUnknown(expr.argument);
    default: {
      const unhandled: never = expr;
      return unhandled;
    }
  }
}

/** The argument of a function typed without a bracket, kept for "Did you mean". */
interface BracketlessArgument { readonly first: Token; readonly last: Token }

/** A run of tokens to be read as one expression: one side of a sign, or one part of a pair. */
interface Segment {
  readonly tokens: readonly Token[];
  /** Where "something is missing" points when the tokens run out. */
  readonly endPosition: number;
  /** Filled in while reading. All the segments of a line share one list. */
  readonly bracketlessArguments: BracketlessArgument[];
}

/** Reads one expression from a segment, by recursive descent in the order of working of spec 1.4. */
class ExpressionReader {
  private readonly segment: Segment;
  private position = 0;
  private depth = 0;
  /** True while the innermost open group is a modulus: a "|" after a value then closes it. */
  private isInsideModulus = false;

  constructor(segment: Segment) {
    this.segment = segment;
  }

  /** The whole segment as one expression. */
  readAll(): Expr {
    const expr = this.sum();
    const leftOver = this.next();
    if (leftOver === undefined) return expr;
    const range = { start: leftOver.start, end: leftOver.end };
    if (isSymbol(leftOver, ')')) throw extraBracket(range);
    // In a line, only ",", "_" and a prime can be left over: everything else continues the expression or splits the line.
    throw unknownSymbol(leftOver.kind === 'symbol' ? leftOver.symbol : '=', range);
  }

  private next(): Token | undefined {
    return this.segment.tokens[this.position];
  }

  private takeSymbol(symbol: PunctuationSymbol): boolean {
    if (!isSymbol(this.next(), symbol)) return false;
    this.position += 1;
    return true;
  }

  private missingHere(): ParseFailure {
    const token = this.next();
    const { endPosition } = this.segment;
    return missingValue(token === undefined ? { start: endPosition, end: endPosition } : { start: token.start, end: token.end });
  }

  private sum(): Expr {
    let total = this.product();
    for (;;) {
      if (this.takeSymbol('+')) total = binaryExpr('add', total, this.product());
      else if (this.takeSymbol('-')) total = binaryExpr('subtract', total, this.product());
      else return total;
    }
  }

  private product(): Expr {
    let total = this.factor();
    for (;;) {
      if (this.takeSymbol('*')) total = binaryExpr('multiply', total, this.factor());
      else if (this.takeSymbol('/')) total = binaryExpr('divide', total, this.factor());
      else if (this.isAtSideBySideValue()) total = binaryExpr('multiply', total, this.factor());
      else return total;
    }
  }

  private isAtSideBySideValue(): boolean {
    const token = this.next();
    switch (token?.kind) {
      case 'number':
      case 'constant':
      case 'variable':
      case 'parameter':
      case 'function':
      case 'reference': return true;
      case 'symbol': return token.symbol === '(' || (token.symbol === '|' && !this.isInsideModulus);
      default: return false;
    }
  }

  /** A value with its powers and any minus sign in front. Every level of nesting passes through here. */
  private factor(): Expr {
    this.depth += 1;
    if (this.depth > MAX_NESTING_DEPTH) throw tooLong({ start: 0, end: this.segment.tokens.at(-1)?.end ?? 0 });
    const expr: Expr = this.takeSymbol('-') ? { kind: 'negate', operand: this.factor() } : this.power();
    this.depth -= 1;
    return expr;
  }

  private power(): Expr {
    const base = this.primary();
    return this.takeSymbol('^') ? binaryExpr('power', base, this.factor()) : base;
  }

  private primary(): Expr {
    const token = this.next();
    if (token === undefined) throw this.missingHere();
    switch (token.kind) {
      case 'number':
        this.position += 1;
        return numberExpr(token.value);
      case 'constant':
        this.position += 1;
        return { kind: 'constant', name: token.name };
      case 'variable':
        if (token.name === 'r') throw mixedVariables(token, 'x');
        this.position += 1;
        return { kind: 'variable', name: token.name };
      case 'parameter':
        this.position += 1;
        return { kind: 'parameter', name: token.name };
      case 'function':
        this.position += 1;
        return this.functionOf(token.word);
      case 'reference':
        this.position += 1;
        return this.reference(token.name);
      case 'symbol':
        if (this.takeSymbol('(')) return this.enclosed(false, ')');
        if (this.takeSymbol('|')) return { kind: 'call', name: 'abs', argument: this.enclosed(true, '|') };
        throw this.missingHere();
      case 'for':
      case 'relation': throw this.missingHere();
      default: {
        const unhandled: never = token;
        return unhandled;
      }
    }
  }

  /** The inside of a bracket or modulus. One left open is closed at the end. */
  private enclosed(isModulus: boolean, closer: ')' | '|'): Expr {
    const wasInsideModulus = this.isInsideModulus;
    this.isInsideModulus = isModulus;
    const inside = this.sum();
    this.isInsideModulus = wasInsideModulus;
    this.takeSymbol(closer);
    return inside;
  }

  private reference(name: CurveName): Expr {
    const derivativeOrder = this.takeSymbol("'") ? (this.takeSymbol("'") ? 2 : 1) : 0;
    if (!isSymbol(this.next(), '(')) throw this.missingHere();
    return { kind: 'reference', name, derivativeOrder, argument: this.primary() };
  }

  private functionOf(word: FunctionWord): Expr {
    switch (word.type) {
      case 'call': {
        const exponent = this.functionPower();
        const inverse = INVERSE_OF[word.name];
        const isMinusOne = exponent?.kind === 'negate' && exponent.operand.kind === 'number' && exponent.operand.value === 1;
        if (isMinusOne && inverse !== undefined) return { kind: 'call', name: inverse, argument: this.functionArgument() };
        return raised({ kind: 'call', name: word.name, argument: this.functionArgument() }, exponent);
      }
      case 'log': {
        const base = this.takeSymbol('_') ? this.logBase() : numberExpr(10);
        const exponent = this.functionPower();
        return raised({ kind: 'log', base, argument: this.functionArgument() }, exponent);
      }
      case 'exp': {
        const exponent = this.functionPower();
        return raised(binaryExpr('power', { kind: 'constant', name: 'e' }, this.functionArgument()), exponent);
      }
      case 'root': {
        const exponent = this.functionPower();
        return raised({ kind: 'root', degree: word.degree, argument: this.rootArgument() }, exponent);
      }
      default: {
        const unhandled: never = word;
        return unhandled;
      }
    }
  }

  /** The 2 of sin^2 x, or null. */
  private functionPower(): Expr | null {
    return this.takeSymbol('^') ? this.factor() : null;
  }

  /** One number, letter or bracket. */
  private logBase(): Expr {
    const kind = this.next()?.kind;
    const isAllowed = kind === 'number' || kind === 'constant' || kind === 'variable' || kind === 'parameter' || isSymbol(this.next(), '(');
    if (!isAllowed) throw this.missingHere();
    return this.primary();
  }

  private isAtBracketOrModulus(): boolean {
    return isSymbol(this.next(), '(') || isSymbol(this.next(), '|');
  }

  /** A number, letter or root: what a function without a bracket may take, apart from brackets. */
  private isPlainValue(token: Token | undefined): boolean {
    switch (token?.kind) {
      case 'number':
      case 'constant':
      case 'variable':
      case 'parameter': return true;
      case 'function': return token.word.type === 'root';
      default: return false;
    }
  }

  private functionArgument(): Expr {
    if (this.isAtBracketOrModulus()) return this.primary();
    const from = this.position;
    const afterMinus = this.segment.tokens[isSymbol(this.next(), '-') ? from + 1 : from];
    if (!this.isPlainValue(afterMinus) && !isSymbol(afterMinus, '(') && !isSymbol(afterMinus, '|')) throw this.missingHere();
    let argument = this.factor();
    // A bracket or modulus joins the argument only while it has no variable or slider yet.
    while (this.isPlainValue(this.next()) || (this.isAtSideBySideValue() && this.isAtBracketOrModulus() && !containsUnknown(argument))) {
      argument = binaryExpr('multiply', argument, this.factor());
    }
    this.noteBracketless(from);
    return argument;
  }

  /** sqrt without a bracket takes only the next value and its power: sqrt 2x is (sqrt 2)x. */
  private rootArgument(): Expr {
    if (this.isAtBracketOrModulus()) return this.primary();
    if (!this.isPlainValue(this.next())) throw this.missingHere();
    const from = this.position;
    const argument = this.factor();
    this.noteBracketless(from);
    return argument;
  }

  private noteBracketless(from: number): void {
    const first = this.segment.tokens[from];
    const last = this.segment.tokens[this.position - 1];
    if (first !== undefined && last !== undefined) this.segment.bracketlessArguments.push({ first, last });
  }
}

const read = (segment: Segment): Expr => new ExpressionReader(segment).readAll();

// ---------- Constant values ----------

const nearZeroAsNaN = (value: number): number => (Math.abs(value) < 1e-12 ? NaN : value);

const FUNCTION_VALUES: Readonly<Record<FunctionName, (input: number) => number>> = {
  sin: Math.sin, cos: Math.cos, tan: (u) => Math.sin(u) / nearZeroAsNaN(Math.cos(u)),
  sec: (u) => 1 / nearZeroAsNaN(Math.cos(u)), cosec: (u) => 1 / nearZeroAsNaN(Math.sin(u)), cot: (u) => Math.cos(u) / nearZeroAsNaN(Math.sin(u)),
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  asec: (u) => Math.acos(1 / u), acosec: (u) => Math.asin(1 / u), acot: (u) => Math.PI / 2 - Math.atan(u),
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sech: (u) => 1 / Math.cosh(u), cosech: (u) => 1 / Math.sinh(u), coth: (u) => 1 / Math.tanh(u),
  asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
  asech: (u) => Math.acosh(1 / u), acosech: (u) => Math.asinh(1 / u), acoth: (u) => Math.atanh(1 / u),
  ln: Math.log, abs: Math.abs,
};

function applyOperator(operator: BinaryOperator, left: number, right: number): number {
  switch (operator) {
    case 'add': return left + right;
    case 'subtract': return left - right;
    case 'multiply': return left * right;
    case 'divide': return left / right;
    case 'power': return left ** right;
    default: {
      const unhandled: never = operator;
      return unhandled;
    }
  }
}

/** log 1000 is exactly 3, which ln 1000 / ln 10 is not. A base of 0 or less, or of 1, gives no finite value. */
function logToBase(base: number, argument: number): number {
  if (base === 10) return Math.log10(argument);
  return base > 0 ? Math.log(argument) / Math.log(base) : NaN;
}

/** NaN for anything with no value, checked at every step, so that 1/(1/0) is not 0. */
function valueOf(expr: Expr): number {
  const value = uncheckedValueOf(expr);
  return Number.isFinite(value) ? value : NaN;
}

function uncheckedValueOf(expr: Expr): number {
  switch (expr.kind) {
    case 'number': return expr.value;
    case 'constant': return expr.name === 'pi' ? Math.PI : Math.E;
    case 'negate': return -valueOf(expr.operand);
    case 'binary': {
      const left = valueOf(expr.left);
      const right = valueOf(expr.right);
      // NaN ** 0 is 1 in JavaScript, but a part with no value leaves the whole with none.
      return Number.isNaN(left) || Number.isNaN(right) ? NaN : applyOperator(expr.operator, left, right);
    }
    case 'call': return FUNCTION_VALUES[expr.name](valueOf(expr.argument));
    case 'log': return logToBase(valueOf(expr.base), valueOf(expr.argument));
    case 'root': {
      const argument = valueOf(expr.argument);
      if (expr.degree === 2) return Math.sqrt(argument);
      return expr.degree === 3 ? Math.cbrt(argument) : NaN;
    }
    case 'variable':
    case 'parameter':
    case 'restrict':
    case 'reference': return NaN;
    default: {
      const unhandled: never = expr;
      return unhandled;
    }
  }
}

/** The value of these tokens, or null when they are not a constant with a finite value. */
function constantOfTokens(tokens: readonly Token[]): number | null {
  try {
    const expr = read({ tokens, endPosition: tokens.at(-1)?.end ?? 0, bracketlessArguments: [] });
    const value = containsUnknown(expr) ? NaN : valueOf(expr);
    return Number.isNaN(value) ? null : value;
  } catch (error) {
    if (error instanceof ParseFailure) return null;
    throw error;
  }
}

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

// ---------- Kinds of line ----------

/** Refuses the first variable that does not belong in this kind of line. */
function allowOnly(tokens: readonly Token[], allowed: readonly VariableName[], partner: VariableName | 'numbers'): void {
  for (const token of tokens) {
    if (token.kind === 'variable' && !allowed.some((name) => name === token.name)) throw mixedVariables(token, partner);
  }
}

const usesVariable = (tokens: readonly Token[], name: VariableName): boolean => tokens.some((token) => isVariable(token, name));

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

/** What the line says, before its domain: the statement, and the variable a domain would be about (null: it takes none). */
interface Reading {
  readonly statement: Statement;
  readonly domainVariable: VariableName | null;
}

function readPair([first, second]: readonly [Segment, Segment]): Reading {
  const both = [...first.tokens, ...second.tokens];
  const isParametric = usesVariable(both, 't');
  if (isParametric) allowOnly(both, ['t'], 't');
  else allowOnly(both, [], 'numbers');
  const x = read(first);
  const y = read(second);
  return isParametric
    ? { statement: { kind: 'parametric', x, y, domain: null }, domainVariable: 't' }
    : { statement: { kind: 'point', x, y }, domainVariable: null };
}

function readEquation(left: Segment, right: Segment): Reading {
  const [first, second, third, fourth] = left.tokens;
  const isDefinition = left.tokens.length === 4 && first?.kind === 'reference' && isSymbol(second, '(') && isVariable(third, 'x') && isSymbol(fourth, ')');
  if (isDefinition) {
    allowOnly(right.tokens, ['x'], 'x');
    return { statement: { kind: 'cartesian', name: first.name, body: read(right), domain: null }, domainVariable: 'x' };
  }
  const subject = left.tokens.length === 1 && first?.kind === 'variable' ? first.name : null;
  if (subject === 'y' && !usesVariable(right.tokens, 'y') && !usesVariable(right.tokens, 't') && !usesVariable(right.tokens, 'theta')) {
    allowOnly(right.tokens, ['x'], 'x');
    return { statement: { kind: 'cartesian', name: null, body: read(right), domain: null }, domainVariable: 'x' };
  }
  if (subject === 'x' && right.tokens.every((token) => token.kind !== 'variable' || token.name === 'y')) {
    return { statement: { kind: 'sideways', body: read(right), domain: null }, domainVariable: 'y' };
  }
  if (subject === 'r') {
    allowOnly(right.tokens, ['theta'], 'theta');
    return { statement: { kind: 'polar', body: read(right), domain: null }, domainVariable: 'theta' };
  }
  if (subject === 'theta') {
    allowOnly(right.tokens, [], 'theta');
    return { statement: { kind: 'polar-line', angle: read(right) }, domainVariable: null };
  }
  allowOnly([...left.tokens, ...right.tokens], ['x', 'y'], 'x');
  return { statement: { kind: 'implicit', left: read(left), right: read(right) }, domainVariable: null };
}

/** A line with no equals or inequality sign. */
function readBare(body: Segment): Reading {
  if (usesVariable(body.tokens, 'theta')) {
    allowOnly(body.tokens, ['theta'], 'theta');
    return { statement: { kind: 'polar', body: read(body), domain: null }, domainVariable: 'theta' };
  }
  const hasY = usesVariable(body.tokens, 'y');
  allowOnly(body.tokens, hasY ? ['x', 'y'] : ['x'], 'x');
  const expr = read(body);
  if (hasY) throw missingEquals({ start: body.endPosition, end: body.endPosition });
  return { statement: { kind: 'cartesian', name: null, body: expr, domain: null }, domainVariable: 'x' };
}

/** Decides the kind of line, in the order of spec 1.1. */
function readBody(body: Segment): Reading {
  const pair = splitPair(body);
  if (pair !== null) return readPair(pair);

  const signs = body.tokens.flatMap((token, index) => (token.kind === 'relation' ? [{ token, index }] : []));
  const [sign, secondSign] = signs;
  if (secondSign !== undefined) throw twoEquals({ start: secondSign.token.start, end: secondSign.token.end });
  if (sign === undefined) return readBare(body);

  const left: Segment = { ...body, tokens: body.tokens.slice(0, sign.index), endPosition: sign.token.start };
  const right: Segment = { ...body, tokens: body.tokens.slice(sign.index + 1) };
  const { relation } = sign.token;
  if (relation === 'equals') return readEquation(left, right);
  allowOnly(body.tokens, ['x', 'y'], 'x');
  return { statement: { kind: 'region', left: read(left), relation, right: read(right) }, domainVariable: null };
}

// ---------- Domains ----------

/** The range typed after "for", about the curve's own variable. null when there is no "for". */
function readDomain(domainTokens: readonly Token[], forToken: Token | undefined, variable: VariableName | null): Interval | null {
  if (forToken === undefined) return null;
  const range: TextRange = { start: domainTokens[0]?.start ?? forToken.start, end: domainTokens.at(-1)?.end ?? forToken.end };
  if (variable === null) throw badDomain({ start: forToken.start, end: range.end });

  const sides: Token[][] = [[]];
  const relations: Relation[] = [];
  for (const token of domainTokens) {
    if (token.kind !== 'relation') sides.at(-1)?.push(token);
    else {
      if (token.relation === 'equals') throw badDomain(range);
      relations.push(token.relation);
      sides.push([]);
    }
  }
  const variableSide = sides.findIndex((side) => side.length === 1 && isVariable(side[0], variable));
  const isLessThan = relations.map((relation) => relation === 'less' || relation === 'lessOrEqual');
  const isOneWay = isLessThan.every((isLess) => isLess === isLessThan[0]);
  const isWellFormed = (sides.length === 2 && variableSide >= 0) || (sides.length === 3 && variableSide === 1 && isOneWay);
  if (!isWellFormed) throw badDomain(range);

  let interval: Interval = { from: -Infinity, to: Infinity, includesFrom: false, includesTo: false };
  for (const [index, relation] of relations.entries()) {
    const isVariableOnLeft = index === variableSide;
    const end = constantOfTokens(sides[isVariableOnLeft ? index + 1 : index] ?? []);
    if (end === null) throw badDomain(range);
    const isIncluded = relation === 'lessOrEqual' || relation === 'greaterOrEqual';
    const isUpperEnd = isLessThan[index] === isVariableOnLeft;
    interval = isUpperEnd ? { ...interval, to: end, includesTo: isIncluded } : { ...interval, from: end, includesFrom: isIncluded };
  }
  if (interval.from >= interval.to) throw badDomain(range);
  return interval;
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

// ---------- Did you mean ----------

/** A part of the typed line that was probably meant to be in a bracket. */
interface Bracketing {
  /** The bracket opens straight after this position, dropping any space before "from"... */
  readonly openAfter: number;
  /** ...and encloses the text from here to "to". */
  readonly from: number;
  readonly to: number;
  readonly reads: string;
}

const isLetter = (token: Token | undefined): boolean => token?.kind === 'variable' || token?.kind === 'parameter' || token?.kind === 'constant';

/** The index of the bracket that pairs with the one at "index", looking the way "step" points. */
function partnerIndex(tokens: readonly Token[], index: number, step: 1 | -1): number {
  let depth = 0;
  for (let at = index; at >= 0 && at < tokens.length; at += step) {
    if (isSymbol(tokens[at], '(')) depth += step;
    if (isSymbol(tokens[at], ')')) depth -= step;
    if (depth === 0) return at;
  }
  return step === 1 ? tokens.length - 1 : 0;
}

/** The index of the last token of the value at "index" once its powers are counted: the 2 of x^2. */
function lastIndexWithPowers(tokens: readonly Token[], index: number): number {
  let last = index;
  while (isSymbol(tokens[last + 1], '^')) {
    const exponent = isSymbol(tokens[last + 2], '-') ? last + 3 : last + 2;
    if (tokens[exponent] === undefined) break;
    last = isSymbol(tokens[exponent], '(') ? partnerIndex(tokens, exponent, 1) : exponent;
  }
  return last;
}

/** At most one offer for each pattern of spec 1.5, left to right. The line is already known to be readable. */
function findSuggestions(text: string, tokens: readonly Token[], bracketlessArguments: readonly BracketlessArgument[]): Suggestion[] {
  const source = (from: number, to: number): string => text.slice(tokens[from]?.start, tokens[to]?.end);
  const bracketing = (fromIndex: number, toIndex: number, reads: string): Bracketing => ({
    openAfter: tokens[fromIndex - 1]?.end ?? 0,
    from: tokens[fromIndex]?.start ?? 0,
    to: tokens[toIndex]?.end ?? text.length,
    reads,
  });

  // 1/2x
  const numberOverNumberThenLetter = (index: number): Bracketing | null => {
    const [top, slash, bottom, letter] = tokens.slice(index, index + 4);
    if (top?.kind !== 'number' || !isSymbol(slash, '/') || bottom?.kind !== 'number' || !isLetter(letter)) return null;
    if (isSymbol(tokens[index - 1], '^')) return null;
    const last = lastIndexWithPowers(tokens, index + 3);
    return bracketing(index + 2, last, `(${source(index, index + 2)})${source(index + 3, last)}`);
  };
  // e^2x
  const numberPowerThenLetter = (index: number): Bracketing | null => {
    const base = tokens[index];
    const caret = tokens[index + 1];
    const exponentAt = isSymbol(tokens[index + 2], '-') ? index + 3 : index + 2;
    const exponent = tokens[exponentAt];
    if ((base?.kind !== 'number' && base?.kind !== 'constant') || !isSymbol(caret, '^')) return null;
    // A superscript (e\u00b2x) is already clearly the whole power.
    if (exponent?.kind !== 'number' || caret?.start === exponent.start || !isLetter(tokens[exponentAt + 1])) return null;
    const last = lastIndexWithPowers(tokens, exponentAt + 1);
    return bracketing(index + 2, last, `(${source(index, exponentAt)})${source(exponentAt + 1, last)}`);
  };
  // x^1/2
  const powerOfOneThenDivide = (index: number): Bracketing | null => {
    const [caret, one, slash, bottom] = tokens.slice(index, index + 4);
    if (index === 0 || !isSymbol(caret, '^') || one?.kind !== 'number' || one.value !== 1) return null;
    if (!isSymbol(slash, '/') || bottom?.kind !== 'number') return null;
    const baseStart = isSymbol(tokens[index - 1], ')') ? partnerIndex(tokens, index - 1, -1) : index - 1;
    return bracketing(index + 1, index + 3, `(${source(baseStart, index + 1)})/${source(index + 3, index + 3)}`);
  };
  // sin x/2
  const functionThenDivide = ({ first, last }: BracketlessArgument): Bracketing | null => {
    const from = tokens.indexOf(first);
    const slashAt = tokens.indexOf(last) + 1;
    if (!isSymbol(tokens[slashAt], '/') || tokens[slashAt + 1]?.kind !== 'number') return null;
    const nameAt = tokens.slice(0, from).findLastIndex((token) => token.kind === 'function');
    const reads = `${source(nameAt, from - 1)}(${source(from, slashAt - 1)})/${source(slashAt + 1, slashAt + 1)}`;
    return bracketing(from, lastIndexWithPowers(tokens, slashAt + 1), reads);
  };
  // sqrt 2x
  const rootOfNumberThenLetter = (index: number): Bracketing | null => {
    const [root, radicand, letter] = tokens.slice(index, index + 3);
    const isSquareRoot = root?.kind === 'function' && root.word.type === 'root' && root.word.degree === 2;
    if (!isSquareRoot || radicand?.kind !== 'number' || !isLetter(letter)) return null;
    const last = lastIndexWithPowers(tokens, index + 2);
    return bracketing(index + 1, last, `(\u221a${source(index + 1, index + 1)})${source(index + 2, last)}`);
  };

  const firstOf = <Place>(places: readonly Place[], match: (place: Place) => Bracketing | null): Bracketing | null => {
    for (const place of places) {
      const offer = match(place);
      if (offer !== null) return offer;
    }
    return null;
  };
  const indexes = [...tokens.keys()];
  const leftToRight = [...bracketlessArguments].sort((earlier, later) => earlier.first.start - later.first.start);

  return [
    firstOf(indexes, numberOverNumberThenLetter),
    firstOf(indexes, numberPowerThenLetter),
    firstOf(indexes, powerOfOneThenDivide),
    firstOf(leftToRight, functionThenDivide),
    firstOf(indexes, rootOfNumberThenLetter),
  ]
    .filter((offer) => offer !== null)
    .sort((earlier, later) => earlier.from - later.from)
    .map(({ openAfter, from, to, reads }) => ({
      reads,
      replacement: `${text.slice(0, openAfter)}(${text.slice(from, to)})${text.slice(to)}`,
    }));
}

// ---------- One line ----------

/** Turns one typed line into a statement. Never throws. Rules: docs/spec/1-input-language.md. */
export function parseStatement(text: string): ParseResult {
  try {
    if (text.length > MAX_TEXT_LENGTH) throw tooLong({ start: MAX_TEXT_LENGTH, end: text.length });
    const tokens = tokenise(text);
    if (tokens.length === 0) throw emptyLine();

    const forIndex = tokens.findIndex((token) => token.kind === 'for');
    const forToken = tokens[forIndex];
    const body: Segment = {
      tokens: forToken === undefined ? tokens : tokens.slice(0, forIndex),
      endPosition: forToken?.start ?? tokens.at(-1)?.end ?? 0,
      bracketlessArguments: [],
    };
    const { statement, domainVariable } = readBody(body);
    const domain = readDomain(forToken === undefined ? [] : tokens.slice(forIndex + 1), forToken, domainVariable);
    return {
      ok: true,
      statement: withDomain(statement, domain),
      suggestions: findSuggestions(text, body.tokens, body.bracketlessArguments),
    };
  } catch (error) {
    if (error instanceof ParseFailure) return { ok: false, code: error.code, range: error.range, message: error.message };
    throw error;
  }
}
