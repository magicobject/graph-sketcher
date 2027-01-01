# WP14d Mending a name, the slider line and the link to the courses (delivered)

**Built.** Spec 4.3 "Mending a name", spec 3 E7's line under the sliders, and spec 4.1 "The way to the courses".

## Decisions

- A name is mended only where the whole run of letters is that one name: `ep(x)` mends, `xep(x)` does not.
- The bracket that follows must be `(`, straight after the letters.
- No mend where the letters before the cursor end in a whole name, or where delete took out a sign.
- Nothing is changed in a name that is whole already: `artanh` is not made into `arctanh` by typing the `c`, nor `atan(x)` into `atanh(x)`.
- The line about sliders goes out of sight at once when one is used, and keeps its space until the sliders themselves change, so nothing moves under a finger or a mouse.
- Straight after a name is mended, anything typed parts the letters again first. So does a letter that would otherwise go inside `theta`.
- The address and words of the link are in `src/ui/courses.ts`. The build puts the same link in the page shown without JavaScript.

## Tests changed

- `build.spec.ts`: "only relative addresses" now allows the one link to the courses, and nothing else.
- `keypad-mending.test.ts` holds a digest of what the keys did before this package, to show that nothing else changed. A later change to the keys that is meant to alter these lines must record it again.

## Worries

- Nothing has been tried on a real phone or with a real screen reader.
