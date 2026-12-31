# WP15a Property tests: delivered

**Built:** `test/properties/`, the nine properties of test plan section 3 on 2,000 generated expressions, half built from the patterns a student types and half from any node anywhere, up to 5 deep. `generator.ts` makes them from the seeded generator in `random.ts`; no packages. `support.ts` holds what the tests share, including a second evaluator of the test's own, used to tell rounding from a real difference.

**Running them.** They are part of `npm test`, with a fixed seed. Any failure prints the seed, the case number, the expression and the point. To repeat one, or try other expressions:

```
PROPERTY_SEED=8 node --test "test/properties/*.test.ts"
```

**Nightly run** (the workflow file is the lead's to write): the command above with a new seed each night, for example `PROPERTY_SEED=$(date +%Y%m%d) node --test "test/properties/*.test.ts"`. It needs Node 24 and `npm ci`.

**Known faults.** `known-faults.ts` lists the faults found in the app and not yet fixed, by exact input; `known-faults.test.ts` says how many there are and checks that each still happens. A new seed that meets the same fault through another expression will fail, on purpose: add the input, or fix the app.

**Shares.** The quick properties take all 2,000. The slow ones take a stated share, which is in each test's name: searching, drawing and inverses 200, areas without a throw 500, roots and turning points 400, inverse formulas 500, area sums 600. On 31 December 2026 the shares were also widened to all 2,000 (seeds: default, 1, 2 and 3), which is how two of the known faults were found.

**What was hard:** judging the app without trusting it. Most first failures were the test's own: a fixed number of quadrature panels that agreed with itself and was wrong at a corner; a gradient step too wide for `cos(tanh^-1(x/pi))`; a root such as `(cot x)^(1/6)` that no computer number lands on; `1/(1/y)` at `y = 0`. Each tolerance says why in a comment.

**What the next builder should know**

- A hang cannot be interrupted from inside: a call that never returns stops the run, and one over 5 seconds fails it.
- Property 8 leaves out `|f(x)|` and `f(|x|)`, which have no opposite.
- Property 9 times each input, and times a slow one again, keeping the quickest, because the tests run side by side.
