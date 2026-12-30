# WP6 Drawing curves: delivered

**Built:** every `sample...` function and `defaultRange`. `sample.ts` sets up each kind of curve and `sample-trace.ts` follows curves given by a parameter (y against x, x against y, polar, parametric). `sample-grid.ts` draws implicit curves and regions, with one job in each of five files:

- `sample-field.ts`: the values of left - right on a net of places half a pixel apart, and the allowance of work.
- `sample-sides.ts`: where the curve crosses one side of a cell, and whether that can be trusted.
- `sample-cells.ts`: which cells are cut into four.
- `sample-lines.ts`: the line through a cell, and all of them joined into pieces.
- `sample-fill.ts`: the polygons of a region.

`closeInOnZero` in `find-zeros-scan.ts` is now exported and can stop at a given error. `samplePolar` finds where r = 0 with `findZeros` in `analyse.ts`. Extra tests are in `test/unit/sample.test.ts`.

**How implicit curves are drawn**

The window is a grid of cells 8 pixels wide. A cell that cannot be trusted is cut into four, and again, down to half a pixel, one size at a time over the whole window. A cell cannot be trusted if:

- following the slope at the two ends of a side down to 0 says that the side may be crossed more often than its ends show,
- a side is crossed close to a place where the equation can break (`suspectsIn` lists what can be 0 there),
- its outline is crossed some number of times other than 0 or 2, or a smaller cell beside it has found more crossings on their shared side,
- the curve is not beside the middle of the line that would be drawn, or
- in a region, an edge that is a break is not straight across the cell.

All of it comes out of one allowance, counted in steps of arithmetic. If the first grid would use too much of it the cells start larger. If the curve is in nearly every cell they start smaller. When it runs out, the cells still to be cut are taken at even intervals over the window, and the rest are drawn as they are.

**What was hard**

- The chord test of spec 2.6 measures at right angles. A peak just past the last quarter point is nearly invisible to it, so the tops of spikes and waves are found first, from changes of sign of the gradient, and used as points.
- Seen from far out, a segment a hair wide "follows" a curve straight through a pole. When `findTroubleSpots` says some breaks may be missing, each test point must be close to the chord at the same parameter, and only a segment that passed is drawn.
- Cells of different sizes join up only if they use the very same points. A crossing is found once and shared by every side, larger or smaller, that it is on.

**What the next builder should know**

- `defaultRange` cannot see the values of sliders. Call `substituteParameters` first, or `r = cos(aθ)` gets the range for no value of a.
- Polar angles are always in radians: pass a polar expression through `normaliseAngles` as `'radians'`, whatever the setting (spec 2.2). For the other kinds, pass the setting. `defaultRange` takes the expressions as typed.
- Cartesian, sideways, polar and parametric coordinates are never more than one screen beyond the window, and no piece has fewer than two points. A hole gives two pieces that meet; the interface draws the open circle.
- `samplePolar` ends and starts pieces at exactly (0, 0) where r changes sign.
- Region polygons sit side by side. Filled with a see-through colour one at a time they may show seams: put them in one path.

**Differences from spec 2.6**

- When splitting runs out, the screen-height rule also applies across.
- With very many breaks, a stretch starts with fewer than 128 points (never fewer than 8).

**Known limits**

- A curve with more breaks than can be followed (`tan 300x`, `tan x` from -5000 to 5000) is drawn in parts, with gaps. It never joins across a break it was told may be there.
- Implicit: a curve that only touches zero, such as `(x - y)^2 = 0`, is not found, as there is no change of sign.
- Implicit: a very dense curve uses up the allowance and is then up to about 6 px out where branches cross or nearly meet. `sin 12x = cos 12y` from -10 to 10 is one, with lines about 7 px apart. `sin 3x = cos 3y` is not.
- Implicit: where two lines cross at 3 degrees or less, or two curves touch and stay together, the line can be in several pieces around that point, with gaps under a pixel.
- Regions: a corner made by two breaks can lose a triangle about a pixel wide.
- Waves shorter than about 2 px can be a pixel or two out at their tops.
- Hostile implicit curves take about 0.1 s on a laptop. Ordinary ones take 2 to 20 ms.
- Ordinary curves of the other kinds take about 1 ms. `tan 100x` takes about 100 ms and `1/sin(e^x)` about 160 ms, about two thirds of it in `findTroubleSpots`. That is over the 16 ms of spec 4 for hostile lines only.
