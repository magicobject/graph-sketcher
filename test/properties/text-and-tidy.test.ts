// Test plan section 3, properties 1 and 2: writing an expression out and typing it back, and tidying it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simplify } from '../../src/core/differentiate.ts';
import { compile } from '../../src/core/evaluate.ts';
import { toPlainText } from '../../src/core/format.ts';
import { parseStatement } from '../../src/core/parse.ts';
import { withParts } from '../../src/core/references.ts';
import type { Expr, VariableName } from '../../src/core/types.ts';
import { CASE_COUNT, corpus, type Case } from './generator.ts';
import { KNOWN_FAULTS } from './known-faults.ts';
import { assertOnlyKnownFaults, couldBe, describeFailure, expanded, isSameValue, show, spreadAt, type Failure } from './support.ts';

/** More points than this excused as a number too large to hold would hide a fault. */
const MOST_OVERFLOWED = 40;
const HUGE = 1e6;
/** Regrouping and tidying move a value by rounding only, which is far inside this. */
const TOLERANCE = 1e-9;

/** A domain is not written (spec 2.1). */
const withoutDomains = (expr: Expr): Expr => (expr.kind === 'restrict' ? withoutDomains(expr.operand) : withParts(expr, withoutDomains));

/** The typed line that holds this text, by the letter it is written in (spec 1.1). */
function lineFor(text: string, variable: VariableName): string {
  switch (variable) {
    case 'x':
    case 'theta': return text;
    case 'y': return `x = ${text}`;
    case 't': return `(${text}, t)`;
    default: {
      const unreachable: never = variable;
      return unreachable;
    }
  }
}

function typedBack(text: string, variable: VariableName): Expr | string {
  const result = parseStatement(lineFor(text, variable));
  if (!result.ok) return `not understood: ${result.code}, ${result.message}`;
  const { statement } = result;
  if (statement.kind === 'cartesian' || statement.kind === 'polar' || statement.kind === 'sideways') return statement.body;
  return statement.kind === 'parametric' ? statement.x : `understood as ${statement.kind}`;
}

interface Comparison { judged: number; excused: number; overflowed: number; problem: { readonly point: number; readonly what: string } | null }

/**
 * Both curves at the case's points. A difference that rounding could make is counted, not failed. With mustKeepGaps, a
 * value where there was none is rounding only if the original has a value there when nothing at all is nudged: otherwise
 * (2x - 4)/(2x - 4) becoming 1 would pass, since nudging 2x - 4 away from 0 gives it a value.
 */
function compare(one: Case, original: Expr, changed: Expr, mustKeepGaps = false): Comparison {
  const originalAt = compile(original, one.variable, one.parameters);
  const changedAt = compile(changed, one.variable, one.parameters);
  const comparison: Comparison = { judged: 0, excused: 0, overflowed: 0, problem: null };
  for (const point of one.points) {
    const before = originalAt(point);
    const after = changedAt(point);
    if (isSameValue(before, after, TOLERANCE)) {
      comparison.judged += 1;
      continue;
    }
    const spreadBefore = spreadAt(original, one.variable, point, one.parameters);
    const spreadAfter = spreadAt(changed, one.variable, point, one.parameters);
    // A number too large to hold on the way (e^(e^x)) is the computer running out, not a gap in the curve.
    const isOverflow = (Number.isNaN(before) || Number.isNaN(after)) && (spreadBefore.overflows || spreadAfter.overflows);
    const isFilledGap = mustKeepGaps && Number.isNaN(before) && !Number.isNaN(after) && !spreadBefore.hasExactValue;
    const isRounding = (!isFilledGap && couldBe(after, spreadBefore, TOLERANCE)) || couldBe(before, spreadAfter, TOLERANCE);
    // Typed back, brackets that add in another order can move a point off a pole: cosec(pi + u - u) at 100, where u is x^3,
    // has no value one way and 2e11 the other. Only where the nudged values run huge both ways, and never for tidying.
    const isBesidePole = !mustKeepGaps && Number.isNaN(before) && !spreadBefore.hasExactValue
      && spreadBefore.lowest < -HUGE && spreadBefore.highest > HUGE && Math.abs(after) > HUGE;
    if (isRounding || isBesidePole) comparison.excused += 1;
    else if (isOverflow) comparison.overflowed += 1;
    else comparison.problem ??= { point, what: `was ${before}, became ${after}` };
  }
  return comparison;
}

test('property 1: writing it out and typing it back gives the same function', (context) => {
  const failures: Failure[] = [];
  let checkedCount = 0;
  let tooLongCount = 0;
  let excusedPoints = 0;
  let overflowedPoints = 0;
  let pointsWithValues = 0;
  for (const one of corpus()) {
    const stripped = withoutDomains(one.expr);
    const text = toPlainText(stripped);
    // The text can be longer than a line may be (delivered/WP4.md), which typing back cannot test.
    if (text.length > 190) {
      tooLongCount += 1;
      continue;
    }
    const back = typedBack(text, one.variable);
    if (typeof back === 'string') {
      failures.push({ input: show(one.expr), message: describeFailure(one, `"${text}" ${back}`) });
      continue;
    }
    const original = expanded(one, stripped);
    const reread = expanded(one, back);
    if (original === null || reread === null) continue;
    const { judged, excused, overflowed, problem } = compare(one, original, reread);
    overflowedPoints += overflowed;
    excusedPoints += excused;
    checkedCount += 1;
    const originalAt = compile(original, one.variable, one.parameters);
    pointsWithValues += one.points.filter((point) => judged > 0 && !Number.isNaN(originalAt(point))).length;
    if (problem !== null) failures.push({ input: show(one.expr), message: describeFailure(one, `typed back as "${text}" it ${problem.what}`, problem.point) });
  }
  context.diagnostic(`checked ${checkedCount}, too long to type ${tooLongCount}, points with a value ${pointsWithValues}, points excused as rounding ${excusedPoints}, as too large to hold ${overflowedPoints}`);
  assert.ok(overflowedPoints <= MOST_OVERFLOWED, `${overflowedPoints} points put down to numbers too large to hold`);
  assertOnlyKnownFaults(failures);
  assert.ok(checkedCount >= 0.95 * CASE_COUNT, `only ${checkedCount} checked`);
  assert.ok(pointsWithValues >= 10 * CASE_COUNT, `only ${pointsWithValues} points had a value`);
  assert.ok(excusedPoints <= 0.01 * pointsWithValues, `${excusedPoints} points put down to rounding`);
});

test('property 2: simplify changes no value and fills no gap', (context) => {
  const failures: Failure[] = [];
  let checkedCount = 0;
  let changedCount = 0;
  let excusedPoints = 0;
  let overflowedPoints = 0;
  let gapPoints = 0;
  for (const one of corpus()) {
    const original = expanded(one);
    if (original === null) continue;
    // Both ways the app does it: tidying what was typed (transforms), and tidying once f and g are in.
    const tidiedFirst = expanded(one, simplify(one.expr));
    const tidiedAfter = simplify(original);
    checkedCount += 1;
    if (show(tidiedAfter) !== show(original)) changedCount += 1;
    const originalAt = compile(original, one.variable, one.parameters);
    gapPoints += one.points.filter((point) => Number.isNaN(originalAt(point))).length;
    for (const tidied of [tidiedFirst, tidiedAfter]) {
      if (tidied === null) continue;
      const { excused, overflowed, problem } = compare(one, original, tidied, true);
      overflowedPoints += overflowed;
      excusedPoints += excused;
      if (problem !== null) {
        failures.push({ input: show(one.expr), message: describeFailure(one, `tidied to ${show(tidied)} it ${problem.what}`, problem.point) });
        break;
      }
    }
  }
  context.diagnostic(`checked ${checkedCount}, changed by tidying ${changedCount}, points with no value ${gapPoints}, points excused as rounding ${excusedPoints}, as too large to hold ${overflowedPoints}`);
  assert.ok(overflowedPoints <= MOST_OVERFLOWED, `${overflowedPoints} points put down to numbers too large to hold`);
  assertOnlyKnownFaults(failures, KNOWN_FAULTS);
  assert.ok(checkedCount >= 0.99 * CASE_COUNT, `only ${checkedCount} checked`);
  assert.ok(changedCount >= 0.15 * CASE_COUNT, `tidying changed only ${changedCount}`);
  assert.ok(gapPoints >= 2 * CASE_COUNT, `only ${gapPoints} points had no value`);
  assert.ok(excusedPoints <= 0.01 * 20 * CASE_COUNT, `${excusedPoints} points put down to rounding`);
});
