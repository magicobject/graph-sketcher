// The rules of a slider's ends, step, stops and Play (spec 3, E7a), tested without a page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isAllowedRange, isStop, nearestStop, playEveryMs, playMove, rangeWithEnds, stopBeyond, trackFor, USUAL_RANGE, valueFromTrack, lastStopOf,
} from '../../src/core/slider-range.ts';
import type { SliderRange } from '../../src/core/types.ts';

const range = (from: number, to: number, step: number | null = null): SliderRange => ({ from, to, step });
const stepped = (from: number, to: number, step: number): SliderRange & { readonly step: number } => ({ from, to, step });

test('ends are within a million, in order, and not too close for their size', () => {
  for (const allowed of [range(-1e6, 1e6), range(0, 1e-6), range(1e6 - 2, 1e6)]) assert.ok(isAllowedRange(allowed), JSON.stringify(allowed));
  for (const refused of [range(1, 1), range(2, 1), range(-2e6, 0), range(0, 2e6), range(0, 9e-7), range(1e6 - 0.5, 1e6), range(Number.NaN, 1), range(0, Number.POSITIVE_INFINITY)]) {
    assert.ok(!isAllowedRange(refused), JSON.stringify(refused));
  }
});

test('a step is above 0, no longer than the slider, and gives at most 1000 steps', () => {
  for (const allowed of [range(0, 1, 1), range(0, 1000, 1), range(0, 1000.5, 1), range(0, 0.3, 0.1), range(100000.1, 100000.4, 0.1), range(0.1, 0.4, 0.3), range(0, 100, 0.1)]) {
    assert.ok(isAllowedRange(allowed), JSON.stringify(allowed));
  }
  for (const refused of [range(0, 1, 0), range(0, 1, -0.5), range(0, 1, 1.5), range(0, 1001, 1), range(0, 1, 1e-300), range(0, 1, Number.NaN), range(0, 1, Number.POSITIVE_INFINITY)]) {
    assert.ok(!isAllowedRange(refused), JSON.stringify(refused));
  }
});

test('new ends keep the step if it still fits, and drop it if not', () => {
  assert.deepEqual(rangeWithEnds(range(1, 8, 1), 0, 20), range(0, 20, 1));
  assert.deepEqual(rangeWithEnds(range(1, 8, 1), 0, 0.5), range(0, 0.5), 'longer than the slider');
  assert.deepEqual(rangeWithEnds(range(0, 1, 0.01), 0, 100), range(0, 100), 'too many steps');
  assert.equal(rangeWithEnds(range(1, 8, 1), 8, 1), null);
  assert.deepEqual(rangeWithEnds(USUAL_RANGE, -0, 2), range(0, 2), 'no -0, which a link cannot hold');
});

test('stops are counted from the left end without the noise of binary fractions', () => {
  const tenths = stepped(0, 1, 0.1);
  assert.equal(nearestStop(tenths, 0.3), 0.3);
  assert.equal(stopBeyond(tenths, 0.2, 1), 0.3);
  assert.equal(stopBeyond(tenths, 0.4, -1), 0.3);
  assert.equal(stopBeyond(tenths, 0.7, 1, 3), 1);
  let value = 0;
  for (let count = 1; count <= 10; count += 1) {
    value = stopBeyond(tenths, value, 1);
    assert.equal(value, count / 10);
  }
  assert.equal(nearestStop(stepped(100000.1, 100000.4, 0.1), 100000.31), 100000.3);
  assert.equal(nearestStop(stepped(999999, 1000000, 0.001), 999999.0071), 999999.007);
  assert.equal(nearestStop(stepped(0, 1e-5, 1e-7), 3.1e-7), 3e-7);
  assert.equal(nearestStop(stepped(-1, 1, 0.1), -0.01), 0);
  assert.ok(Object.is(nearestStop(stepped(-1, 1, 0.1), -0.01), 0), 'not -0');
});

test('the right end is a stop only if the steps land on it', () => {
  assert.equal(lastStopOf(stepped(0, 1, 0.3)), 0.9);
  assert.equal(lastStopOf(stepped(0, 1, 0.25)), 1);
  assert.equal(nearestStop(stepped(0, 1, 0.3), 1), 0.9);
  assert.equal(nearestStop(stepped(0, 1, 0.3), 50), 0.9);
  assert.equal(nearestStop(stepped(0, 1, 0.3), -50), 0);
  assert.equal(stopBeyond(stepped(0, 1, 0.3), 0.9, 1), 0.9);
});

test('from between two stops the next one up and down are the neighbours', () => {
  const whole = stepped(1, 8, 1);
  assert.equal(stopBeyond(whole, 2.5, 1), 3);
  assert.equal(stopBeyond(whole, 2.5, -1), 2);
  assert.equal(stopBeyond(whole, 3, 1), 4);
  assert.equal(stopBeyond(whole, 3, -1), 2);
  assert.equal(stopBeyond(whole, 20, -1), 8);
  assert.equal(stopBeyond(whole, -20, 1), 1);
  assert.ok(isStop(whole, 3) && !isStop(whole, 2.5) && !isStop(whole, 9));
});

test('the track: stops are counted from the left end even when a value stretches it', () => {
  assert.deepEqual(trackFor(range(1, 8, 1), 3), { min: 1, max: 8, step: 1 });
  assert.deepEqual(trackFor(range(1, 8, 1), 0.4), { min: 0, max: 8, step: 1 });
  assert.deepEqual(trackFor(range(1, 8, 1), -2.5), { min: -3, max: 8, step: 1 });
  assert.deepEqual(trackFor(range(1, 8, 1), 10.4), { min: 1, max: 11, step: 1 });
  assert.deepEqual(trackFor(range(0, 1, 0.3), 0.95), { min: 0, max: 1, step: 0.3 });
  assert.deepEqual(trackFor(USUAL_RANGE, 1), { min: -5, max: 5, step: 0.1 });
  assert.deepEqual(trackFor(USUAL_RANGE, -7.33), { min: -7.4, max: 5, step: 0.1 });
  assert.deepEqual(trackFor(USUAL_RANGE, 7.33), { min: -5, max: 7.4, step: 0.1 });
});

test('what the track says becomes a stop, or a short number where there is no step', () => {
  assert.equal(valueFromTrack(range(0, 1, 0.1), 0.30000000000000004), 0.3);
  assert.equal(valueFromTrack(range(1, 8, 1), 11), 8);
  assert.equal(valueFromTrack(USUAL_RANGE, 0.30000000000000004), 0.3);
});

/** The values Play shows, from `start`, over this many moves. */
function played(slider: SliderRange, start: number, moves: number, isStill = false): number[] {
  const values: number[] = [];
  let at: { readonly value: number; readonly direction: 1 | -1 } = { value: start, direction: 1 };
  for (let count = 0; count < moves; count += 1) {
    at = playMove(slider, at.value, at.direction, isStill);
    values.push(at.value);
  }
  return values;
}

test('Play takes about 6 seconds from end to end, never faster than 60 ms nor slower than 800 ms', () => {
  assert.equal(playEveryMs(range(1, 8, 1), false), 800);
  assert.equal(playEveryMs(USUAL_RANGE, false), 60);
  assert.equal(playEveryMs(range(0, 1.5), false), 80);
  assert.equal(playEveryMs(range(0, 20, 1), false), 300);
  assert.equal(playEveryMs(range(0, 1000, 1), false), 60);
  assert.equal(playEveryMs(range(0, 150, 1), false), 80);
  for (const slider of [range(1, 8, 1), USUAL_RANGE, range(0, 1000, 1)]) assert.equal(playEveryMs(slider, true), 800);
});

test('Play goes from stop to stop, turning at the last one', () => {
  assert.deepEqual(played(range(1, 4, 1), 2, 5), [3, 4, 3, 2, 1]);
  assert.deepEqual(played(range(0, 1, 0.3), 0.6, 3), [0.9, 0.6, 0.3]);
  assert.deepEqual(played(range(1, 4, 1), 4, 2), [3, 2], 'no move is wasted at the end');
  assert.deepEqual(played(range(1, 4, 1), 2.5, 2), [3, 4]);
  assert.deepEqual(played(range(1, 4, 1), 9, 2), [4, 3]);
  assert.deepEqual(played(range(1, 4, 1), -9, 2), [1, 2]);
});

test('with many steps Play passes over some but rests only on stops', () => {
  const slider = stepped(0, 1000, 1);
  const values = played(slider, 0, 200);
  assert.equal(values[0], 10);
  assert.equal(values[99], 1000);
  assert.equal(values[199], 0);
  const uneven = stepped(0, 10.1, 0.1);
  const some = played(uneven, 0, 102);
  assert.equal(some[50], 10.1);
  assert.equal(some[51], 9.9);
  for (const value of some) assert.ok(isStop(uneven, value), String(value));
});

test('with no step Play moves by a short number between the ends, as it always has', () => {
  assert.deepEqual(played(USUAL_RANGE, 4.8, 4), [4.9, 5, 4.9, 4.8]);
  assert.deepEqual(played(USUAL_RANGE, 8, 2), [5, 4.9]);
  assert.deepEqual(played(USUAL_RANGE, -8, 2), [-5, -4.9]);
});

test('with reduced motion there are at most 10 moves from end to end', () => {
  assert.deepEqual(played(USUAL_RANGE, -5, 10, true), [-4, -3, -2, -1, 0, 1, 2, 3, 4, 5]);
  assert.equal(played(range(0, 1000, 1), 0, 10, true)[9], 1000);
  assert.equal(played(range(1, 8, 1), 1, 1, true)[0], 2);
  assert.equal(played(range(0, 25, 1), 0, 9, true)[8], 25);
});
