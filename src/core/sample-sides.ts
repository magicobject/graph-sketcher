// Where the curve crosses one side of a cell, and whether that can be trusted (spec 2.6).
import { closeInOnZero } from './find-zeros-scan.ts';
import { isPositive, nameOf, pointAt, valueAt, type Field, type Layer, type TwoVariables } from './sample-field.ts';
import type { Point } from './types.ts';

/** A side of a cell, from its left or lower end. */
export interface SidePlace { readonly across: number; readonly up: number; readonly isUpright: boolean; readonly size: number }

/** Where something is on a side: how far along the net it is, in parts, and the point. */
interface Spot { readonly parts: number; readonly point: Point }
/** The curve crosses the side. Where is worked out only when asked, because most sides are cut into smaller ones first. */
interface Crossing { readonly kind: 'crossing'; readonly locate: () => Spot; readonly located: () => Spot | null }
/** A place where the equation may have a gap or a jump, with its values just before and just after. */
interface Break { readonly kind: 'break'; readonly share: number; readonly point: Point; readonly before: number; readonly after: number }
export type SideMark = Crossing | Break;

export interface Side {
  /** In order along the side. */
  readonly marks: readonly SideMark[];
  /** False where a smaller cell may show more: a side crossed more than once, or crossed close to a break. */
  readonly isTrusted: boolean;
}

export type SideFinder = (place: SidePlace) => Side;

export const pointOfMark = (mark: SideMark): Point => (mark.kind === 'crossing' ? mark.locate().point : mark.point);

const NOTHING_THERE: Side = { marks: [], isTrusted: true };
/** How close to a break, as a share of the side, its values before and after are taken: the closest that has one. */
const BESIDE_BREAK = [1e-12, 1e-10, 1e-7, 1e-4];
/** Values this close, as a share of the largest at the ends, are the same on both sides of a break. */
const SAME_VALUE_SHARE = 1e-6;
/** Halvings to find a crossing near a break, where the values can be any size. The second is for when the allowance is used up. */
const HALVINGS_NEAR_BREAK = 12;
const FEWEST_HALVINGS = 4;
/** Up to this size, half a pixel, a crossing is close enough where the straight line between the ends has it. */
const LARGEST_ESTIMATED_PARTS = 1;
/** A crossing this close to a place on the net, in parts, is at it. */
const AT_A_CORNER_PARTS = 1e-6;
/** How closely a crossing is found, in parts: a hundredth of a pixel. */
const CROSSING_ERROR_PARTS = 0.02;
/** Following the slopes at the two ends to 0 covers this much of a side that is crossed once by a straight line. */
const LEAST_REACH_IF_CROSSED_ONCE = 0.5;

/** How many side lengths on from an end the values would reach 0, at the rate they move at from one side beyond it. */
function reachOf(value: number, beyond: number): number {
  if (Number.isNaN(beyond)) return 0;
  const fall = value < 0 ? value - beyond : beyond - value;
  return fall > 0 ? Math.abs(value) / fall : Infinity;
}

/**
 * Whether the values may reach 0 more often along a side than its ends show. before and after are the values one more
 * side beyond each end. If both ends head for 0, and at that rate would get there before they met, they may.
 */
export function isCrowded(before: number, start: number, end: number, after: number): boolean {
  const reach = reachOf(start, before) + reachOf(end, after);
  return isPositive(start) === isPositive(end) ? reach <= 1 : reach < LEAST_REACH_IF_CROSSED_ONCE;
}

/** The value in a layer at a whole number of sides from the start of one. */
function valueAlong(field: Field, layer: Layer, { across, up, isUpright, size }: SidePlace, sides: number): number {
  return isUpright ? valueAt(field, layer, across, up + sides * size) : valueAt(field, layer, across + sides * size, up);
}

function isCrowdedAlong(field: Field, layer: Layer, place: SidePlace, start: number, end: number): boolean {
  const before = valueAlong(field, layer, place, -1);
  // Most sides need no more than this.
  if (reachOf(start, before) > 1) return false;
  return isCrowded(before, start, end, valueAlong(field, layer, place, 2));
}

/** Whether there is certainly nothing on a side, which is quick to see on most. */
function isEmpty(field: Field, place: SidePlace): boolean {
  const start = valueAlong(field, field.difference, place, 0);
  const end = valueAlong(field, field.difference, place, 1);
  if (Number.isNaN(start) || Number.isNaN(end) || isPositive(start) !== isPositive(end)) return false;
  if (isCrowdedAlong(field, field.difference, place, start, end)) return false;
  return field.suspects.every((suspect) => {
    const [first, last] = [valueAlong(field, suspect, place, 0), valueAlong(field, suspect, place, 1)];
    return (first > 0 && last > 0 || first < 0 && last < 0) && !isCrowdedAlong(field, suspect, place, first, last);
  });
}

const areOpposite = (first: number, second: number): boolean =>
  !Number.isNaN(first) && !Number.isNaN(second) && isPositive(first) !== isPositive(second);

/** A side being looked at. Places on it are shares of the way along, from 0 to 1. */
interface Look {
  readonly field: Field;
  readonly place: SidePlace;
  readonly start: number;
  readonly end: number;
  /** The value of a function a share of the way along. */
  readonly valueAtShare: (valueOf: TwoVariables, share: number) => number;
  readonly spotAt: (share: number) => Spot;
  /** Where a crossing is, if a larger or smaller side on the same line has found it. */
  readonly knownBetween: (from: number, to: number) => Spot | null;
}

/** Where the things that can break the curve are 0 on a side. mayMissSome: one of them may be 0 more often than its ends show. */
function breakShares({ field, place, valueAtShare }: Look): { readonly shares: readonly number[]; readonly mayMissSome: boolean } {
  const shares = new Set<number>();
  let mayMissSome = false;
  for (const suspect of field.suspects) {
    const start = valueAlong(field, suspect, place, 0);
    const end = valueAlong(field, suspect, place, 1);
    if (Number.isNaN(start) || Number.isNaN(end)) continue;
    if (start === 0) shares.add(0);
    if (end === 0) shares.add(1);
    if (start === 0 || end === 0) continue;
    if (areOpposite(start, end)) shares.add(closeInOnZero((share) => valueAtShare(suspect.valueOf, share), 0, 1) ?? 0.5);
    else if (isCrowdedAlong(field, suspect, place, start, end)) mayMissSome = true;
  }
  return { shares: [...shares].sort((one, other) => one - other), mayMissSome };
}

/** What happens where something that can break the curve is 0, or null if the curve only turns a corner there or less. */
function breakAt({ field, start, end, valueAtShare, spotAt }: Look, share: number): Break | null {
  const valueBeside = (direction: 1 | -1): number => {
    if (share === 0 && direction === -1) return start;
    if (share === 1 && direction === 1) return end;
    for (const distance of BESIDE_BREAK) {
      const value = valueAtShare(field.difference.valueOf, share + direction * distance);
      if (!Number.isNaN(value)) return value;
    }
    return NaN;
  };
  const [before, after] = [valueBeside(-1), valueBeside(1)];
  const largest = Math.max(Math.abs(start) || 0, Math.abs(end) || 0);
  // Beside 1/x^2 the values agree too, but there the curve may cross on both sides.
  const isUnbroken = Math.abs(before - after) <= SAME_VALUE_SHARE * largest && !(areOpposite(start, before) && areOpposite(after, end));
  return isUnbroken ? null : { kind: 'break', share, point: spotAt(share).point, before, after };
}

/** A crossing between two shares of a side, found the first time it is asked for. */
function crossingBetween({ knownBetween, spotAt }: Look, from: number, to: number, findShare: () => number): Crossing {
  let spot: Spot | null = null;
  return { kind: 'crossing', located: () => spot, locate: () => (spot ??= knownBetween(from, to) ?? spotAt(findShare())) };
}

/** Where the values change sign, by halving, because near a break they can be any size. */
function shareOfChange({ field, valueAtShare }: Look, from: number, to: number, isPositiveFrom: boolean): number {
  let [low, high] = [from, to];
  const halvings = field.work.left > 0 ? HALVINGS_NEAR_BREAK : FEWEST_HALVINGS;
  for (let step = 0; step < halvings; step += 1) {
    const middle = (low + high) / 2;
    if (isPositive(valueAtShare(field.difference.valueOf, middle)) === isPositiveFrom) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

/** Where the values are 0 on a side with no break. On the smallest, as if they were a straight line. */
function shareOfZero({ field, place, start, end, valueAtShare }: Look): number {
  if (place.size <= LARGEST_ESTIMATED_PARTS) return start / (start - end);
  const valueAlongSide = (share: number): number => (share === 0 ? start : share === 1 ? end : valueAtShare(field.difference.valueOf, share));
  return closeInOnZero(valueAlongSide, 0, 1, CROSSING_ERROR_PARTS / place.size) ?? start / (start - end);
}

/**
 * The two crossings on one of the smallest sides where the values dip past 0 and come back, as between two lines at a
 * very small angle. None if they do not get that far.
 */
function crossingsOfDip(look: Look): readonly Crossing[] {
  const { field, start, end, valueAtShare } = look;
  const middle = valueAtShare(field.difference.valueOf, 0.5);
  // The lowest point of the parabola through the three values.
  const lowest = 0.5 + (start - end) / (4 * (start - 2 * middle + end));
  if (!(lowest > 0 && lowest < 1) || !areOpposite(start, valueAtShare(field.difference.valueOf, lowest))) return [];
  // They are less than half a pixel apart, so one point does for both.
  const spot = look.spotAt(lowest);
  const crossing: Crossing = { kind: 'crossing', located: () => spot, locate: () => spot };
  return [crossing, crossing];
}

/** Looks at one side: where the curve crosses it and where the equation breaks on it. */
function lookAlong(look: Look): Side {
  const { field, place, start, end } = look;
  const { shares, mayMissSome } = breakShares(look);
  const breaks = shares.flatMap((share) => breakAt(look, share) ?? []);
  if (breaks.length === 0) {
    // With no break, there is no value only where the numbers are too large, and the curve is not there.
    if (Number.isNaN(start) || Number.isNaN(end)) return { marks: [], isTrusted: !mayMissSome };
    const isTrusted = !mayMissSome && !isCrowdedAlong(field, field.difference, place, start, end);
    if (areOpposite(start, end)) return { marks: [crossingBetween(look, 0, 1, () => shareOfZero(look))], isTrusted };
    return { marks: isTrusted || place.size > 1 ? [] : crossingsOfDip(look), isTrusted };
  }
  const marks: SideMark[] = [];
  let passed = { share: 0, value: start };
  const passTo = (share: number, value: number): void => {
    const { share: from, value: valueFrom } = passed;
    if (areOpposite(valueFrom, value)) marks.push(crossingBetween(look, from, share, () => shareOfChange(look, from, share, isPositive(valueFrom))));
  };
  for (const found of breaks) {
    passTo(found.share, found.before);
    marks.push(found);
    passed = { share: found.share, value: found.after };
  }
  passTo(1, end);
  return { marks, isTrusted: !mayMissSome && marks.every(({ kind }) => kind === 'break') };
}

const crossingsOn = (side: Side | undefined): readonly Crossing[] => side?.marks.filter((mark) => mark.kind === 'crossing') ?? [];

/** Finds each side once, and gives every cell that shares it, larger or smaller, the same points. */
export function sideFinder(field: Field): SideFinder {
  const found = new Map<number, Side>();
  const corners = new Map<number, Point>();
  const keyOf = ({ across, up, isUpright, size }: SidePlace): number => (2 * nameOf(field, across, up) + (isUpright ? 1 : 0)) * 32 + Math.log2(size);
  const cornerAt = (across: number, up: number): Point => {
    const name = nameOf(field, across, up);
    const point = corners.get(name) ?? pointAt(field, across, up);
    corners.set(name, point);
    return point;
  };
  const lookAt = (place: SidePlace): Look => {
    const { across, up, isUpright, size } = place;
    const from = isUpright ? up : across;
    /** The side on the same line that starts at a place along it. */
    const other = (parts: number, otherSize: number): Side | undefined =>
      found.get(keyOf({ across: isUpright ? across : parts, up: isUpright ? parts : up, isUpright, size: otherSize }));
    return {
      field,
      place,
      start: valueAlong(field, field.difference, place, 0),
      end: valueAlong(field, field.difference, place, 1),
      valueAtShare: (valueOf, share) => {
        const { x, y } = pointAt(field, isUpright ? across : across + share * size, isUpright ? up + share * size : up);
        return valueOf(x, y);
      },
      spotAt: (share) => {
        const parts = from + share * size;
        const nearest = Math.round(parts);
        // At a corner it is the same point for every side that ends there.
        if (Math.abs(parts - nearest) < AT_A_CORNER_PARTS) return { parts: nearest, point: cornerAt(isUpright ? across : nearest, isUpright ? nearest : up) };
        return { parts, point: pointAt(field, isUpright ? across : parts, isUpright ? parts : up) };
      },
      knownBetween: (fromShare, toShare) => {
        // A larger side may have been cut without its crossing being asked for, so all of them are tried.
        for (let otherSize = 2 * size; otherSize <= field.cellParts; otherSize *= 2) {
          const [onWhole, ...others] = crossingsOn(other(Math.floor(from / otherSize) * otherSize, otherSize));
          const spot = others.length === 0 ? onWhole?.located() ?? null : null;
          if (spot !== null && spot.parts >= from + fromShare * size && spot.parts <= from + toShare * size) return spot;
        }
        if (size === 1) return null;
        const [onHalf, ...othersOnHalves] = [...crossingsOn(other(from, size / 2)), ...crossingsOn(other(from + size / 2, size / 2))];
        return othersOnHalves.length === 0 ? onHalf?.locate() ?? null : null;
      },
    };
  };
  return (place) => {
    const key = keyOf(place);
    const already = found.get(key);
    if (already !== undefined) return already;
    const side = isEmpty(field, place) ? NOTHING_THERE : lookAlong(lookAt(place));
    found.set(key, side);
    return side;
  };
}
