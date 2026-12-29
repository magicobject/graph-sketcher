import assert from 'node:assert/strict';
import { compile, normaliseAngles } from '../../src/core/evaluate.ts';
import { parseStatement } from '../../src/core/parse.ts';
import type { AngleUnit, Expr, Interval, RealFunction, Statement } from '../../src/core/types.ts';

export function statementOf(text: string): Statement {
  const result = parseStatement(text);
  assert.ok(result.ok, `"${text}" should be understood`);
  return result.statement;
}

/** The right-hand side of y = ..., with angles already in radians. */
export function bodyOf(text: string, unit: AngleUnit = 'radians'): Expr {
  const statement = statementOf(text);
  assert.ok(statement.kind === 'cartesian' || statement.kind === 'polar', `"${text}" should be y = ... or r = ...`);
  return normaliseAngles(statement.body, unit);
}

export const functionOf = (text: string, unit: AngleUnit = 'radians'): RealFunction => compile(bodyOf(text, unit), 'x', {});

/** Both numbers NaN, or equal to within a relative (or, near 0, absolute) tolerance. */
export function assertClose(actual: number, expected: number, tolerance: number, message: string): void {
  if (Number.isNaN(expected)) return assert.ok(Number.isNaN(actual), `${message}: expected no value, got ${actual}`);
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${message}: expected ${expected}, got ${actual}`);
}

export const between = (from: number, to: number): Interval => ({ from, to, includesFrom: true, includesTo: true });

export function assertSameFunction(actual: Expr, expected: string, inputs: readonly number[]): void {
  const actualFunction = compile(actual, 'x', {});
  const expectedFunction = functionOf(expected);
  for (const input of inputs) assertClose(actualFunction(input), expectedFunction(input), 1e-9, `${expected} at x = ${input}`);
}
