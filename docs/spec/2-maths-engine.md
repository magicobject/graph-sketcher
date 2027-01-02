# Spec 2: the maths engine

Everything in `src/core/` is pure: no page, no clock, no storage. Every function gives the same answer for the same input.

## 2.1 The path of a line

1. `parseStatement`: the tree **as typed**.
2. `normaliseAngles` on every line, first. (If f' were expanded before this, the gradient of sin x in degrees would lose its π/180.)
3. `expandReferences`. The definitions of f and g are given with `restrictTo` already applied.
4. `restrictTo` with this line's own domain.
5. `compile`, `differentiate`, `findFeatures`, `sample...`, `areaUnderCurve`.

**Draw curves, and find their gaps, from the expression as typed, never from the result of `simplify`.** Collecting terms can move a value by a rounding error, which can put a value where there is none.

`applySteps` and `findInverseFormula` start from the tree as typed (after 1), because their results are shown to the student. What they return goes through steps 2 to 5 like anything else.

**Domains travel inside the expression.** `restrict(operand, argument, domain)` has the value of the operand where the argument is in the domain, and no value elsewhere. Putting x + 2 in place of x changes the operand and the argument together, so the domain of `f(x + 2)` moves by itself. Its derivative is the derivative of the operand, with the same restriction. When written out, only the operand is shown.

## 2.2 Degrees (`normaliseAngles`)

In degrees, `sin(u)` becomes `sin(u × π/180)` and `sin^-1(u)` becomes `sin^-1(u) × 180/π`. The same for all six trig functions and their inverses. Hyperbolic functions are never changed. After this step nothing else in the engine knows about degrees.

- Polar angles are always radians, whatever the setting.
- The gradient of `sin x` in degrees is therefore `(π/180) cos x`, which is true. When a student uses the gradient or area tool with trig in degrees, the app says so and offers radians: spec 3, G7.

## 2.3 Values (`compile`)

- Builds nested closures once, then calls them. No code from text.
- **Every step checks its answer:** a result that is infinite or not real becomes `NaN`, and `NaN` spreads. So `1/(1/x)` has no value at 0.
- `tan`, `sec`: `NaN` when |cos| is less than 1e-12, or than 4 × `Number.EPSILON` × |angle in radians| if that is larger, because rounding grows with the angle. `cot`, `cosec`: the same with sin. So `tan x` in degrees has no value at 90 or at 341370.
- Logs: no value unless the base is positive and not 1.
- Each function keeps its accuracy to the ends of its domain and for very large inputs: `coth x` is 1 at x = 1000, not missing.
- Powers: if the exponent has no variable in it, work it out first, sliders included. If that is a whole number, use the whole-number power, so `x^n` with n = 2 is the full parabola. If the exponent is a fraction of two whole numbers written in the expression (`1/3`, `-2/3`, `(1/3)`), cancel it down. With an odd denominator, a negative base has a real answer: `(-8)^(1/3)` is -2, `(-8)^(2/3)` is 4. Any other exponent with a negative base is `NaN`.
- `root`: odd degree is real for negatives; even degree is not.

## 2.4 Differentiating and tidying

`differentiate` uses the standard rules for every `Expr` kind. `u^v`: use the power rule when `v` has no variable, `a^v ln a × v'` when `u` has none, and `u^v (v' ln u + v u'/u)` otherwise. `|u|` gives `u' × u/|u|`, which has no value where u = 0. Two exceptions keep a gradient that really exists there: where u can never be negative, `|u|` is differentiated as `u`; and `u × |u|` gives `2|u| × u'`.

**Numbers underneath.** A number factor in a denominator is taken out first: `u/(kv)` is differentiated as `(1/k)(u/v)`. So `1/(2x)` gives `-1/(2x^2)`, not `-2/(2x)^2`. A term that is 0 times something with a value everywhere is 0.

**Sliders.** For graphs and features, put the slider values into the expression with `substituteParameters` before differentiating. Then `x^a` with a = 0 is the line y = 1, with gradient 0 everywhere, and with a = 1 has the right second derivative at 0. The formula shown to a student keeps the letters. `differentiate` tidies the expression once before it starts, so that `|0x|` is seen to be 0 and its gradient is 0.

**Size.** A derivative of more than 2,000 parts is given up: `differentiate` returns an expression with no value anywhere, `isGivenUp` says so, and `expandReferences` reports `too-big`. Whoever uses a derivative must check `isGivenUp` before concluding anything from it, such as "no turning points". A second derivative a student would meet has a few hundred parts at most.

A derivative can have values where the function has none (`1/x` for `ln x` with x < 0). Whoever draws a gradient graph draws it only where the function itself has a value: sample the tree f' + 0 × f, built after simplifying and not simplified again. NaN spreads, so it is blank wherever f is. `expandReferences` does this itself: f'(x) becomes f' + 0 × f, and f''(x) becomes f'' + 0 × f, before the argument is put in. So with f(x) = ln x, the line y = f'(x) has no curve for negative x. (f'' is worked out from the plain f', not from the sum.)

`simplify` must never change a value and **never fill a gap**: `x/x` keeps its gap at 0, `(x^2 - 1)/(x - 1)` keeps its hole. It may: work out arithmetic on numbers; turn `ln e` into 1; drop `+ 0`, `× 1`, `^1`; turn `0 × u` into 0 only when u has a value everywhere (it is built from numbers, sliders, x, +, -, ×, whole powers, odd roots, moduli, e^, sin, cos, sinh, cosh, tanh, sech, tan^-1, cot^-1 and sinh^-1); gather number factors at the front (`x × 3` to `3x`, `4x^3/4` to `x^3`); collect like terms with whole-number or fraction coefficients; turn double minus signs into plus. Whole positive powers of the same factor may be gathered: `x × x^2` to `x^3`, `(x^2)^2` to `x^4`. A common factor u may be cancelled, and a term that is 0 dropped, only if what is left certainly has no value wherever u = 0. So `2x/x^4` becomes `2/x^3` and `ln x + x/x` becomes `ln x + 1`, but `x/x` alone stays. When in doubt, leave it. A number is rounded to 15 figures only when arithmetic was done on it (`x^1.1` gives `1.1x^0.1`); a number as typed is never altered. It moves a minus sign to the front of a product or fraction. Numbers that are not whole stay as fractions if they were typed as fractions. It repeats until nothing changes, at most 20 times.

## 2.5 Features

Two files, one package. `findTroubleSpots` (`trouble-spots.ts`) and `findZeros` (`analyse.ts`) have no limit on how many they return, and are what drawing uses. Areas use the search underneath them, which also gives the turning points. Only `findFeatures` has a limit, because it is for labels. A curve can still wiggle too fast to be followed (`sin(1000x)`, or `tan x` from -5000 to 5000), so `findTroubleSpots`, `findZeros` and `findIntersections` also return `isComplete`. When it is false some may be missing, and whoever uses the answer must not take it for all of them.

**Trouble spots.** Walk the expression and collect every inner expression that could cause a gap: each denominator; the base of a negative power, and of any power whose exponent has the variable in it; the argument of `ln`, `log`, every root and fractional powers; `cos u` for tan and sec; `sin u` for cot and cosec; `sinh u` for coth and cosech; `u - 1` and `u + 1` for sin^-1, cos^-1, tanh^-1, coth^-1, sec^-1, cosec^-1; `u - 1` for cosh^-1; `u` and `u - 1` for sech^-1; `u` for sec^-1, cosec^-1 and cosech^-1; the inside of every modulus; for a `restrict`, the argument minus each finite end. A place where one of these is zero is a trouble spot. This is how asymptotes are found: from the equation, never by spotting a big jump.

Then decide its kind, looking at f at distances h = 1e-3, 1e-5, 1e-7, 1e-9 (times the larger of 1 and |x|) on each side:

1. **asymptote**, if on either side |f| always moves the same way as far in as it can be trusted and the climb is not dying away. Where the curve has a value of its own there is no asymptote: `x^0.01` starts at a root at 0, however steeply. (`1/x` grows faster and faster. `ln x` and `tanh^-1 x` grow by a steady amount. `50000 - |x|` grows by less and less, so it has none.)
2. **edge**, if f has values on one side only.
3. Estimate the height on each side as 2f(h) - f(2h) with h = 1e-3. If the two differ by more than 1e-5 of the larger: **jump**. A break where the two sides cannot be told (`sin(1/x)` at 0) is also a `jump`: it cuts the curve and is never labelled. If they agree and f has no value at the spot: **hole**, at the average of the two. Do not use tiny distances here: `(1 - cos x)/x^2` rounds to 0 at 1e-9, and the right height is 1/2.
4. **corner**, if f has a value there and the slopes on the two sides, each found the same way, differ by more than 1e-4 of the larger, or both slopes grow without limit (`x^(2/3)`), except where f crosses straight up (`∛x`).
5. Otherwise **smooth**: nothing is wrong. If f' has no value there, as for `cos|x|` or `|x|^3` at 0, its value is the slope found from the two sides. Turning points, tangents and gradient graphs use that value.

**`findZeros`** on each stretch between cuts: look at 400 evenly spaced points (or 40 for each trouble spot in the range, if more) plus points crowding towards each end (1e-1 to 1e-9 of the width).

- A change of sign is closed in on by Brent's method, to 1e-14 relative.
- Every zero of the derivative is found the same way, and is itself a place to look: if f there has the opposite sign to its neighbours, there is a root on each side, even if both fell between two sample points (`x^2 - 0.0001`). If |f| there is under 1e-12 times the largest |f| within 1% of the range either side, it is a zero that does not change sign.
- **Rounding.** A change of sign counts only if |g|, somewhere between it and the next zero or cut on each side, is at least 1e-9 times the largest size of the numbers it was worked out from (for f'' use |f| nearby, divided by the square of the search spacing, times 1e-9). If g fails that everywhere, g is zero there, not wavering about zero, and has no zeros to report. Without this, `(x^2 - 1)/(x - 1)` gets made-up inflections.
- Each value carries a bound on its own rounding error, and a sign counts only if the value is more than twice its error. This replaces the 1e-9 above wherever the expression is known. Zeros are the same only if their position errors overlap. The width of the window plays no part, or zooming out would join real roots. Snap to the value of `recogniseExact` when it finds one (2.7 sets how close).

| Feature | Rule |
|---|---|
| root | f = 0. `touches` when f has the same sign on both sides. An edge of the curve that is on the axis is a root that does not touch. |
| y-intercept | f(0), when it exists and 0 is in the range |
| turning-point | f' = 0, f' changes sign, and **f has a value there and on both sides**. (`x + ln x` has f' = 0 at -1, where there is no curve.) From + to - is a maximum. |
| inflection | f'' = 0, f'' changes sign, and f has a value there and on both sides. `stationary` when f' is also 0. Where f'' has no value (`∛x` and `x|x|` at 0) none is reported. |
| corner, hole, vertical-asymptote | the trouble spots of that kind. A corner is not also a turning point. |
| end-asymptote | see below |

**End asymptotes**, for each side. y = mx + c is one when f(x) - (mx + c) settles on 0 as x goes on without end, judged from many distances. None of them is a round number: at 1e6, 1e8 and 1e10, `sin x` in degrees has the same value all three times, and so does `cos(πx)`. A number divided by one too large to hold is 0 only to within the largest error it could have: in `e^x/(20e^x + 1)` the bottom overflows before the top, where the true value is still 0.05.

1. **A number too big to hold is still information.** A finite number divided by one is 0, with a tiny error, and not a gap. Where the curve is one such number over another (`e^(3x)/(1 + e^(3x))`), judge from closer in, before they grow too big. So `1/(1 + e^(-3x))` has y = 0 on the left and y = 1 on the right.
2. A curve that has already arrived has arrived: if every later value is the line's to within its rounding error, that settles it (`e^(3x - 2) + 2`, `tanh(x - 7)`).
3. Settling slowly counts, if |1/f| grows without limit: `1/ln x` has y = 0. Growing without limit never does: `ln x`, `x + √x` and `5 - x^(1/9)` have none.
4. A pole or a break must not be mistaken for the end of the curve, wherever it is: `1/(x - 1000)` has y = 0 on both sides.
5. m and c are snapped to exact values only when the curve agrees with the snapped line. `1/x + 3.1416` must not be given y = π.
6. It is not an asymptote if the curve lies on the line. Judge that beyond the outermost other feature, not at 0: `tanh(x - 20)` lies on y = -1 to within rounding for a long way, and y = -1 is still its asymptote on the left.
7. **Never show one side alone because the other could not be judged.** One-sided answers are read as the whole answer, so a missing side is a fault and not a gap.

When both sides give the same line, report `both`.

**Order:** by kind, in the order of the `Feature` type, then by x. `left` comes before `right`.

**Too many:** if there are more than 40 of a kind, leave out all of that kind and put it in `tooMany`. A kind that could not be searched for fully goes there too, because the ones found would look like all of them. The message has to be true of both: "I can't label all the turning points here. Zooming in may help."

`findIntersections` is `findZeros` of first - second. When the rounding rule finds that difference is zero everywhere, the curves are the same and there are none to report.

## 2.6 Drawing (`sample...`)

Uses `findTroubleSpots` and `findZeros`, never `findFeatures`.

**Cartesian.** Cut the visible range at the trouble spots. On each stretch start with 128 points and split any gap where the middle point is more than 0.35 pixels from the straight line, measured at right angles to it, down to 12 splits and at most 20,000 points in all. Test the quarter points as well as the middle, so a wave is not missed. Use the tops of waves and spikes, found where the gradient changes sign, as points too: a peak just past a quarter point hardly shows at right angles to the line. A segment under 0.05 pixels wide need not be split. Next to a gap in the domain, close in on its edge by halving so that `√x` starts at exactly 0. Next to an asymptote, stop when y is one screen height beyond the edge. A point more than one screen height off is cut back to that line, so no coordinate is ever huge or not finite. If splitting runs out and two neighbours are still more than a screen height apart, start a new piece: that is `tan x` seen from very far out. When `isComplete` is false some breaks are unknown, and a line a hair wide can pass every test and still run through one. Then draw only a segment whose middle and quarter points are each within 0.35 pixels of the place the same share of the way along it. Gaps are better than a line that is not there.

**Sideways** (x in terms of y) is the same with the axes swapped.

**Polar.** x = r cos θ, y = r sin θ. Start with 128 points, or 64 for each half turn if that is more, then split as above. The default range (`defaultRange`) is 0 to 2π; if r contains a trig function of θ/2, θ/3 or similar, use the first multiple of 2π, up to 12π, after which it repeats; if r contains θ outside a trig function, 0 to 4π. Start a new piece whenever r changes sign, at r = 0 exactly. Pieces with r < 0 are `negative-r`.

**Parametric.** The same as polar with x(t), y(t). Default range 0 to 2π if there is a trig function (0 to 360 in degrees), otherwise -10 to 10.

**Implicit.** Marching squares on 8-pixel cells of left - right, each crossing improved by Brent's method along the cell edge, saddle cells settled by the value in the middle. Then split any segment more than 0.35 pixels from the curve. Join segments into pieces. Leave out a cell where the value jumps, through infinity or not, rather than passing through zero (`|x|/x = 0` has no curve). One rule covers every place a whole cell cannot be trusted: cut the cell into four, and those again, down to half a pixel, wherever a side is crossed more than once, a corner has no value while the curve is near, or the value jumps. That is where a curve crosses itself, where two branches run close together (`x^2 y = 1` high up), at a sharp point (`y^2 = x^3`), beside an asymptote and at the edge of a domain. All of the curve that is in the window is then drawn to within a pixel, unbroken, and nothing is drawn where there is no curve.

There is one allowance of work for each drawing, whatever the equation, the window or the screen: at most 20,000 points, and few enough values worked out that the slowest drawing takes about 50 ms on an ordinary laptop, or a few times that, up to about 200 to 300 ms, where fine waves need smaller cells. Cells are cut level by level over the whole window, so that when the allowance runs out the drawing is less fine everywhere and not missing in one part. If the first grid alone would use it up, start with larger cells. A loop that falls between the corners of the first grid can be missed; `docs/later.md` says when.

**Fine waves.** Where sin, cos, tan, sec, cosec or cot repeats in less than 32 pixels across or up the screen, start with cells of 4 pixels, or 2, so that there are at least four to a wave, and allow twice the work. The length of a wave is worked out from how fast the angle inside the function changes, not from the values on the grid, which can be in step with the wave and show nothing. So as not to spend the work on empty parts, look at 16 places in each square of 32 pixels first, and at the corners the usual cells would have there if those 16 show nothing, and pass over a square whose values stay well away from 0. A region fills such a square in one piece. When the work is short, cut the cells the curve is known to cross first; keep work back only for lines there are to draw; and once they are drawn, go back at least once to the cells there was no work for. If the smaller cells do not fit the allowance, use the usual ones. Every other equation is drawn exactly as if this rule were not there.

**Regions** (`sampleRegion`) use the same grid: whole cells where the relation is true, and the true part of each cell the boundary crosses, joined into as few polygons as is easy. The interface draws the boundary solid for ≤ and ≥ and dashed for < and >.

## 2.7 Exact values (`recogniseExact`)

Whole numbers up to 1,000,000; and these, where k is a whole number from -3 to 5, not 0:

- p/q, with p up to 1000 and q up to 100;
- (p/q)√n and (p/q)π, with p up to 100, q up to 12, and n square-free up to 21;
- (p/q)e^k, (p/q)√e and (p/q)/√e, with p up to 32 and q up to 12;
- (p/q) ln n, with p up to 24, q up to 12, and n up to 20 and not a perfect power;
- ln(p/q), with p and q up to 12.

Every p/q is in its lowest terms. A value counts only if it is within 1e-12 (relative, or absolute below 1). Forms are tried in the order listed and the first wins. If a longer list ever makes an ordinary number look exact, shorten the list; never loosen the limit.

Written like this: `3/2`, `-7/12`, `2√3`, `√3/2`, `5√2/3`, `π/3`, `5π/6`, `1/e`, `e^2`, `3e^2`, `e^2/2`, `4/e^2`, `1/(2e)`, `√e`, `1/√e`, `ln 2`, `(ln 5)/2`, `ln(3/2)`.

If nothing fits, the result is null and the interface shows `≈` and 3 significant figures. The student can ask for more.

**A curve that is only getting close.** A computer cannot tell `tanh 30` from 1, so the interface must ask the curve, not the number. It writes `≈`, whatever `recogniseExact` says, when:

- the curve has **settled** on an end asymptote at the point traced (for a gradient: f' has settled on the asymptote's gradient), or at either limit of an area. Settled means within 1e-9 of it (relative, or absolute below 1) at x and also 1.37 and 3.91 further out on that side. The steps are uneven on purpose. A curve that only crosses its asymptote has not settled;
- a traced height or gradient comes back as 0, but `findZeros` has no zero of f (or f') there and the curve is not constant;
- the area of a region comes back as 0. A region is never exactly 0.

So the area under `sin x` from 0 to π is exactly 2, and the area under `1 - e^-x` from 0 to 30 is `≈ 29.0`.

**How it reads.** The same for text, MathML and speech:

- A minus sign goes in front of a fraction, not on its top: `-1/2x + 3` is written `-(1/2)x + 3`, and `x + (-2/3)x` is written `x - (2/3)x`. In MathML, `-1/x^2` is a minus sign and then the fraction.
- Two factors side by side with the same letter underneath get a times sign: `x × x`, `2x × x`, `x^2 × x^3`.
- A fraction with a top from 1 to 9 and a bottom from 2 to 10 is said in words: "one half times x", "x to the power two thirds". Other fractions keep "over".
- A number times one letter needs no spoken brackets after a function name or as a power: "sine of 2 x", "e to the power 2 x". Underneath a fraction it keeps them, because "1 over 2 x" sounds like half of x.

## 2.8 Areas

`areaUnderCurve`, for a curve with no domain of its own (the interface refuses limits outside a typed domain):

1. A limit that is not finite: refuse, `range-not-finite`, at null. Equal limits: zero, no regions.
2. Look at the trouble spots from the lower limit to the upper, both included. If `isComplete` is false: refuse, `not-accurate-enough`. The first with an asymptote: refuse, `asymptote-in-range`. The first stretch with no value: refuse, `undefined-in-range`, at the start of it. A single missing point (a hole) is ignored. If both kinds occur, report the one further left. The trouble spots come from `findTroubleSpots`, which has no limit, so nothing is missed on a long range. An asymptote that ends the curve (`ln x` at 0) counts as an asymptote, even though the area is finite: release 3 deals with those.
3. Cut at the trouble spots and at every root where the sign changes. Integrate each part by adaptive Gauss-Kronrod (7, 15) to 1e-12, with at most 2,000 halvings in all. Start with points crowding towards the ends of each part and towards every turning point and inflection, so that a narrow peak or a fast decay is not stepped over. If the error, rounding included, is still over 1e-7 of the total area when the halvings run out, refuse with `not-accurate-enough`, at null (`sin(1/x)` from 0 to 1).
4. Neighbouring parts on the same side join into one region.

If the limits run backwards, `integral` changes sign. `above`, `below`, `totalArea` and `regions` do not.

`areaBetweenCurves` is the same for first - second, but step 2 looks at both curves as well as at their difference, and reports what is furthest left. `1/x + 1` and `1/x` differ by 1 everywhere, but there is no area between them across x = 0. If a search for roots could not be finished, refuse with `not-accurate-enough`: above and below would be wrong. `runningTotal` works from left to right once, adding a small piece at a time, so it can be redrawn during a drag. `polarArea` is ½∫r² dθ, and it counts r < 0 as area too. `trapeziumRule` says `equal` when the estimate is within 1e-9 of the total area of the integral. Where the total area is 0 the curve is on the axis (`sin^2 x + cos^2 x - 1`), and the estimate is exactly 0 and `equal`. Where the curve has no value at the edge of a strip, the height is the one the curve comes to there, from inside the range: 0 for `√(5 - x^2)` at √5, which a computer puts just past the end of the curve, and 1 for `sin x/x` at 0. So there is an estimate wherever there is an area, unless the curve has no value at an edge and comes to different heights on its two sides, or its height there cannot be worked out accurately (`√x ln x` at 0). Then it is null, and the interface says that the height at that edge cannot be found.

## 2.9 Transformations and inverses

`applySteps`: each step acts on the graph **as it is now**. With F the current function, translate gives F(x - right) + up; stretch-x gives F(x/factor); and so on. So "right 4, then stretch by 2" and "stretch by 2, then right 4" are different, which is the point.

Factors and distances in words are written with `recogniseExact`. A decimal of at most 6 places that would be a fraction with a bottom over 12 is written as that decimal: 0.37, not 37/100. Anything else has 3 significant figures, with `≈` in front in the words. The same goes for numbers in a new equation or an inverse, except that there a number that is neither exact nor a short decimal is never rounded: the equation keeps the number itself, and an inverse that would need one is not given.

Numbers go into the new equation in exact form when `recogniseExact` finds one (`ExactValue.expr`), so a shift of π/6 reads `sin(x - π/6)`.

Notation for a stretch in x, factor p/q: `f(qx/p)`, leaving out a 1. So 1/2 is `f(2x)`, 3 is `f(x/3)`, 2/3 is `f(3x/2)`. A factor written as a decimal is `f(x/0.37)`, unless 1 over it is a whole number: 0.005 is `f(200x)`. A factor with no exact form is written as a decimal times x.

`oneToOnePieces`: cut at turning points, corners, jumps, holes and asymptotes, and at the edges of where f has values. A flat stretch is never one-to-one: leave it out. Then, from the left, join a stretch to the group before it if they take no y-value in common, not counting the point where they meet. So `1/x` and `2x + |x|` are one-to-one all in one, and `x^2` is not. `isOneToOne` says whether the whole curve on the range is: `x + |x|` has one piece, but it is not, because of its flat part. When the curve could not be searched in full (`sin(1000x)`) there are no pieces and `isComplete` is false. That is not the same as having no inverse, and the app must not say so.

`valuesOnStretch` gives the y-values as intervals, lowest first, joined where they meet. There is more than one where the values have a gap: `1/x` from -10 to 10 never takes a value between -0.1 and 0.1, so that is not in the domain of its inverse. There are none when the values cannot be told, as when a curve creeps towards a height too slowly to say what it is. Where the curve has settled on an end asymptote (2.7) by the end of the stretch, that end is the height of the asymptote, and it is not included. This holds only where the other end of the stretch is clear of that height (more than 1e-9 from it) and the curve neither crosses it on the way nor moves away from it again further out (`(x - 20)^2 e^(-x)` is 0 at 20, and rises a little after), or `1/x^2` from 100000 to 200000 would have no values at all: the values of `tanh x` from -20 to 20 are -1 to 1 without either end, although a computer works out `tanh 20` as 1. Two heights are the same only when they are within their own errors: `cosech(3x)` comes to 1.9e-13 on one side and -1.9e-13 on the other, and is one-to-one. Those errors include the rounding of x itself, which is the steepness there times what x is rounded by: `tan x` from 0 to π is 0 at both ends, although a computer, which cannot hold π exactly, gives -1.2e-16 at one. The edge of where f has values is often a number a computer cannot hold, so its own value there cannot be trusted: just outside √5 there is none, and just inside, `√(5 - x^2)` comes to 2e-8. The height at such an edge is the one the curve comes to, given exactly, and it is taken when f has a value at the true edge, as a root or an inverse sine does: the values of `√(5 - x^2)` are 0 to √5 with both ends, on pieces that hold ±√5. It is not taken when f has none there, as with `x ln x` at 0. A small height that is really there, such as the end of `√(5 - x^2)` at 2.236, is never called 0.

The range it is given is the part on screen, so the app says "on the part shown", never "everywhere".

`findInverseFormula`, for the chosen stretch, in this order:

1. **x appears once.** Undo the steps from the outside in. Some steps have more than one answer when undone: an even power, a modulus and cosh have two (+ and -); sin has sin^-1 and π - sin^-1, cos has ± cos^-1, tan has tan^-1, each plus whole turns (half turns for tan) from -2 to 2. Try them all.
2. **(ax + b)/(cx + d)** with ad ≠ bc: the inverse is (b - dx)/(cx - a), written with a positive leading term in the denominator.
3. **ax^2 + bx + c**: complete the square, with + and - as two answers.
4. **Check every candidate** at about 40 places on every rising or falling part of the stretch: putting f(x) into it must give x back, to 1e-9 and what rounding in f(x) alone could make of it (`tanh x` is so flat near 10 that rounding moves x by 1e-8). On a stretch narrower than 1 the 1e-9 is a share of its width. Return the first that passes. If none does, return null.

If null, the graph of the inverse is still drawn, by swapping x and y, and the app says "I can't give a formula for this inverse". (It does not say there isn't one.)

The machine lists the steps from the inside out. It is given only when every step has one answer when undone. Words:

| Step | does | undoneBy |
|---|---|---|
| u + 3, u - 3 | add 3; subtract 3 | subtract 3; add 3 |
| 2u, u/2 | multiply by 2; divide by 2 | divide by 2; multiply by 2 |
| -u | change the sign | change the sign |
| 5 - u | subtract from 5 | subtract from 5 |
| 3/u | divide 3 by it | divide 3 by it |
| u^3, ∛u | cube; cube root | cube root; cube |
| u^5 | raise to the power 5 | take the 5th root |
| √u | square root | square |
| e^u, 2^u | e to the power of it; 2 to the power of it | ln; log to base 2 |
| ln u, log u | ln; log to base 10 | e to the power of it; 10 to the power of it |
| any other function | its name: sin, sinh | sin^-1, sinh^-1, and the other way round |

A step with two answers that is still in the middle of a stretch (`x^2` for x ≥ 0) counts as two, so it gives a formula but no machine. sin, cos and tan count as one when the stretch is inside the usual one for the inverse. sec, cosec and cot give a formula but no machine. A negative whole power -n is undone by "nth root of 1 over it" (`square root` and `cube root` for 2 and 3), and -1 by "raise to the power -1".

## 2.10 Axes

Marks go up in 1, 2 or 5 times a power of 10. In π: π/12, π/6, π/4, π/2, π, 2π, 5π, 10π and so on (not π/3, which clashes with quarter marks). In degrees: 1, 5, 15, 30, 45, 90, 180, 360, then 2, 5, 10, 20, 50 and so on times 360. Below the smallest of these, use decimals. Pick the smallest step whose marks are at least the given distance apart. The visible width stays between 1e-6 and 1e7. It is also never less than 1e-9 of the size of the furthest edge from 0, because a computer's numbers run out of digits there and marks and curves would be wrong. Zooming stops at these limits, and never moves the opposite way to the one asked for: a window already past a limit stays as it is. `axisTicks` must be safe for any window at all: when the marks could not be told apart exactly, it returns none.

**Fit** (`fitWindow`): the interface passes the feature points, and a least width of 10, or 20 if there are no features. Points further than 1e6 from 0 in either direction are left out, or one far-off point would squash everything else flat. For trig it passes the ends of the range in E9 as points too. `window -5 to 5` sets x, and y comes from `fitWindow` with only the features in that range.
