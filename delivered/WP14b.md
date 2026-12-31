# WP14b The keypad fixes before Release 1 (delivered)

**Built.** The keypad items that were in `docs/later.md`, apart from trying real phones.

## Decisions

- A power key after a value that already ends in a power brackets the whole of it: `(x^2)^2`. So `2^3^x` is typed with the keys as `2^(3^x)`, which means the same.
- A power key straight after a trig or hyperbolic name, or inside the empty brackets its key put in, goes on the name: `sin^2()`. An inverse is left alone. Once the power is a finished number, letter or bracket, what is typed next goes into the brackets; a figure straight after a figure stays in the power.
- So the sine key then ² no longer types sin(x²). For that: sine, x, ².
- Where something round the keys scrolls, fingers type as they lift, in the order they landed. A scroll or a pinch types nothing.
- The set-out line shows from 680 px high, and not in the wide layout, which lists the curve already.
- On a phone on its side the Menu has two columns.
- Help still offers the single-key shortcuts box on a touch screen: spec 3, C1 says they can be turned off in that list, and two tests check it.

## Round two of the review

- No key that builds something takes hold of a function's name or a part of it; with nowhere to put its work it does nothing. An inverse's "^-1" counts as part of the name.
- A power typed bare after a name stays inside it: `sin x^2` then ² gives `sin ((x^2)^2)`.
- Delete takes a power off a name before it takes the name.
- The keys and the box stay put for a message or an offer: a wide screen from 500 px high keeps room under the box; a phone on its side, and a wide screen lower than 500 px, shows the message over the graph.
- Help on touch says how sin²x is typed.

## Tests changed

- `keypad.test.ts`: `y=sin^2(_)` then delete now gives `y=sin(_)`, not `y=_`.
- `keypad.test.ts`: the exhaustive meaning test now fails a result that cannot be read, with two cases listed (f( or g( round a y before "=", and a selection that takes "or x>" out of "for x>1").
- `keypad.test.ts`: the random typing presses right into the brackets before a figure that follows a typed power.

- The spec 1 typing test types `2^3^x` with brackets.
- `phone.spec.ts`, journeys 9 and 10: pressing ² twice now gives `(x^2)^2`.
- `fixes-look.spec.ts`, the Help test: the new wording of the rows that name keys.
- The exhaustive key test's idea of the plain meaning now takes in a power after a power and a power after a trig name.

## Worries

- Not tried on a real phone.
- On a phone on its side the message covers part of the graph while it shows.
- A function key in a place where it would do harm (between f and its bracket, or inside a name) does nothing and says nothing.
- With the cursor between a bare power and the next, as `sin x_^2`, the ² key does nothing.
- Pinch and slide-off are tried with the browser's imitation of touch only.
