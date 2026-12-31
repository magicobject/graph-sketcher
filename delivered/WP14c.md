# WP14c Letters beside function names on the maths keys (delivered)

**Built.** The three keypad items that were at the end of `docs/later.md`.

## Decisions

- A letter typed with the keys gets a space where it would otherwise change a name that is already complete, asked of the parser's own reading of the letters: `a` before `sin(x)` or `exp(x)` gives `a sin(x)`, `a exp(x)`; `h` after a bare `sin` gives `sin h`.
- The names whose letters are all on the keys are spelled with them as before: `exp`, `theta`, `tan`, `tanh`, `atan`, `atanh`, `arctan`, `arctanh`, `artanh`, `cbrt`. Letters already after the cursor are not spelled into one: `e`, `x` typed before a `p` slider gives `ex p`, and `p` typed after that `ex` still finishes `exp`.
- A letter or sign that would go into a name, or between an f or g and its bracket, types nothing.
- A letter typed in front of what a bare function is of goes into it: `sin x` gives `sin ax`, with the cursor on either side of the space. Nothing is typed straight before a bracket or a modulus, before a sign or another name, in front of what a root takes, or before a figure with a bracket after it.
- Delete leaves a space where what was on either side would run together, as when the `*` of `a*sin(x)` goes. A space that is keeping them apart stays, and the cursor goes back past it. Delete within a name changes it, as before.
- A power that needs brackets inside a function written without them brackets all the function is of: `sin ax^2` then x squared gives `sin (a(x^2)^2)`. A bracketed power or a root may be part of it. A root without brackets takes one thing only. Where a figure, a power or a root is followed by a bracket the end cannot be told, and the key does nothing.
- `sin`, x to the n, x squared gives `sin^2()`.

## Tests changed

- `keypad.test.ts`: none of the expectations from before this package.

## Worries

- A figure typed straight after `sin^-1` before its bracket is filled still makes a power of it: that is how `sin^-12` is typed.
- An `h` typed between a `tan(x)` already there and its bracket does nothing, so `tanh` is typed before its bracket, or with the hyperbolic key.
- A key that types nothing says nothing.
- A second finger on a page key or on Done gives no click while the first is down, so that tap is lost.
- Typing on a phone's own or a real keyboard is not touched.
- Nothing has been tried on a real phone.
