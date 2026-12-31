# WP14c Letters beside function names on the maths keys (delivered)

**Built.** The three keypad items that were at the end of `docs/later.md`.

## Decisions

- A letter typed with the keys gets a space where it would otherwise join a name, asked of the parser's own reading of the letters: `a` before `sin(x)` gives `a sin(x)`; `e`, `x`, `p` gives `ex p`.
- A letter or sign that would go into a name, or between an f or g and its bracket, types nothing.
- Delete leaves a space where what was on either side would run together, as when the `*` of `a*sin(x)` goes. A space that is keeping them apart stays, and the cursor goes back past it. Delete within a name changes it, as before.
- A power that needs brackets inside a function written without them brackets all the function is of: `sin ax^2` then x squared gives `sin (a(x^2)^2)`. Where a figure is followed by a bracket the end cannot be told, and the key does nothing.
- `sin`, x to the n, x squared gives `sin^2()`.

## Tests changed

- `keypad.test.ts`: none of the earlier expectations.

## Worries

- A figure typed straight after `sin^-1` before its bracket is filled still makes a power of it: that is how `sin^-12` is typed.
- A letter typed between `sin` and its bracket gives `sin h(x)`, which reads as sin(h) times x.
- A key that types nothing says nothing.
- A second finger on a page key or on Done gives no click while the first is down, so that tap is lost.
- Typing on a phone's own or a real keyboard is not touched.
- Nothing has been tried on a real phone.
