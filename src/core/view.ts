import type { Point, Viewport } from './types.ts';
import { notBuiltYet } from './not-built-yet.ts';

export interface Tick { readonly value: number; readonly label: string }

/** Sensible axis marks at least minGapPx apart. 'pi' gives multiples of pi, 'degrees' gives 1, 5, 15, 30, 45, 90, 180, 360, 720, 1800, 3600 and so on (spec 2.10). */
export function axisTicks(_from: number, _to: number, _lengthPx: number, _style: 'decimal' | 'pi' | 'degrees', _minGapPx: number): readonly Tick[] {
  return notBuiltYet('WP9');
}

/** Zooms about a fixed point of the plane. factor 2 shows half as much. Stops at the limits in spec 2.10. */
export function zoomAbout(_view: Viewport, _factor: number, _fixed: { readonly x: number; readonly y: number }): Viewport {
  return notBuiltYet('WP9');
}

/** Makes one unit the same length on both axes by widening the shorter direction, so circles look round. */
export function withEqualScales(_view: Viewport): Viewport {
  return notBuiltYet('WP9');
}

/**
 * A window that shows the origin and every given point: their box, plus 15% of its size on each side, then widened about its
 * centre to at least minimumSpan in each direction, then given equal scales if asked.
 */
export function fitWindow(_points: readonly Point[], _minimumSpan: number, _widthPx: number, _heightPx: number, _equalScales: boolean): Viewport {
  return notBuiltYet('WP9');
}
