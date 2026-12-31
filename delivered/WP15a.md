# WP15a Property tests: delivered

**Built:** `test/properties/`, the nine properties of test plan section 3 on 2,000 generated expressions, half built from the patterns a student types (sliders, domains, references and jumps among them) and half from any node anywhere, each at most 5 operations deep (f and g, put in for references, can make it deeper). `generator.ts` makes them from the seeded generator in `random.ts`; no packages. `support.ts` holds what the tests share, including a second evaluator of the test's own, used to tell rounding from a real difference and, in `evaluation.test.ts`, to check the app's own values, in degrees every 5th time.

**Faults that hit both sides alike** are looked for on purpose: the app's values against the second evaluator, one transform step against the test's own arithmetic, inverse formulas in degrees, and areas with their limits backwards.

**Running them.** They are part of `npm test`, with a fixed seed. Any failure prints the seed, the case number, the expression and the point. To repeat one, or try other expressions:

```
PROPERTY_SEED=8 node --test "test/properties/*.test.ts"
```

**Nightly run** (the workflow file is the lead's to write): the command above with a new seed each night, for example `PROPERTY_SEED=$(date +%Y%m%d) node --test "test/properties/*.test.ts"`. It needs Node 24 and `npm ci`.

**Known faults.** `known-faults.ts` lists the faults found in the app and not yet fixed: twelve exact inputs and one narrow kind. `known-faults.test.ts` counts them and checks that each still happens. They are of two sorts.

- On curves that oscillate without end near the edge of their domain, such as `ln(sin(ln x))`: turning points or inflections with no height where there is no curve, holes labelled as minima, and roots where the curve jumps (`cot(ln(6 - x))`, where f is 1.48).
- With a constant f, as f(x) = 3: tidying `x/x + f(1/x)` drops the gap of `x/x` because `f(1/x)` has none at 0 either, then f is put in, and the tidied, stretched or reflected curve has a value at 0 where there was none. It is in `docs/later.md`. The last three entries of `known-faults.ts` are this one fault, and the test that it still happens tries this one example for all three.

The kind excuses only a feature with no height on an oscillating curve, at most 3 in one test. The same fault met in any other way fails, on purpose: add the input, or fix the app.

**The judges are tested too.** `features.test.ts` checks that a jump or a gap is refused as a root, steep real roots are accepted, and a turning point of the wrong kind is refused however gentle the bend.

**Shares.** The quick properties take all 2,000. The slow ones take a stated share, which is in each test's name: searching, drawing and inverses 100, areas without a throw 200, roots and turning points 250, inverse formulas 300, area sums 400. On this laptop `npm test` took 39 to 53 s, of which the property files took 13 to 14 s. No 4-core machine was measured cleanly.

**Excuses, and their limits.** Each is narrow and says why in a comment. Differences put down to numbers too large to hold are capped at 40 points in a test; the most met in the seeds below was 30.

**Seeds run** (the whole property suite): the default, 1 to 7, 11, 303, 5150, 86420, 20270101, 20270115, 1001 to 1040 and 40001 to 40020. 73 of these 74 passed; 40019 found one more oscillating-curve input, which is now listed and passes. Then 50001 to 50020, not used before: 17 passed and 3 failed (50005, a test judge too strict for a real root; 50006 and 50012, the constant-f fault on new inputs). Those three were cured or listed and pass. **So a new seed can still fail**: expect it roughly one night in six (7 of the 40 seeds that the builder, the lead and the reviewer had not used before), more often from a new form of a known fault or an unmet edge of rounding than from nothing. Look at the input, then list it or cure the judge.

**What was hard:** judging the app without trusting it. Most first failures were the test's own: a fixed number of quadrature panels that agreed with itself and was wrong at a corner; a gradient step too wide for `cos(tanh^-1(x/pi))`; a root such as `(cot x)^(1/6)` that no computer number lands on; `1/(1/y)` at `y = 0`. Each tolerance says why in a comment.

**What the next builder should know**

- A hang cannot be interrupted from inside: a call that never returns stops the run, and one over 10 seconds fails it.
- Property 8 leaves out `|f(x)|` and `f(|x|)`, which have no opposite.
- Property 9 times each input, and times a slow one again, keeping the quickest, because the tests run side by side.

## One change outside test/properties

`package.json`, script `test:unit`: the property files now run after the other tests, not beside them.
Run beside them on a busy machine, they made the WP6 drawing-time test (under 100 ms) fail.
`npm test` therefore prints two summaries. A new folder of tests under `test/` must be added to this script.
