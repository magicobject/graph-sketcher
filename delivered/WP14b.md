# WP14b The keypad fixes before Release 1 (delivered)

**Built.** The keypad items that were in `docs/later.md`, apart from trying real phones.

## Decisions

- A power key after a value that already ends in a power brackets the whole of it: `(x^2)^2`. So `2^3^x` is typed with the keys as `2^(3^x)`, which means the same.
- A power key straight after a trig or hyperbolic name, or inside the empty brackets its key put in, goes on the name: `sin^2()`. An inverse is left alone. After `sin^3`, what is typed next goes into the brackets unless it is a figure.
- So the sine key then \u00b2 no longer types sin(x\u00b2). For that: sine, x, \u00b2.
- Where something round the keys scrolls, a finger types as it lifts, or as a second finger lands. A scroll types nothing.
- The set-out line shows from 680 px high, and not in the wide layout, which lists the curve already.
- On a phone on its side the Menu has two columns.
- Help still offers the single-key shortcuts box on a touch screen: spec 3, C1 says they can be turned off in that list, and two tests check it.

## Tests changed

- The spec 1 typing test types `2^3^x` with brackets.
- `phone.spec.ts`, journeys 9 and 10: pressing \u00b2 twice now gives `(x^2)^2`.
- `fixes-look.spec.ts`, the Help test: the new wording of the rows that name keys.
- The exhaustive key test's idea of the plain meaning now takes in a power after a power and a power after a trig name.

## Worries

- Not tried on a real phone.
- Where keys type as they lift, two fingers laid on the keys to scroll or pinch would type the first key.
