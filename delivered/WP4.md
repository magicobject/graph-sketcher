# WP4 Writing maths: delivered

**Built:** `toPlainText`, `toSpokenText`, `toMathNode` and `recogniseExact` in `src/core/format.ts`. `format-layout.ts` decides brackets, times signs and minus signs once; plain text, speech and MathML are all written from that layout. `format-exact.ts` holds the exact forms. Extra tests are in `test/unit/format.test.ts`.

**What was hard:** letters written side by side can spell another word (`a sin` is not `asin`), a number must never be written as `1e-7`, and two bars can be read two ways. Where bars would be misread, a times sign is added, and `abs(...)` is the last resort.

**What the next builder should know**

- Text reads back as the same function, but not always the same tree: `x + (x - 1)` is written `x + x - 1`. Regrouping can move a value by rounding, which near a pole or the end of a domain can turn a gap into a huge value. Draw curves from the expression, never from its text.
- The text can be longer than the 200 characters the parser accepts (derivatives often are).
- A domain is not written (spec 2.1). A given-up derivative is written `0/0`, so test `isGivenUp` first and say it could not be worked out.
- `recogniseExact` uses the spec's tolerance, 1e-10 relative (absolute below 1): 1e-11 is called 0, and near 1,000,000 anything within 0.0001 is called whole.
- MathML keeps only the brackets that position does not show. `isForLineOnly` in the layout marks the others.
