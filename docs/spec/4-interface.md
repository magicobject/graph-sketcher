# Spec 4: the interface

Pictures: [desktop](../mockups/desktop.png); on a phone, [typing](../mockups/phone-typing.png), [area](../mockups/phone-area.png) and [transform](../mockups/phone-transform.png). They show arrangement and feel, not final wording.

## 4.1 Layout

**Wide (900 pixels and up).** Left: a panel 340 pixels wide with, from the top, the level button ("Level: A-level"), the entry box, the list of curves with "Add a curve", the five tool tabs, and the tool in use. Right: the graph, filling everything else. On the graph, bottom right: zoom in, zoom out, Fit, Sketch style. Top right: Undo, Redo, and a Menu with Share, Print and a link to the courses.

**The way to the courses.** The last thing in the Menu, and a line at the end of Help, is a link, "Free maths courses (new tab)", to `https://mathscourses.uk/courses/`. It opens in a new tab, so the graph is not lost, and passes on nothing about the graph (`rel="noopener noreferrer"`). The page shown when JavaScript is off has the same link. These are the only links out of the app, and the app still asks no other site for anything by itself.

**Narrow (under 900).** The graph is at the top, with Undo, Fit and Sketch style on it, and a Menu (Redo, Zoom in, Zoom out, Level, Share, Print and a link to the courses). Under it is a sheet with three heights:

- **Peek** (about 200 pixels): a button that looks like a box, showing the equation or "Type an equation"; the tool tabs; and the main result of the tool. For Area that is the four numbers, in a 2 by 2 grid.
- **Half:** all of the tool's controls, scrolling inside the sheet. The list of curves is here, in Explore.
- **Full:** the same, taller. Only at this height may the sheet cover the graph.

**Opening with a slider.** When the page opens at an address whose curves have a slider, the sheet starts at Half with the first slider in view, whole, with its name, value and track: a lesson that says "change k" must show k. The graph is above it as usual at Half. The same goes for a phone on its side. This happens once, when the page opens. With no slider the sheet starts at Peek as before.

Tapping the equation gives the **typing** arrangement: a strip of graph, the box, and the keypad. The tabs are hidden until Done.

The sheet moves by dragging its header only; its contents scroll. In the wide layout the panel keeps its place when the page is redrawn. Tapping the grab bar (a button named "Panel size") goes to the next height. When the graph changes size, its scale and centre stay the same.

In landscape on a phone (under 500 pixels high) the sheet is on the left, 320 pixels wide, and the keypad takes its place while typing.

Everything works at 320 pixels wide and at 400% zoom. If the five tabs do not fit, they wrap onto two rows. They are always at least 44 pixels high and always use the same names.

## 4.2 First visit

Not an empty page. There is a graph already there, one line of help ("Type an equation, or drag the curve"), and under the box a plain choice, **GCSE | A-level | Further**, with six examples to tap for that level. Nothing pops up. There is no tour. While the box still holds the first graph or an example just tapped, going into the box selects it all, so typing replaces it. The choice stays until a curve is changed; after that the level is on its button.

The first graph is `y = 2x + 1` at GCSE, `y = x^2 - 4` at A-level and `r = 1 + cos θ` at Further. A-level is chosen until the student changes it.

## 4.3 Keypad

Opens with the entry box on a touch screen; optional elsewhere. The phone's own keyboard stays closed (`inputmode="none"`), with a key to swap to it. Commands such as `area 0 to 3` need the phone's keyboard; everything they do also has a button.

Three pages of keys, changed by keys at the bottom left. Between them they can type everything in spec 1.

- **123:** digits, `.`, `x`, `y`, `(`, `)`, `+`, `-`, `/`, power, `x²`, `√`, `π`, `=`; and a row that follows the level, with `×` beside delete at every level. GCSE: sin, cos, tan, `x³`, `1/x`, `×`. A-level: sin, cos, tan, `e`, ln, `×`. Further: sin, cos, tan, `r`, `θ`, `×`.
- **f(x):** every function, in groups: trig, inverse trig, hyperbolic, inverse hyperbolic, logs and roots.
- **abc:** the slider letters, `t`, `r`, `θ`, `e`, `f(`, `g(`, `'`, comma, `<`, `>`, `≤`, `≥`, `for`.

On every page: delete, left, right, and **Done**, which closes the keypad. At most five rows, so the keypad is at most 260 pixels high. Every key is at least 44 pixels high and, at 320 pixels wide, at least 40 wide; it has a spoken name, and puts in text the parser understands. Function keys put in both brackets with the cursor between them. Pressing `)` (or the closing `|`) just before one that a function key put in steps over it, as a calculator would have it closed. A power key straight after a trig or hyperbolic name puts the power on the name, as sin²x is written: `sin` then `x²` gives `sin^2()` with the cursor between the brackets. For sin(x²), press `sin`, `x`, `x²`. No key ever changes the letters of a function name that is already there, except delete. While typing, the box and the keys stay where they are when a message or an offer comes or goes, on every screen with the height for it.

**Mending a name.** A name spelled with the letter keys can be mended in the middle. Where the letters on both sides of the cursor together make exactly one name that could be spelled from the start and a bracket follows it, no space is put between them: `ep(x)` with x put in after the e gives `exp(x)`. The same goes for `theta`, which needs no bracket. Where what follows the cursor is already a whole name, it is left alone: `x` before `sin(x)` is still x × sin x. Letters before the cursor that already end in a whole name are left alone too: with `tan` there, an `h` does not make `tanh(x)`. (A last letter that completes a longer name does mend it: `ta` before `h(x)`, then `n`, gives `tanh(x)`, until the next key parts it.) Delete does the same when what it takes out is a letter or a space: `exqp(x)` with the q taken out gives `exp(x)`. Taking out a sign never makes a name: `ex+p(x)` without the plus is still a product.

Mending is a guess, so the next key can undo it. If the key straight after a mend types something, the letters are parted again with a space and the key does what it would have done (delete and the arrows leave the name as it is): `e`, `x`, `+` before `p(x)` gives `ex+ p(x)`, and `t`, `a`, `n`, `(` before `n(x)` gives `tan( n(x)`. No key is ever dead because of a mend. "Straight after" means the very next thing done: Done, leaving the box, moving the cursor, or any change to the box that the keypad did not make, and the name is then like any other, which no key but delete can break.

While typing, the line under the box shows the equation as it was read, properly set out, where the screen is at least 680 pixels high. A mistake takes its place. When Done brings a new slider, the panel shows it at once.

## 4.4 Look

It matches the course site: navy `#0f2440`, paper `#f8f5ee`, gold accents, Source Sans 3 (copied in, not fetched), white behind the graph. Light only in releases 1 and 2.

Curves, in order. Contrast with white is at least 5.9 for each, and the line style is different too:

| | Colour | Line |
|---|---|---|
| 1 | `#1a5bb0` blue | solid |
| 2 | `#a14400` orange | long dashes |
| 3 | `#6a3aa2` purple | dash and dot |
| 4 | `#1c7338` green | dots |
| 5 | `#ad1f5c` pink | long dash, two dots |
| 6 | `#7a5800` brown | short dashes |

Curves are 3 pixels thick. Because dashes also mean asymptote, asymptotes are thin (1.5 pixels), grey `#4a5568` and always labelled. While a tool is in use, the selected curve is solid whatever its number.

The edge of a region is the exception, because in an exam the line style is the answer: solid for `≤` and `≥`, long dashes for `<` and `>`, whatever its number, on the graph, in the list and in print.

| Other things drawn | Look |
|---|---|
| Original curve, in Transform | `#6b7a90` (4.4 on white), 2 pixels, label "original" |
| Derived graph (gradient, running total) | `#0a6a6a` teal (6.4 on white), 2.5 pixels, long dashes, always labelled. Kept for this alone |
| Area above | `#1a5bb0` at 20%, plain |
| Area below | `#a14400` at 20%, with diagonal stripes at 70% |
| Labels on shading | on a solid white plate with a thin edge, ink `#1b2430` |
| Handles | navy circle 28 pixels across with a left-right arrow in it, white edge, and a tag. A solid thin line joins a limit to the curve |

Gold is decoration only: at 2.6 on white it never carries words or the edge of a control.

## 4.5 Moving about

| | Mouse | Touch | Keyboard (graph focused) |
|---|---|---|---|
| Move the view | drag | one finger | arrows |
| Zoom | wheel, at the pointer | pinch | `+`, `-` |
| Fit | double-click | double-tap | `0` |
| Move a handle | drag | drag | Tab to it, arrows; Shift for big steps |

**What a touch means, in order:**

1. Two fingers: always a pinch. If one finger was already dragging something, that drag is cancelled and undone.
2. Within 22 pixels of a handle or the trace dot: that handle. If two are that close, the nearer one; if they are level, the one last used, or the right-hand one if neither has been.
3. A tap on a label or a dot: what it is.
4. A tap within 12 pixels of a curve: select it and, in Explore, put the trace dot there.
5. A drag starting within 12 pixels of the **selected** curve, in Explore or Transform, after 8 pixels of movement: translate it. In Explore this opens Transform, with "You moved the curve" and an Undo button until the next action. In the other tools it moves the view.
6. Anything else: move the view. Double-tap to fit works only on empty graph.

While a handle is dragged, its value is shown in a bubble above the finger. A handle off the edge of the screen is shown as an arrow at that edge; tapping the arrow brings it back into view. The page itself never scrolls when the graph is being moved.

## 4.6 Accessibility

- **X1** Zero axe-core violations in every tool, with the sheet open and closed, at 320 pixels and desktop.
- **X2** Everything works by keyboard alone, in a sensible order, with a focus ring that can be seen.
- **X3** The graph is a labelled picture with a text version: "Graph of y equals x squared minus 4. Crosses the x-axis at -2 and 2. Minimum point (0, -4)." With a tool in use, it adds the result: "Area from 0 to 2π: above 2, below 2, integral 0, total area 4." The facts are also in a table that anyone can open.
- **X4** Changes are announced politely, and briefly ("Graph of y equals sin x. 5 roots, 5 turning points.": the full version is the picture's name), only once a drag has stopped for half a second.
- **X5** Handles are sliders to a screen reader: name, value, range. "Right limit, 3". Drawn sliders are unreliable with phone screen readers, so every handle also has a labelled number box in the panel: both limits, the point on the curve, h.
- **X10** Focus goes: box, curves, tabs, tool, graph, view buttons. Remove buttons say what they remove: "Remove y = sin x".
- **X6** Colour is never the only signal.
- **X7** With reduced motion, nothing animates by itself. Play buttons still work, in steps.
- **X8** Text can be made 200% bigger with nothing lost.
- **X9** Equations are MathML, with `toSpokenText` as the label.

## 4.7 Words

Short sentences. Say what happened, then what to do. No jokes in error messages, no exclamation marks, no "Oops". Exam terms, with a plain meaning the first time ("asymptote: a line the curve gets closer and closer to").

## 4.8 Speed

- From a drag to the picture on screen: 16 milliseconds with 3 curves on an ordinary laptop, 33 on a mid-range phone.
- Features may follow up to 100 milliseconds later. Labels then fade in. They are not recalculated during a drag of the view, only when it ends. The area numbers must keep up with the drag.
- The whole app, compressed: at most 120 KB, fonts apart. Ready to use in 1 second on a good connection.
