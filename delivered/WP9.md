# WP9 Axes, zoom and fit (delivered)

**Built:** `src/core/view.ts`: `axisTicks` (decimal, pi and degree marks, smallest step at least the minimum gap apart), `zoomAbout` (keeps the fixed point still, width clamped to 1e-6 to 1e7), `withEqualScales` (widens the finer axis to match the coarser), `fitWindow` (origin and points, 15% padding, widened to the minimum span, then equal scales if asked). The exported names, parameters and result types are unchanged.

**Hard part:** the decimal labels. Every label is built from an integer count and a power of ten, never by rounding a float, so 0.30000000000000004 can never reach the screen. Trailing zeros are dropped ("1", not "1.0").

**Review fixes (spec 2.10 as revised in a562da2):** `axisTicks` returns no marks when the counts or their labels would pass 2^53, so a window far from 0 cannot hang or print wrong digits. The rounding allowance grows with the count. `zoomAbout` keeps the width at least 1e-9 of the furthest edge of the window it produces (or 1e-6), and never moves the opposite way. `fitWindow` leaves out points further than 1e6 from 0 in x or y.

**For the next builder:** the pi and degree marks fall back to decimals below their smallest named step (pi/12 and 1 degree). Edge cases are pinned in `test/unit/view.test.ts`.
