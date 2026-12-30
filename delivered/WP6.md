# WP6 Drawing curves: delivered

**Built:** every `sample...` function and `defaultRange`. `sample.ts` sets up each kind of curve, `sample-trace.ts` follows curves given by a parameter (y against x, x against y, polar, parametric) and `sample-grid.ts` does implicit curves and regions. `closeInOnZero` in `find-zeros-scan.ts` is now exported and reused. Extra tests are in `test/unit/sample.test.ts`.

**What was hard**

- The chord test of spec 2.6 measures at right angles. A peak just past the last quarter point is nearly invisible to it, so the tops of spikes and waves are found first, from changes of sign of the gradient, and used as points.
- Seen from far out, a segment a hair wide "follows" a curve straight through a pole. When `findTroubleSpots` says some breaks may be missing, each test point must be close to the chord at the same parameter, and only a segment that passed is drawn.

**What the next builder should know**

- Cartesian, sideways, polar and parametric coordinates are never more than one screen beyond the window, and no piece has fewer than two points. A hole gives two pieces that meet; the interface draws the open circle.
- `samplePolar` ends and starts pieces at exactly (0, 0) where r changes sign.
- Region polygons sit side by side. Filled with a see-through colour one at a time they may show seams: put them in one path.
- Angles are radians: pass expressions through `normaliseAngles` first. `defaultRange` takes them as typed.

**Differences from spec 2.6**

- For y against x (and x against y), a segment narrower than 0.05 px is not split again, so `sin(1/x)` costs 2 ms and not 40.
- When splitting runs out, the screen-height rule also applies across.
- With very many breaks, a stretch starts with fewer than 128 points (never fewer than 8).

**Known limits**

- A curve with more breaks than can be followed (`tan 300x`, `tan x` from -5000 to 5000) is drawn in parts, with gaps. It never joins across a break it was told may be there.
- Implicit: where a curve crosses itself the drawing can cut the corner by a few pixels (3.4 px for `x^3 + y^3 = 3xy` at 0). A curve that only touches zero, such as `(x - y)^2 = 0`, and loops smaller than an 8 px cell are not found. Past 20,000 points the remaining cells are drawn without refinement.
- Regions: a part thinner than a cell that misses every corner is not filled.
- Waves shorter than about 2 px can be a pixel or two out at their tops.
- Ordinary curves take about 1 ms. `tan 100x` takes about 100 ms and `1/sin(e^x)` about 160 ms, about two thirds of it in `findTroubleSpots`. That is over the 16 ms of spec 4 for hostile lines only.
