import type { Point, Viewport } from './types.ts';

export interface Tick { readonly value: number; readonly label: string }

/** The narrowest and widest the visible width may go, in plot units (spec 2.10). */
const MINIMUM_WIDTH_UNITS = 1e-6;
const MAXIMUM_WIDTH_UNITS = 1e7;

/** Fit adds this share of the box's own size on each side (spec 2.10). */
const FIT_PADDING_SHARE = 0.15;

/** A mark may be a rounding error away from a whole number of steps and still count. */
const STEP_COUNT_TOLERANCE = 1e-9;

const PI_SYMBOL = String.fromCharCode(0x03c0);
const MANTISSAS = [1, 2, 5] as const;

/** One possible spacing of marks: its size in plot units, and how to write the mark count steps from zero. */
interface MarkStep { readonly unit: number; readonly labelOf: (count: number) => string }

/** Sensible axis marks at least minGapPx apart. 'pi' gives multiples of pi, 'degrees' gives 1, 5, 15, 30, 45, 90, 180, 360, 720, 1800, 3600 and so on (spec 2.10). */
export function axisTicks(from: number, to: number, lengthPx: number, style: 'decimal' | 'pi' | 'degrees', minGapPx: number): readonly Tick[] {
  if (!(to > from)) return [];
  const pixelsPerUnit = lengthPx / (to - from);
  const step = markStepsFor(style).find((candidate) => candidate.unit * pixelsPerUnit >= minGapPx);
  if (step === undefined) return [];
  const firstCount = Math.ceil(from / step.unit - STEP_COUNT_TOLERANCE);
  const lastCount = Math.floor(to / step.unit + STEP_COUNT_TOLERANCE);
  const ticks: Tick[] = [];
  for (let count = firstCount; count <= lastCount; count += 1) ticks.push({ value: count * step.unit, label: step.labelOf(count) });
  return ticks;
}

/** Zooms about a fixed point of the plane. factor 2 shows half as much. Stops at the limits in spec 2.10. */
export function zoomAbout(view: Viewport, factor: number, fixed: { readonly x: number; readonly y: number }): Viewport {
  const widthUnits = view.right - view.left;
  const widthAfterUnits = Math.min(MAXIMUM_WIDTH_UNITS, Math.max(MINIMUM_WIDTH_UNITS, widthUnits / factor));
  // Both axes shrink by the same share, so the fixed point stays put and the scales stay equal.
  const keepShare = widthAfterUnits / widthUnits;
  return {
    left: fixed.x - (fixed.x - view.left) * keepShare,
    right: fixed.x + (view.right - fixed.x) * keepShare,
    bottom: fixed.y - (fixed.y - view.bottom) * keepShare,
    top: fixed.y + (view.top - fixed.y) * keepShare,
    widthPx: view.widthPx,
    heightPx: view.heightPx,
  };
}

/** Makes one unit the same length on both axes by widening the shorter direction, so circles look round. */
export function withEqualScales(view: Viewport): Viewport {
  const unitsPerPixel = Math.max((view.right - view.left) / view.widthPx, (view.top - view.bottom) / view.heightPx);
  return viewportCentredOn(
    { x: (view.left + view.right) / 2, y: (view.bottom + view.top) / 2 },
    unitsPerPixel * view.widthPx,
    unitsPerPixel * view.heightPx,
    view.widthPx,
    view.heightPx,
  );
}

/**
 * A window that shows the origin and every given point: their box, plus 15% of its size on each side, then widened about its
 * centre to at least minimumSpan in each direction, then given equal scales if asked.
 */
export function fitWindow(points: readonly Point[], minimumSpan: number, widthPx: number, heightPx: number, equalScales: boolean): Viewport {
  const horizontal = fittedRange([0, ...points.map((point) => point.x)], minimumSpan);
  const vertical = fittedRange([0, ...points.map((point) => point.y)], minimumSpan);
  const fitted: Viewport = { left: horizontal.low, right: horizontal.high, bottom: vertical.low, top: vertical.high, widthPx, heightPx };
  return equalScales ? withEqualScales(fitted) : fitted;
}

/** The step sizes for one style, smallest first. */
function markStepsFor(style: 'decimal' | 'pi' | 'degrees'): readonly MarkStep[] {
  switch (style) {
    case 'decimal':
      return decimalSteps();
    case 'pi': {
      // Below pi/12 the marks are plain decimals (spec 2.10).
      const decimalsBelowTwelfthPi = decimalSteps().filter((step) => step.unit < Math.PI / 12);
      const multiplesOfPi = [[1, 12], [1, 6], [1, 4], [1, 2], ...oneTwoFive(0, 15).map((whole): readonly [number, number] => [whole, 1])];
      const piSteps = multiplesOfPi.map(([numerator, denominator]): MarkStep => ({
        unit: (numerator / denominator) * Math.PI,
        labelOf: (count) => piLabel(count * numerator, denominator),
      }));
      return [...decimalsBelowTwelfthPi, ...piSteps].sort((first, second) => first.unit - second.unit);
    }
    case 'degrees': {
      // Below 1 degree the marks are plain decimals (spec 2.10).
      const decimalsBelowOneDegree = decimalSteps().filter((step) => step.unit < 1);
      const wholeDegreeSizes = [1, 5, 15, 30, 45, 90, 180, ...oneTwoFive(0, 12).map((whole) => whole * 360)];
      const degreeSteps = wholeDegreeSizes.map((size): MarkStep => ({ unit: size, labelOf: (count) => decimalLabel(count * size, 0) }));
      return [...decimalsBelowOneDegree, ...degreeSteps].sort((first, second) => first.unit - second.unit);
    }
    default: {
      const exhaustive: never = style;
      throw new Error(`Unknown axis style: ${String(exhaustive)}`);
    }
  }
}

/** 1, 2 or 5 times a power of ten, every one from 1e-15 to 5e15, smallest first. */
function decimalSteps(): readonly MarkStep[] {
  const steps: MarkStep[] = [];
  for (let exponent = -15; exponent <= 15; exponent += 1) {
    for (const mantissa of MANTISSAS) {
      steps.push({ unit: Number(`${mantissa}e${exponent}`), labelOf: (count) => decimalLabel(count * mantissa, exponent) });
    }
  }
  return steps;
}

/** 1, 2 or 5 times each power of ten from lowestExponent to highestExponent, in order: 1, 2, 5, 10, 20, 50 and so on. */
function oneTwoFive(lowestExponent: number, highestExponent: number): readonly number[] {
  const values: number[] = [];
  for (let exponent = lowestExponent; exponent <= highestExponent; exponent += 1) {
    for (const mantissa of MANTISSAS) values.push(mantissa * 10 ** exponent);
  }
  return values;
}

/** The exact decimal for scaledCount times 10 to the power exponent, with no trailing zeros after the point. No exponent notation. */
function decimalLabel(scaledCount: number, exponent: number): string {
  if (scaledCount === 0) return '0';
  let digitCount = scaledCount;
  let powerOfTen = exponent;
  while (powerOfTen < 0 && digitCount % 10 === 0) {
    digitCount /= 10;
    powerOfTen += 1;
  }
  const sign = digitCount < 0 ? '-' : '';
  const digits = String(Math.abs(digitCount));
  if (powerOfTen >= 0) return `${sign}${digits}${'0'.repeat(powerOfTen)}`;
  const decimalPlaces = -powerOfTen;
  const padded = digits.padStart(decimalPlaces + 1, '0');
  return `${sign}${padded.slice(0, -decimalPlaces)}.${padded.slice(-decimalPlaces)}`;
}

/** numerator / denominator times pi, in lowest terms: pi, 2 pi, pi/2, 3 pi/4 and so on. */
function piLabel(numerator: number, denominator: number): string {
  if (numerator === 0) return '0';
  const divisor = greatestCommonDivisor(Math.abs(numerator), denominator);
  const top = numerator / divisor;
  const bottom = denominator / divisor;
  const sign = top < 0 ? '-' : '';
  const coefficient = Math.abs(top) === 1 ? '' : String(Math.abs(top));
  return bottom === 1 ? `${sign}${coefficient}${PI_SYMBOL}` : `${sign}${coefficient}${PI_SYMBOL}/${bottom}`;
}

function greatestCommonDivisor(first: number, second: number): number {
  return second === 0 ? first : greatestCommonDivisor(second, first % second);
}

/** The range that shows every value and the origin, padded, then widened about its middle to at least minimumSpan. */
function fittedRange(values: readonly number[], minimumSpan: number): { readonly low: number; readonly high: number } {
  const lowest = values.reduce((smallest, value) => Math.min(smallest, value));
  const highest = values.reduce((largest, value) => Math.max(largest, value));
  const padding = (highest - lowest) * FIT_PADDING_SHARE;
  let low = lowest - padding;
  let high = highest + padding;
  if (high - low < minimumSpan) {
    const middle = (low + high) / 2;
    low = middle - minimumSpan / 2;
    high = middle + minimumSpan / 2;
  }
  return { low, high };
}

function viewportCentredOn(centre: Point, widthUnits: number, heightUnits: number, widthPx: number, heightPx: number): Viewport {
  return {
    left: centre.x - widthUnits / 2,
    right: centre.x + widthUnits / 2,
    bottom: centre.y - heightUnits / 2,
    top: centre.y + heightUnits / 2,
    widthPx,
    heightPx,
  };
}
