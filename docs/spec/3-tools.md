# Spec 3: the tools

Five tools. One is in use at a time, on the **selected** curve. Codes like `T3` are acceptance criteria: each has a browser test with the same code.

Everywhere: numbers are exact when `recogniseExact` finds a form, otherwise `≈` and 3 significant figures. A number that is a decimal of at most 2 places, and would otherwise be a fraction with a bottom over 12, is shown as that decimal, without `≈`: 0.37, not 37/100. A number the student typed as a decimal, such as the end of a domain or an x to trace at, is shown as they typed it: 1.2345, and 1.3 rather than 13/10. Spec 2.7 says when a curve that is only getting close must show `≈`. Every drag can also be done with the arrow keys and by typing a number.

**Which tools work on what.** A tool that does not work is greyed out, and choosing it says why in one line.

| Curve | Explore | Transform | Inverse | Gradient | Area |
|---|---|---|---|---|---|
| `y = ...` | yes | yes | yes | yes | yes |
| `r = ...` | yes, no key features | no | no | no | yes (P4) |
| `x = ...`, parametric, any other equation, region, point, `θ = ...` | drawn and labelled with its equation; no key features | no | no | no | no |

In release 1 only Explore exists. The other tabs are not shown, and the commands for them say "This is coming soon".

## 1. Explore (E)

- **E1** Typing a curve draws it as it is typed. There is no "draw" button.
- **E2** The equation is shown back set out as proper maths, next to what was typed.
- **E3** A "Did you mean" offer appears under the box. One tap uses it.
- **E4** A mistake is explained in words by the box, the part at fault is marked, and the last good graph stays.
- **E5** Each key feature has a dot or a dashed line, and a label. On the selected curve the label says what it is, where there is room: "min (2, -1)". Tapping a label or dot says it in full: "Minimum point (2, -1)".
- **E6** The box edits the **selected** curve. "Add a curve" starts an empty one and selects it. Tapping a curve, or its row in the list, selects it; the selected row has a tick and a thick edge. Up to 6 curves, each with its own colour **and** its own line style. Where two `y = ...` curves meet, the points are marked. Other kinds are not marked in releases 1 and 2. Every feature of the selected curve is labelled. The other curves keep their dots, without labels, except where they meet another curve; tapping a dot still says what it is. A place that belongs to two curves is labelled once. Text and table name the curves that meet, and never leave out a meeting because something else is marked there.
- **E7** A letter such as `a` makes a slider appear, from -5 to 5, with its ends editable. A play button moves it. Until a slider has been moved, played or given a typed value since the page was opened, a line under the sliders says what they are for: "c can be any number. Drag the slider to change it." With more than one: "a, b and c can be any numbers. Drag a slider to change one." When it goes, its space stays until the sliders themselves change, so that nothing moves under a finger or a mouse.
- **E7a** **A slider's ends and step.** Each slider has two ends, -5 and 5 unless they are changed, and may have a step. They are part of the graph: they are in the address, Share keeps them, Undo and Redo cover a change to an end, and `clear` puts them back. Only a link can give a step; the ends can be changed in a link or on the screen.
  - Ends are from -1e6 to 1e6, the left below the right, and no closer together than a millionth of the larger of 1 and the size of the further end. Ends typed on the screen that break this are put back as they were.
  - With no step, the slider moves by a short number, about a hundredth of its length, as it always has.
  - With a step, the slider stops only at the left end, one step on, two steps on and so on. The right end is a stop only if the steps land on it. Dragging, the arrow keys and Play all keep to the stops. A step is above 0, no longer than the slider, and gives at most 1000 steps.
  - Changing an end on the screen keeps the step if it still fits these limits, otherwise the step is dropped.
  - The value box takes any number, as before, on a stop or not, and inside the ends or not. So does a value in a link. A value outside the ends stretches the track to reach it, and the two end boxes still show the ends; a value between stops shows the thumb at the nearest one. The next drag, arrow key or Play goes to a stop.
  - Play takes about 6 seconds from end to end, but never changes faster than every 60 ms nor slower than every 800 ms: n from 1 to 8 in ones moves every 0.8 seconds. With many steps it may pass over some, but it never rests between stops. With reduced motion it changes every 800 ms, in at most 10 moves from end to end.
  - A slider with no value is 1, as everywhere (spec 1), even where its ends leave 1 out. So a link that gives ends should give a value too.
  - The value box and the end boxes always show the true number, whatever changed it (a drag, Undo, Play, a new address), even while the box has the focus. The one exception is a box with something typed in it that has not been entered yet.
  - An end box shows the whole of any end, up to `-1000000` and numbers such as `-0.0001`, at every width from 320.
  - The line under the sliders says what is true of them: for one slider with a step, "n moves in steps of 1. Drag the slider to change it." With more than one slider, if any has a step: "Drag a slider to change a, b or n."
- **E8** Tracing: tap the curve to put a dot on it, then drag the dot along to read the coordinates. It stops at features on the way.
- **E9** Fit chooses a window that shows every feature found between -10 and 10 (0 to 360 for trig in degrees, -2π to 2π for trig in radians, or -π to π when the graph is under 480 px wide), with a margin of 15%. For `y = ...` curves the window always holds both axes, so a sketch is never missing one; a typed domain keeps its own x range. The height comes from the curve where it is not beside an asymptote, so `1/cos x` opens at a few units high, not hundreds, and `100/x` opens with the curve in view. If there are no features, it is -10 to 10. For a quadratic, `y = ...` in x or `x = ...` in y, it shows the turning point and the roots wherever they are, so that `x(30 - x)` and `(x - 12)^2 + 1` open with their maximum or minimum in view; a typed domain still limits this. It also shows where curves meet between -10 and 10, or between -π and π for trig in radians when the graph is under 480 px wide. If two such curves meet only outside that, the nearest meeting to 0 is shown. A typed domain is the x range, with its ends in view. A wave is fitted to its own height, and a polar or parametric curve to its own size; one that runs off without end is cut at about 10 from the origin. Polar curves, circles and regions always get equal scales. If a curve that is being typed has nothing in the window, the window is fitted again. If the student has moved so that nothing of any curve is in view, a note on the graph says "The curve is out of view." with a Fit button; if Fit cannot help, it says why nothing is drawn. It says only what is known to be true: when no points were found, it says it can't find any, never that there are none, unless that has been proved. Moving a slider never moves the window.
- **E10** Whenever a curve has a trig function in it, a "Degrees | Radians" switch is shown on the graph.

## 2. Sketch style (K)

- **K1** One switch. The grid, scales and unlabelled dots go. The axes stay, with arrows, x, y and O.
- **K2** What stays: the curve, dashed asymptotes with their equations, and exact coordinates of roots, the y-intercept, turning points, corners and holes (an open circle). Coordinates only, without "max" or "min", as in an exam.
- **K3** Labels never cover each other or the curve. If there is no room, the label moves away with a thin line to its point, which never crosses another label. If there is still no room, the label goes but the dot stays, and the app says "Some points are not labelled. Tap a dot to see what it is, or zoom in." The coordinates of the point being traced are placed first and never dropped: with no room, they go on a white plate over the curve. In accurate style each axis in view keeps at least two numbers. Turning points are labelled first, then roots and intercepts, then the rest.
- **K4** Print gives one clean page: the sketch, its equation (with the value of any slider), nothing else. It has the x and y ranges of the screen, each stretched to the page, unless equal scales are needed. A second choice prints blank axes to sketch on.

## 3. Transform (T)

- **T1** Buttons under the word "Add" add a step: Translate, Stretch, Reflect (each then asks which direction or axis), More. A-level adds |f(x)| and f(|x|). Further adds 1/f(x). (Every level can reach all of them under "More".)
- **T2** The original stays as a thinner grey curve with the label "original". The new one is drawn on top.
- **T3** Dragging the curve translates it, snapping to whole numbers and halves (to multiples of π/6 or 30° across, for trig). If the last step is a translation, it changes that one.
- **T4** Each step shows its notation and its words: `y = f(x - 3)`, "Translation 3 units right". A translation also shows its vector.
- **T5** The new equation is shown, simplified.
- **T6** One marked point, with its image, shows where a point goes: (2, -1) → (5, 1). The student can move it.
- **T7** Each step is a row with its numbers in boxes that can be typed in, and buttons Remove, Move up and Move down. When a different order gives a different curve, the app says so: "The order matters here."
- **T8** Changes inside the bracket get this note the first time: "Changes to x work the opposite way round to what you might expect: x - 3 moves the graph right."
- **T9** With reduced motion off, a step moves the curve into place over 0.4 seconds.

## 4. Inverse (I)

- **I1** Draws y = x, and the reflection of the curve in it.
- **I2** A point on the curve and its image move together: (2, 5) ↔ (5, 2), joined by a line that meets y = x at a right angle. The scales are equal while this tool is in use, or the reflection would look wrong.
- **I3** If the curve is one-to-one on the part shown, it says exactly that, and names the inverse f^-1. If the curve could not be searched in full, it draws the reflection dashed and says "I can't tell whether this curve is one-to-one here. Zooming in may help."
- **I4** If not, the reflection is dashed, and the app says "Some x-values would have two answers, so this is not a function." It offers each one-to-one stretch as a button: "Use x ≥ 2".
- **I5** Shows the formula when there is one, and the domain and range of f and f^-1, side by side, swapped.
- **I6** When there is a function machine, it can be run forwards with a number, and then backwards.

## 5. Gradient (G)

- **G1** A point on the curve with its tangent. Drag it along the curve. The gradient is shown as a number.
- **G2** As it moves, it leaves a trail: the gradient graph is drawn on the same axes in the "derived graph" style (spec 4.4), labelled "gradient". "Draw it all" completes it.
- **G3** The derivative's equation is hidden behind "Show f'(x)", so a student can guess first. When a formula is shown, terms that are 0 × something are left out; the graph still uses them.
- **G4** Parts of the curve with positive, negative and zero gradient can be shown by colour and by the words increasing, decreasing, stationary.
- **G5** Tangent and normal: their equations, in the form y = mx + c (x = k for an upright one).
- **G6** Chord mode: a second point at distance h, with the gradient of the chord. Drag h to 0 and watch it settle: differentiation from first principles. At 0 itself the app shows the tangent and says there is no chord there.
- **G7** Trig in degrees: "In calculus, angles are in radians. Here the gradient of sin x is (π/180) cos x." with a "Use radians" button.
- **G8** f''(x) can be shown too. Where there is no gradient (a corner), it says why. At an end of the curve the derivative may still have a value; the app says "this is an end of the curve" and draws no tangent.

## 6. Area (A)

- **A1** Two handles on the x-axis, with tags "from" and "to". Dragging them shades between the curve and the axis. They may meet or cross.
- **A2** Above the axis is blue. Below is orange with stripes. Each region is labelled with its size, on a white plate: "area 2". Below the axis there is a second line: "counts as -2". An area is never written as a negative number. If a region is too small for its label, the label sits beside it with a thin line.
- **A3** Four numbers, always together and always in view: **Area above the x-axis**, **Area below the x-axis**, **Integral (above - below)**, **Total area (above + below)**. Only the integral has the strong navy background. From A-level it is also written with the integral sign and its limits.
- **A4** When some area is below, one sentence explains it: "The integral counts area below the axis as negative, so here 2 - 2 = 0. The total area is 4."
- **A5** Running total: a second graph, of the integral from the left handle to x, drawn as the right handle moves. It is on the same axes in the "derived graph" style, labelled "running total", with a dot straight above or below the right handle. It goes down while the curve is below the axis. A switch turns it off. It is on by default, but not at GCSE.
- **A6** Limits can be typed (`2π`, `ln 3`) and snap to roots and whole numbers.
- **A7** Limits the wrong way round are allowed. The integral changes sign and the app says so.
- **A8** A refusal says why and where: "The curve has an asymptote at x = 0, so I can't give an area across it." No number is shown.
- **A9** A choice, "Area between this curve and: the x-axis / curve 2 / ...", gives the area between two curves with the same four numbers. "Above the x-axis" becomes "where this curve is higher".
- **A10** Strips: 1 to 100 trapeziums, with the estimate, the value it is compared with, and "overestimate" or "underestimate". It says why when the curve bends the same way all along (upwards or downwards), and otherwise gives no reason.
- **A11** The app never prints a formula for an integral. It does not do symbolic integration.
- **A12** Trig in degrees: the same offer to use radians as G7.

## 7. Polar curves (P)

- **P1** Polar grid: circles and rays, with angles in π.
- **P2** A play button draws the curve with a turning ray, showing θ and r as it goes.
- **P3** The part with r < 0 is dashed, with "r is negative here: the point is on the opposite side". It can be hidden.
- **P4** The area tool gives two rays to drag. It shades the sector and shows ½∫r² dθ. If the range goes round more than once, or crosses r = 0, it says some area may be counted twice.
- **P5** Tracing shows (r, θ) and (x, y) together.
- **P6** Transform, inverse and gradient are not offered for polar curves. The app says which tools are.

## 8. Commands (C)

The entry box understands these words. Anything else is a curve.

| Command | Does |
|---|---|
| `area 0 to 3`, `area from 0 to 2π`, `area 0 to 2 with 4 strips` | Area tool |
| `gradient at 2` | Gradient tool |
| `inverse` | Inverse tool |
| `translate 3 -2` | Transform tool with that one step |
| `window -5 to 5` | Sets the x range |
| `fit`, `clear` | Fit the curves; remove everything (can be undone) |

- **C1** `/` puts the cursor in the box from anywhere. `?` lists the commands and keys. Single-key shortcuts can be turned off in that list.
- **C2** Undo and redo cover every change, 100 deep. Ctrl+Z and Ctrl+Y, and buttons.
- Numbers in commands go through `constantValue` (spec 1.1), so `2pi`, `-1.5`, `3/2`, `ln 3` and `2 pi` all work. A `to`, `with` or comma separates them. `translate` takes two numbers with a space between (each without spaces inside), or with a comma. For all four commands that take numbers, one pair of brackets round everything after the word is ignored, and the word may run straight into it: `translate (3, -2)`, `translate(3, -2)`, `area(0 to 3)`. It is such a pair only when the first bracket opens at the start and its partner is the last character; any other bracket belongs to a number, so `translate (1+2)/3, 1` moves 1 right and 1 up. The comma that separates the two numbers is one outside every bracket. `x =` may come straight before a number in `area` and `gradient`: `gradient at x = 2`, `gradient at (x = 2)`. Anywhere else it makes the number unusable, so `gradient at sin x = 1` gets the command's own message. So does a digit, then `e`, then a digit or a sign and a digit, such as `1e3`, in all four commands: to a computer it means 1000, and in maths it means 1 × e × 3.
- When the first word is `area`, `gradient`, `translate` or `window` and the rest cannot be used, the answer is `not-understood` with one of these messages. Anything else that is not a command is a line to draw.

| Mistake | Message |
|---|---|
| `area`, `area 0 - 3` | Type an area like this: area 0 to 3, or area 0 to 3 with 6 strips. |
| `area 0 to 3 with 200 strips` | Use from 1 to 100 strips. |
| `gradient 2` | Type a gradient like this: gradient at 2. |
| `translate 3` | Type a translation like this: translate 3 -2. |
| `window 5 to -5` | Type a window like this: window -5 to 5. |
| A number outside the limits in spec 5.2. (One too big for a computer to hold, such as `10^400`, gets the command's own message above.) | That number is too big for me. Use numbers from -1000000 to 1000000. |
| A window outside the zoom limits in spec 2.10 | That window is too wide or too narrow for me. |

## 9. From a terminal (L)

```
sketch "y = x^2 - 4" "y = x" "area 0 to 3" --level a-level
```

- **L1** Opens the default browser with those curves and that tool. With nothing after it, opens the empty app.
- The live address is `https://mathscourses.uk/graph-sketcher/`. Until it is live, `sketch` behaves as if `--local` were given.
- **L2** `--degrees`, `--radians`, `--level gcse|a-level|further`, `--sketch`, `--print` (prints the address, opens nothing), `--local` (uses `dist/index.html` on this computer, as a `file:` address; says to run `npm run build` if it is not there), `--help`.
- **L3** Mistakes are explained in the terminal and nothing opens. Each curve is checked with the same parser as the app.
- **L4** Starts the browser without a shell, so nothing typed can run as a command: `rundll32 url.dll,FileProtocolHandler` on Windows, `open` on a Mac, `xdg-open` on Linux.
- **L4a** On Windows a `file:` address loses everything after its `#` when it is opened that way (tried on 29 Dec 2026), so the curves would vanish. For a `file:` address with a `#`, on every system, the command writes a small page, `dist/open.html`, which goes straight to the full address with `location.replace`, and opens that page instead. The address goes into the page as a JSON string with `<` written as `\u003c`. A live address needs no such page. Whatever is opened is first written in plain ASCII (`new URL(address).href`), because `rundll32` damages letters such as `π` and `θ`. `--print` shows them as typed.
- **L6** Each word (or quoted phrase) goes through `parseCommand` (section 8). What it draws becomes a line, in order. A tool applies to the first line, and the last tool given wins. `window -5 to 5` sets that x range, with the y range just as wide and centred on 0. `fit` leaves the window for the app to choose. `clear` is a mistake: there is nothing to clear.
- **L7** Only a word that starts with `--` is an option, so `-x^2` is a curve. Options may come anywhere. A repeated option uses the last one. These are mistakes: an unknown option, `--level` with nothing after it or an unknown level, a line the parser refuses (with the parser's own message), more than 6 lines, a line over 200 characters. Only the first mistake is explained.
- **L8** `--level` alone uses that level's usual angle unit (spec 5.2); `--degrees` or `--radians` always wins, wherever it comes.
- **L9** Addresses, help and `--print` go to standard output with exit code 0. Mistakes go to standard error with exit code 1. If the browser cannot be started, the command says so, prints the address and exits with 1.
- **L5** Installed with `npm link` in this folder. It is not published to npm.

## 10. Links (S)

- **S1** The address always holds the whole state. Copying it, or the Share button, shares the graph.
- **S2** A link can hold curves and settings, never free text such as a title or message. So nobody can use one to put words in front of a child. A line in a link that is not understood is shown as "A line in this link could not be read", without repeating it.
- The marked point in Transform and what is open on screen are left out of links on purpose. The ends and step of a slider are in them (E7a).
- **S3** A bad link opens what it can and never breaks the page.
