// Buttons sit over the top and bottom of the graph. Fit keeps its marked points, and room for their labels, out of
// the way of them (spec 3, E9).
import type { Viewport } from '../core/types.ts';
import type { Size } from './fit.ts';

/** From the edge of the graph: a row of buttons, and a label between it and the highest or lowest marked point. */
const BUTTONS_AND_LABEL_PX = 88;
/** Fit's own margin, as a share of the height (spec 2.10: 15% of the box on each side). */
const FIT_MARGIN_SHARE = 0.15 / 1.3;

/** Fits to the part of the graph between the buttons, then shows the rest of it too at the same scale. */
export function fittedClearOfButtons(size: Size, fit: (clear: Size) => Viewport): Viewport {
  const stripPx = Math.max(0, (BUTTONS_AND_LABEL_PX - FIT_MARGIN_SHARE * size.heightPx) / (1 - 2 * FIT_MARGIN_SHARE));
  const view = fit({ widthPx: size.widthPx, heightPx: size.heightPx - 2 * stripPx });
  const stripUnits = (stripPx * (view.top - view.bottom)) / view.heightPx;
  return { ...view, bottom: view.bottom - stripUnits, top: view.top + stripUnits, ...size };
}
