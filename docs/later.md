# Kept for later

Small things found in reviews that did not hold up a merge. Take one out when it is done.

- **Parser: a wrong graph for a moment while typing.** `|x + 1||-x + 2`, before its last bar is typed, is read as one modulus inside another. It corrects itself when the last bar goes in. Using rule 2 of spec 1.4 only when every modulus is closed might fix it, but `|a|x| - b` without its last bar relies on that rule today.
- **Parser: `√--x`** is refused as "Something is missing here."
- **Gradient far out:** the derivative of `e^x/(1 + e^x)` has no value beyond about x = 355, though the curve does, because the quotient rule squares the denominator. Nobody will see it unless they zoom out that far.
- **Hearing a root of a fraction:** `√(1/2)x` is spoken "square root of one half times x", which sounds like the root of half x. It needs spoken brackets, as `(√2)x` already has (`asFactor` in `src/core/format-layout.ts`).
- **Hearing a negative power:** `e^(-2x)` still says "open bracket" and "close bracket". Shorter wording must first be checked for clashes.
- **A slider or π underneath:** the gradient of `1/(ax)` is written `-a/(ax)^2`. It is correct, but `-1/(ax^2)` would be nicer, as already done for numbers.
- **0^0 as a height.** `x^x`, and `a^x` with a = 0, are given the y-intercept 1, because 0^0 counts as 1 (it must for `x^0`). True for neither curve, and rare.
- **Roots 0.05 apart or closer, each repeated two or three times, in an expanded polynomial.** The curve dips by about 1e-14 between them, which the arithmetic cannot see, so a root can be lost, misplaced, or shown as a touch.
- **`1/ln|x|`** has a hole at 0 that is not shown. The curve gets there too slowly to be sure of it.
- **An end asymptote of a very long expression**, with about eight added terms that each break somewhere, can be lost or false. For `|sin x|/x + 1/(x - 1) + ... + 1/(x - 7)` y = 0 is shown on the left only. The search for breaks is cut short when there are more than 8 things to search. Treating an end as "cannot tell" when that search was incomplete and found nothing for one of them should cure it.
- **A slanted line plus a growth curve** can lose an end asymptote with nothing said. `x + e^(0.6x)/(4e^(0.6x) + 3)` should also have y = x + 0.25 on the right, `x + 7e^(0.5x)/(60e^(0.5x) + 2)` y = x + 7/60 on the right, and `x + sinh(0.4x)/(50cosh(0.4x))` y = x - 0.02 on the left and y = x + 0.02 on the right. Rare: 14 of 2,880 tried. In `quotientReader`, a number divided by one too large to hold is read as 0 with a wide error, and that reading still helps to find the slope. A trial fix that worked: when the error is above 1e-12, return `AFTER_TOO_LARGE` instead. Add these three as tests, which would also catch an error set too small.
- **Ends too large or small to hold:** `e^(1/tan x)` on 0 to π says 0 is one of its values, and the piece of `1/(1 + e^(100x))` on ±10 leaves out 10.
- **`x + 0^(x^2)`** has one odd value, at 0, that nothing looks for, so it is wrongly called one-to-one. Nobody is likely to type it.
- **Inverses where x is written twice**, such as `e^x/(1 + e^x)`, `x^2/(x^2 + 1)`, `x√x` and `(e^x - e^-x)/2`: a student can find these by hand, and the app says it can't give a formula.
- **Curves that say "can't tell" for their values or pieces:** those that creep, such as `1/ln x`, `(x - 1)/ln x`, `e^(1/ln x)`, `log_x 2` and `tan^-1(ln x)` on a range that reaches 0; and, in degrees only, `sec x + tan x`, `cosec x + cot x` and `ln(sec x + tan x)`, which radians does answer.
- **Quadratics with an awkward completed square**, such as `x^2 + x/7` and `0.3x^2 + 0.7x`, get no inverse formula. The exact fraction (49/120, say) is already worked out and could be written.
- **Finding the pieces of a curve with many breaks is slow:** about 60 ms for `tan x`.
- **Inverse formulas far out:** the formula for `tanh(2x)` can vanish when zoomed out beyond about 120, because too few places are left where the curve is not flat.
- **Areas under steep curves of the `1/(1 + e^(-10x))` kind** are refused over a wide range such as -100 to 100, because `e^1000` is too large to hold. For a range wholly out there, such as `e^x` from 720 to 800, the reason given is that the curve has no value, which is not true: it should say the area could not be found accurately.
- **No trapezium rule estimate for `√x ln x` from 0**, though its area is given: the curve comes to 0 too slowly for its height there to be sure. `(4 - x^2)^0.1` at 2 is the same.
- **An area over a range narrower than about 1e-12** is given as 0.
- **Very narrow peaks**, about 1/10,000 of the range wide, are sometimes left out of an area (8 of 276 tried, at most 0.03% of the total).
- **Areas of very long expressions** can take over a second (twenty moduli added together), too slow for a drag.
- **Implicit curves that only touch zero**, such as `(x - y)^2 = 0`, are not drawn. Marching squares sees only a change of sign.
- **A corner very close to an asymptote** can be cut off: `|x - 0.05|/x` stops 2 pixels short of its corner.
- **A very narrow spike added to another curve**, such as `e^(-(x - 1)^2/0.00001) + 1/x`, loses some of its top.
- **`y = √(sin x)` seen from far out** (past ±400 on a phone) is left blank at the sides, because its breaks are too many to follow. The interface should say so.
- **Two lines that cross at about 3 degrees**, written as one equation such as `(y - x)(y - 1.1x) = 0`, have gaps under a pixel and a tiny spur beside the crossing.
- **To do before Release 1: loops missing from fine waves.** Where an implicit curve or region repeats every 15 pixels or less, whole loops can be left out, and the gaps look real. `y^2 = sin(10x)` on a phone (390 by 676, x from -10 to 10) shows 26 loops, not 32. They fall between the corners of the first 8 pixel grid. Starting with 4 pixel cells finds them, but doubles the time for a circle and joins the branches of `x y = 0.001` across x = 0. Using the finer grid only when little of the allowance has been used may be better. Test: count the loops.
- **Implicit curves too fine for the allowance of work**, such as `sin(8x) = cos(8y)` at 800 pixels, can be up to 6 pixels out, and further out still can show rings where there are crossing lines.
- **Drawing tests to add:** faults that these would catch pass today. A saddle joined the wrong way (`sin(x^2 + y^2) = 0`), work given to the first cells instead of evenly, and pieces dropped before points are thinned.
- **Implicit curves in very stretched windows:** `x/y + y/x = 3` has a gap at the origin, and `(x^2 + y^2)^3 = 4x^2 y^2` can be up to 6 pixels out.
- **`cutIntoCells`** in `src/core/sample-cells.ts` is about 85 lines and should be split.
- **`tan x = y^2`** takes about 50 ms to draw, too slow for a smooth drag on a phone.
- **`x + sin x/x`** is not given the asymptote y = x.
- **Windows and a project folder with unusual letters:** if the project's own folder path has letters outside the computer's code page (such as Łódź), `rundll32` opens nothing, and `sketch` cannot tell, so it reports no error. Use `--print` and open the address by hand until this is fixed.
