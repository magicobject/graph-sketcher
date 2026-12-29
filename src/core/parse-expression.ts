// Reads one expression from a run of tokens, in the order of working of spec 1.4.
import {
  extraBracket, functionPower, functionSquared, functionsSideBySide, inverseOfFunction, missingValue, ParseFailure, polarForm, spacedNumbers, tooLong, unknownSymbol,
} from './parse-failure.ts';
import { INVERSE_OF, isSymbol, partnerIndex, type FunctionWord, type PunctuationSymbol, type Token } from './parse-tokens.ts';
import type { BinaryOperator, CurveName, Expr } from './types.ts';

const MAX_NESTING_DEPTH = 60;
/** A reading that meets all three of the rules for bars. */
const BEST_SCORE = 7;
/** With more bars than this in a line, a bar straight after a value always closes. */
export const MOST_BARS_TO_CHOOSE_BETWEEN = 8;

/** A run of tokens, from the first to the last inclusive. */
export interface Span { readonly first: Token; readonly last: Token }

/** What "Did you mean" needs to know about how a line was read. */
export interface ReadingNotes {
  /** Every run of values multiplied and divided, with what it means. */
  readonly products: (Span & { readonly expr: Expr })[];
  readonly functionArguments: (Span & { readonly isBracketless: boolean; readonly hasLetter: boolean })[];
  /** Each function or reference together with its argument. */
  readonly applications: Span[];
  /** Each modulus, from its first bar to its last token. */
  readonly moduli: Span[];
  /** From each "^" to the last token of its exponent. */
  readonly powerEnds: Map<Token, Token>;
}

export const emptyNotes = (): ReadingNotes => ({ products: [], functionArguments: [], applications: [], moduli: [], powerEnds: new Map() });

function addNotes(all: ReadingNotes, more: ReadingNotes): void {
  all.products.push(...more.products);
  all.functionArguments.push(...more.functionArguments);
  all.applications.push(...more.applications);
  all.moduli.push(...more.moduli);
  for (const [power, last] of more.powerEnds) all.powerEnds.set(power, last);
}

/** A run of tokens to be read as one expression: one side of a sign, or one part of a pair. */
export interface Segment {
  readonly tokens: readonly Token[];
  /** Where "something is missing" points when the tokens run out. */
  readonly endPosition: number;
  /** False when the line has too many bars to try each way of reading them. */
  readonly mayBarsOpenAfterValue: boolean;
  /** Filled in while reading. All the segments of a line share one. */
  readonly notes: ReadingNotes;
}

export function containsUnknown(expr: Expr): boolean {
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

const numberExpr = (value: number): Expr => ({ kind: 'number', value });
const binaryExpr = (operator: BinaryOperator, left: Expr, right: Expr): Expr => ({ kind: 'binary', operator, left, right });
const raised = (base: Expr, exponent: Expr | null): Expr => (exponent === null ? base : binaryExpr('power', base, exponent));
const isMinusOne = (expr: Expr): boolean => expr.kind === 'negate' && expr.operand.kind === 'number' && expr.operand.value === 1;

/** One way of reading a segment: recursive descent, with each doubtful bar decided by "barChoices". */
class ExpressionReader {
  readonly notes = emptyNotes();
  unclosedModuli = 0;
  /** Moduli that come straight after a value and start with a sign, as the middle of |a|x| - b| would. */
  signedModuliAfterValue = 0;
  moduliWithoutLetters = 0;
  private readonly segment: Segment;
  /** For each doubtful bar, in the order met: true to open a new modulus, false to close. Grows as bars are met. */
  private readonly barChoices: boolean[];
  private readonly doubtfulBars = new Map<number, number>();
  private position = 0;
  private depth = 0;
  /** True while the innermost open group is a modulus: a "|" after a value may then close it. */
  private isInsideModulus = false;

  constructor(segment: Segment, barChoices: boolean[]) {
    this.segment = segment;
    this.barChoices = barChoices;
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

  /** The tokens from "from" up to the one just read. */
  private spanFrom(from: number): Span | null {
    const first = this.segment.tokens[from];
    const last = this.segment.tokens[this.position - 1];
    return first === undefined || last === undefined ? null : { first, last };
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
    const from = this.position;
    let total = this.factor();
    for (;;) {
      if (this.takeSymbol('*')) total = binaryExpr('multiply', total, this.factor());
      else if (this.takeSymbol('/')) total = binaryExpr('divide', total, this.factor());
      else if (this.isAtSideBySideValue()) total = this.timesNext(total);
      else break;
    }
    const span = this.spanFrom(from);
    if (span !== null) this.notes.products.push({ ...span, expr: total });
    return total;
  }

  /** Side by side is multiplying, but not for two numbers with a space between them: 1 000 is not 0. */
  private timesNext(total: Expr): Expr {
    const previous = this.segment.tokens[this.position - 1];
    const next = this.next();
    if (previous?.kind === 'number' && next?.kind === 'number' && next.start > previous.end) {
      throw spacedNumbers({ start: previous.start, end: next.end });
    }
    const inside = this.segment.tokens[this.position + 1];
    if (isSymbol(next, '|') && (isSymbol(inside, '+') || isSymbol(inside, '-'))) this.signedModuliAfterValue += 1;
    return binaryExpr('multiply', total, this.factor());
  }

  /** Asked only straight after a value. */
  private isAtSideBySideValue(): boolean {
    const token = this.next();
    switch (token?.kind) {
      case 'number':
      case 'constant':
      case 'variable':
      case 'parameter':
      case 'function':
      case 'reference': return true;
      case 'symbol': return token.symbol === '(' || (token.symbol === '|' && (!this.isInsideModulus || this.doesBarOpenHere()));
      default: return false;
    }
  }

  private doesBarOpenHere(): boolean {
    if (!this.segment.mayBarsOpenAfterValue) return false;
    const choiceIndex = this.doubtfulBars.get(this.position) ?? this.doubtfulBars.size;
    this.doubtfulBars.set(this.position, choiceIndex);
    if (choiceIndex === this.barChoices.length) this.barChoices.push(false);
    return this.barChoices[choiceIndex] === true;
  }

  /** A value with its powers and any sign in front. Every level of nesting passes through here. */
  private factor(): Expr {
    this.depth += 1;
    // The innermost value is not a level of nesting, so 60 brackets round an x are allowed.
    if (this.depth > MAX_NESTING_DEPTH + 1) throw tooLong({ start: 0, end: this.segment.tokens.at(-1)?.end ?? 0 });
    let expr: Expr;
    if (this.takeSymbol('-')) expr = { kind: 'negate', operand: this.factor() };
    else if (this.takeSymbol('+')) expr = this.factor();
    else expr = this.power();
    this.depth -= 1;
    return expr;
  }

  private power(): Expr {
    const base = this.primary();
    const exponent = this.powerIfAny();
    return raised(base, exponent);
  }

  /** The exponent after "^", or null. */
  private powerIfAny(): Expr | null {
    const power = this.next();
    if (power === undefined || !this.takeSymbol('^')) return null;
    const exponent = this.factor();
    const last = this.segment.tokens[this.position - 1];
    if (last !== undefined) this.notes.powerEnds.set(power, last);
    return exponent;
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
        if (token.name === 'r') throw polarForm({ start: token.start, end: token.end });
        this.position += 1;
        return { kind: 'variable', name: token.name };
      case 'parameter':
        this.position += 1;
        return { kind: 'parameter', name: token.name };
      case 'function': {
        const from = this.position;
        this.position += 1;
        const expr = this.functionOf(token.word);
        this.noteApplication(from);
        return expr;
      }
      case 'reference': {
        const from = this.position;
        this.position += 1;
        const expr = this.reference(token.name, token);
        this.noteApplication(from);
        return expr;
      }
      case 'symbol':
        if (this.takeSymbol('(')) return this.bracket();
        if (this.takeSymbol('|')) return this.modulus();
        throw this.missingHere();
      case 'for':
      case 'relation': throw this.missingHere();
      default: {
        const unhandled: never = token;
        return unhandled;
      }
    }
  }

  private noteApplication(from: number): void {
    const span = this.spanFrom(from);
    if (span !== null) this.notes.applications.push(span);
  }

  /** The inside of a bracket or modulus. One left open is closed at the end. */
  private enclosed(isModulus: boolean): Expr {
    const wasInsideModulus = this.isInsideModulus;
    this.isInsideModulus = isModulus;
    const inside = this.sum();
    this.isInsideModulus = wasInsideModulus;
    return inside;
  }

  private bracket(): Expr {
    const inside = this.enclosed(false);
    this.takeSymbol(')');
    return inside;
  }

  private modulus(): Expr {
    const from = this.position - 1;
    const inside = this.enclosed(true);
    if (!this.takeSymbol('|')) this.unclosedModuli += 1;
    const span = this.spanFrom(from);
    if (span !== null) this.notes.moduli.push(span);
    if (!containsUnknown(inside)) this.moduliWithoutLetters += 1;
    return { kind: 'call', name: 'abs', argument: inside };
  }

  private reference(name: CurveName, nameToken: Token): Expr {
    const second = this.next();
    if (second?.kind === 'reference') {
      this.position += 1;
      const end = isSymbol(this.next(), '(') ? this.bracketEnd() : second.end;
      throw functionsSideBySide(name, second.name, { start: nameToken.start, end });
    }
    if (isSymbol(second, '^')) this.refusePowerOfFunction(name, nameToken);
    const derivativeOrder = this.takeSymbol("'") ? (this.takeSymbol("'") ? 2 : 1) : 0;
    if (!isSymbol(this.next(), '(')) throw this.missingHere();
    return { kind: 'reference', name, derivativeOrder, argument: this.argumentInBrackets() };
  }

  /** Where the bracket that starts here ends. */
  private bracketEnd(): number {
    const { tokens } = this.segment;
    return tokens[partnerIndex(tokens, this.position, 1)]?.end ?? this.segment.endPosition;
  }

  /** f^-1(x), f^2(x) and the like are clear, but not something that can be typed. */
  private refusePowerOfFunction(name: CurveName, nameToken: Token): never {
    const caretAt = this.position;
    this.position += 1;
    const exponent = this.factor();
    if (!isSymbol(this.next(), '(')) {
      this.position = caretAt;
      throw this.missingHere();
    }
    const range = { start: nameToken.start, end: this.bracketEnd() };
    if (isMinusOne(exponent)) throw inverseOfFunction(name, range);
    const isSquare = exponent.kind === 'number' && exponent.value === 2;
    throw isSquare ? functionSquared(name, range) : functionPower(name, range);
  }

  private functionOf(word: FunctionWord): Expr {
    switch (word.type) {
      case 'call': {
        const exponent = this.powerIfAny();
        const inverse = INVERSE_OF[word.name];
        if (exponent !== null && isMinusOne(exponent) && inverse !== undefined) return { kind: 'call', name: inverse, argument: this.functionArgument() };
        return raised({ kind: 'call', name: word.name, argument: this.functionArgument() }, exponent);
      }
      case 'log': {
        const base = this.takeSymbol('_') ? this.logBase() : numberExpr(10);
        const exponent = this.powerIfAny();
        return raised({ kind: 'log', base, argument: this.functionArgument() }, exponent);
      }
      case 'exp': {
        const exponent = this.powerIfAny();
        return raised(binaryExpr('power', { kind: 'constant', name: 'e' }, this.functionArgument()), exponent);
      }
      case 'root': {
        const exponent = this.powerIfAny();
        return raised({ kind: 'root', degree: word.degree, argument: this.rootArgument() }, exponent);
      }
      default: {
        const unhandled: never = word;
        return unhandled;
      }
    }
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

  /** A number, letter or root: what a function without a bracket may multiply side by side. */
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

  /** A function or reference that is not a root. */
  private isOtherFunction(token: Token | undefined): boolean {
    return token?.kind === 'reference' || (token?.kind === 'function' && token.word.type !== 'root');
  }

  private noteArgument(from: number, argument: Expr, isBracketless: boolean): Expr {
    const span = this.spanFrom(from);
    if (span !== null) this.notes.functionArguments.push({ ...span, isBracketless, hasLetter: containsUnknown(argument) });
    return argument;
  }

  private argumentInBrackets(): Expr {
    const from = this.position;
    return this.noteArgument(from, this.primary(), false);
  }

  private functionArgument(): Expr {
    if (this.isAtBracketOrModulus()) return this.argumentInBrackets();
    const from = this.position;
    const lead = this.leadToken();
    // ln sin x: the other function, with what it takes, is the whole argument.
    if (this.isOtherFunction(lead)) return this.noteArgument(from, this.factor(), false);
    if (!this.canStartArgument(lead)) throw this.missingHere();
    let argument = this.factor();
    // A bracket or modulus joins the argument only while it has no variable or slider yet.
    while (this.isPlainValue(this.next()) || (this.isAtSideBySideValue() && this.isAtBracketOrModulus() && !containsUnknown(argument))) {
      argument = this.timesNext(argument);
    }
    return this.noteArgument(from, argument, true);
  }

  /** The token a function without a bracket starts on, past one sign. */
  private leadToken(): Token | undefined {
    const hasSign = isSymbol(this.next(), '-') || isSymbol(this.next(), '+');
    return this.segment.tokens[hasSign ? this.position + 1 : this.position];
  }

  /** Whether a function without a bracket may start on this token, other than with another function. */
  private canStartArgument(lead: Token | undefined): boolean {
    return this.isPlainValue(lead) || isSymbol(lead, '(') || isSymbol(lead, '|');
  }

  /** sqrt without a bracket takes only the next value and its power: sqrt 2x is (sqrt 2)x. */
  private rootArgument(): Expr {
    if (this.isAtBracketOrModulus()) return this.argumentInBrackets();
    const lead = this.leadToken();
    const isFunction = this.isOtherFunction(lead);
    if (!isFunction && !this.canStartArgument(lead)) throw this.missingHere();
    const from = this.position;
    return this.noteArgument(from, this.factor(), !isFunction);
  }
}

/**
 * The segment as one expression. Where bars can be read more than one way, the best reading is the one with every modulus closed
 * by a typed bar, then with no modulus after a value starting with a sign, then with a letter in every modulus, then with the
 * earliest doubtful bar closing (which is the order tried).
 */
export function readExpression(segment: Segment): Expr {
  const barChoices: boolean[] = [];
  let best: { readonly expr: Expr; readonly score: number; readonly notes: ReadingNotes } | null = null;
  let closingFailure: ParseFailure | null = null;
  for (;;) {
    const reader = new ExpressionReader(segment, barChoices);
    try {
      const expr = reader.readAll();
      const score = (reader.unclosedModuli === 0 ? 4 : 0) + (reader.signedModuliAfterValue === 0 ? 2 : 0) + (reader.moduliWithoutLetters === 0 ? 1 : 0);
      if (best === null || score > best.score) best = { expr, score, notes: reader.notes };
    } catch (error) {
      if (!(error instanceof ParseFailure)) throw error;
      closingFailure ??= error;
    }
    if (best?.score === BEST_SCORE) break;
    // The next set of choices: the last bar that closed now opens.
    while (barChoices.at(-1) === true) barChoices.pop();
    if (barChoices.length === 0) break;
    barChoices[barChoices.length - 1] = true;
  }
  if (best !== null) {
    addNotes(segment.notes, best.notes);
    return best.expr;
  }
  if (closingFailure !== null) throw closingFailure;
  throw missingValue({ start: segment.endPosition, end: segment.endPosition });
}
