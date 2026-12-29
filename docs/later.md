# Kept for later

Small things found in reviews that did not hold up a merge. Take one out when it is done.

- **Parser: a wrong graph for a moment while typing.** `|x + 1||-x + 2`, before its last bar is typed, is read as one modulus inside another. It corrects itself when the last bar goes in. Using rule 2 of spec 1.4 only when every modulus is closed might fix it, but `|a|x| - b` without its last bar relies on that rule today.
- **Parser: `√--x`** is refused as "Something is missing here."
- **Gradient far out:** the derivative of `e^x/(1 + e^x)` has no value beyond about x = 355, though the curve does, because the quotient rule squares the denominator. Nobody will see it unless they zoom out that far.
- **Hearing a root of a fraction:** `√(1/2)x` is spoken "square root of one half times x", which sounds like the root of half x. It needs spoken brackets, as `(√2)x` already has (`asFactor` in `src/core/format-layout.ts`).
- **Hearing a negative power:** `e^(-2x)` still says "open bracket" and "close bracket". Shorter wording must first be checked for clashes.
- **A slider or π underneath:** the gradient of `1/(ax)` is written `-a/(ax)^2`. It is correct, but `-1/(ax^2)` would be nicer, as already done for numbers.
- **Windows and a project folder with unusual letters:** if the project's own folder path has letters outside the computer's code page (such as Łódź), `rundll32` opens nothing, and `sketch` cannot tell, so it reports no error. Use `--print` and open the address by hand until this is fixed.
