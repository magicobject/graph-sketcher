# Kept for later

Small things found in reviews that did not hold up a merge. Take one out when it is done.

- **Parser: a wrong graph for a moment while typing.** `|x + 1||-x + 2`, before its last bar is typed, is read as one modulus inside another. It corrects itself when the last bar goes in. Using rule 2 of spec 1.4 only when every modulus is closed might fix it, but `|a|x| - b` without its last bar relies on that rule today.
- **Parser: `√--x`** is refused as "Something is missing here."
- **Gradient far out:** the derivative of `e^x/(1 + e^x)` has no value beyond about x = 355, though the curve does, because the quotient rule squares the denominator. Nobody will see it unless they zoom out that far.
- **Hearing a root of a fraction:** `√(1/2)x` is spoken "square root of one half times x", which sounds like the root of half x. It needs spoken brackets, as `(√2)x` already has (`asFactor` in `src/core/format-layout.ts`).
- **Hearing a negative power:** `e^(-2x)` still says "open bracket" and "close bracket". Shorter wording must first be checked for clashes.
- **A slider or π underneath:** the gradient of `1/(ax)` is written `-a/(ax)^2`. It is correct, but `-1/(ax^2)` would be nicer, as already done for numbers.
- **0^0 as a height.** `x^x`, and `a^x` with a = 0, are given the y-intercept 1, because 0^0 counts as 1 (it must for `x^0`). True for neither curve, and rare.
- **Roots 0.01 or 0.02 apart, each repeated two or three times, in an expanded polynomial.** The curve dips by about 1e-14 between them, which the arithmetic cannot see, so two crossings can be shown as one touch.
- **`x + sin x/x`** is not given the asymptote y = x.
