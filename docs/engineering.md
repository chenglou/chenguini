# Engineering

## Data Modeling

First and foremost: **eliminate state**, including tightening state-space cardinality (algebraic data types: sum types over product types, e.g. a tagged union instead of independent `loading`/`error`/`data` fields).

For irreducible state, model data structures and access patterns first. Remodel data when a feature requires it; do NOT incrementally tack fields on for convenience.

Prefer `type` and union over `interface` and `enum`.

Parse and validate at the earliest entry boundary (e.g. API response, file/CLI read, user input) into a strict typed projection of what the program actually consumes, avoiding downstream re-transforms. Ignore unused extra info.

Normalize early, but interpret late: store raw facts you'd otherwise lose (e.g. a click's coordinates in the event handler), and interpret them at the narrowest scope that sees all interacting state (e.g. render, which also sees scroll position, hit targets, and route).

Own your app's core data shapes and isolate subsystem or library representation mismatches (e.g. text layout, canvas, search index wanting flattened or indexed views) behind thin adapters. Roll your own data and logic; keep proven libraries for security or spec-heavy interop (e.g. crypto, auth).

Encode an invariant in a type only when it holds everywhere the value goes; otherwise enforce it as a postcondition in the producing helper.
- Good: `type NonEmpty<T> = readonly [T, ...T[]]` (holds for every reader; use only when mostly read/passed through, since generic array operations like `.map()` drop back to `T[]` and spawn wrapper churn).
- Bad (weak): `type SortedRows = Row[]` if callers can still push unsorted rows. Use `readonly` and an opaque constructor (cloning/owning the array), or enforce the invariant at the producer instead.
- Bad (leaky): forcing every renderer to take `StackedRowsFromThisOneLayoutHelper` (when they only need `{ row, y }[]`). Don't encode a single helper's algorithm into app-wide types.

DO NOT prematurely optimize data for performance at the cost of simplicity:
- Avoid caching unless proven necessary (see Caching).
- Compute derived data ephemerally in the local scope where it is used, then let it go. Do NOT store derived fields on the object/state holding their inputs; that turns a computation into state with lifetime & invalidation problems.
- Keep a single source of truth. Do NOT denormalize or add auxiliary fields you can compute on the fly unless you have measured proof.
- Keep fewer, flatter data structures, and colocate same-lifetime values in the same object so they are created and deleted together. Avoid splitting one fact across 2+ places (false degrees of freedom).

Default to immutability, but prefer mutability for scoped data, loops and large collections since reckless immutability thrashes perf/memory and forces worse architectural patches on top. Prefer tight, careful low-level engineering over layers of post-hoc high-level workarounds.

When behavior varies by a dimension (e.g. browser, feature flag, mode), collect it into one place at the boundary and resolve it once instead of scattering local conditionals.

Do NOT write defensive code (`foo?.bar?.baz`) inside typed internals; let upstream bugs fail loudly so they get fixed at the source. Put defensive checks only at genuinely untrusted boundaries (user input, network), and don't overdo it.

Use tagged unions, records and tuples for heterogeneous domains. Use arrays for homogeneous domains (linear scans on small arrays avoid hashing overhead, and packed primitives / `TypedArray` / SoA get true cache locality). Prefer Map and Set last, when you truly need `O(1)` access over a large amount of data. Code like C.

Data structures tier:
- Tagged unions
- Record/tuple
- Array
- Map/Set

Orient data structures to match your hot access pattern. If you have `folders: Map<folderName, Set<imageId>>` and frequently ask "which folders contain this image?", build an inverted index (`imageToFolders: Map<imageId, Set<folderName>>`) upfront instead of scanning all folders per lookup.

For local refactors, remodel in one shot and let types fix callsites. For persisted userdata, migrate eagerly at the earliest entry boundary with frozen versioned schemas (see `data-migration.md`); for live multi-version production databases, add the new schema alongside the old, dual-write & backfill, switch reads, then drop the old schema.

### String

Avoid stringly-typed data; strings are almost as bad as `any`. Represent parsed values as structured types upstream rather than repeatedly parsing, splitting, or regexing the same string (if you still need the raw string, **widen** the structured type. This means you over-trimmed upstream). Use opaque non-string types for IDs so they aren't manipulated as raw strings (or branded strings if you only need to prevent mixing ID kinds). Do NOT build hot-loop composite keys by concatenating strings (e.g. `` `${id}-${index}` `` allocates per lookup).

Prefer zero-copy views, e.g. `{ start, end }`, over copying substrings when multiple passes slice or group the same source text; materialize strings only at print/measure/render time. If the source is already a list of chunks, carry views into those chunks instead of flattening them (e.g. a code editor token points at the source range for `user.name` rather than storing `['user', '.', 'name']` and rejoining it for highlighting, search, and wrapping).

### Nullability

Typing nullable strings:
- The string's actually non-nullable: do NOT add nullability.
- String's nullable, with no valid `''` state (e.g. optional non-empty nickname, or username when logged out): use `string | null`. Bare `string` (with `''` as `null`) matches the cardinality `1 + (n - 1)`, but hides the absent case from the type checker so callsites silently pass it through. Use a branded `NonEmptyString | null` only when the value is mostly passed through untouched (otherwise good reusable generic string operations would drop the brand and this creates wrapper churn which is a bigger evil than mismatched cardinality).
- String's nullable, with valid `''` state: `string | null`

Do the same analysis for arrays and others.

Do NOT add unnecessary nullables to types (including suspiciously optional object fields and arguments). Future readers cannot tell whether the extra state was meaningful or defensive over-coverage, making it hard to remove.

## Control Flow

First and foremost: **eliminate control flow**. Every extra branch multiplies states, hides bugs, and creates uneven latency. **Take this seriously.**

Keep logic inline on first use. Extract a shared helper only when multiple real uses share substantial logic behind a narrow interface; if sharing requires a bag of mode flags or callbacks to paper over caller differences, duplicate the code inline instead.

A helper should adapt to the app's data and control flow, not reshape them around itself (library, not mini-framework). Quick test: if you replace or inline the helper tomorrow, only its callsites or a thin adapter should change; if you have to remodel app state or restructure calling control flow (e.g. wrapping your flat array in the helper's class or handing over lifecycle callbacks), the API is too prescriptive.

Before adding an optimization branch or cache, run the unconditional worst-case path and measure its tail latency against your frame/latency budget. Keep work uniform and branchless (like shaders or real-time systems) whenever the unconditional path is fast enough. Do NOT hide bad perf behind nested `if`s or lazy imports.

Reach for **optimization branches and caches last**: they speed up average-case paths while worsening tail latency (e.g. cutting a 4ms frame to 1ms while spiking worst-case frame time to 10ms and dropping frames). Add a fast path only when it barely adds complexity, or when tail latency cannot improve further and still misses a UX threshold.

When measured perf demands low-level tuning, stick to JIT-stable patterns: monomorphic object shapes (hidden classes), `TypedArray` or packed homogeneous arrays (avoiding sparse holes like `new Array(n)` and avoiding mixing numbers with `null`/`undefined`/objects, which forces boxed elements), filling one preallocated buffer instead of allocating per item, SoA, etc. Measure first and comment any JIT trick.

Minimize `async` sprawl and prefer top-down control flow. Group concurrent awaits with `Promise.all` instead of scattered `.then()` callbacks and manual `if (fooReady && barReady)` readiness flags.

Aggressively prefer `switch` over `if/else` for unions to get exhaustiveness checking:
- Do: `switch (payload.type) { case 'image': return handleImage(payload); case 'text': return handleText(payload); }`
- Don't: `if (payload.type === 'image') { handleImage(payload); } else if (payload.type === 'text') { handleText(payload); }`
- Don't: `const dispatch = { image: handleImage, text: handleText }; dispatch[payload.type](payload)` (object dispatch tables break static analysis and force uniform function shapes).

**Strongly** identify loop invariants and hoist static work outside the loop.

Prefer `for` loops over `while` loops unless the condition genuinely needs `while`; when using `while`, make progress and termination obvious.

Compute shared setup work once at the common upstream scope instead of repeating it across callsites or hiding the redundancy behind a helper.

Avoid iterators (extra work and allocations) when regular loops work. A single `forEach`/`map`, or `filter`+`map`, is fine; convert longer chains to regular loops. Avoid `reduce` (except trivial sums) and `flatMap`; needing `reduce` on objects usually signals bad data modeling.

`O(n^2)` and `O(nm)` are fine when bounded by the domain (e.g. ~4 items × ~tens of collections, or 10k rows × ~4 items per row); avoid them when both dimensions (or `n` in `O(n^2)`) grow unboundedly with user data (10k rows × 10k lookups). Watch for hidden multiplicative loops across function/module boundaries and hot re-renders: a locally innocent `O(n)` helper (like `.find()` or `.includes()`) called per item inside an `O(n)` outer loop becomes `O(n^2)` (e.g. 10k rows × 10k lookups), amplified further by repeated re-renders (× 18). Treat `O(n^3)` outside math algorithms as a data-modeling bug.

Between monkey-patching data vs control flow, the latter is the lesser evil if unavoidable.

Quick test for a patch: describe the fix in one sentence. A proper fix states a domain rule ("February has 29 days in leap years"); a patch targets the failing input ("if the date is 2024-02-29, skip the check"). If the proper rule is too costly, explicitly document the simpler assumption and when it fails.

### Exceptions

Avoid exceptions for expected, recoverable failures: they are non-local control flow that hide error paths and leave partial state. Model expected failures with regular data (e.g. a `Result` tagged union), and wrap throwing external APIs in `try/catch` at the call boundary.

Reserve `throw` for unrecoverable errors and programmer invariant violations (e.g. React context used outside its provider, guaranteed DOM node missing). Do NOT swallow invariant violations into `null` and bloat app state; catch them at a top-level boundary (ErrorBoundary + global `error`/`unhandledrejection` listeners on the client, per-request handler on the server) so crashes stay loud and contained.

### Model The Dependency Order Directly

Derive sibling outputs once from their shared upstream fact and pass them down to all consumers (e.g. compute an animated card's position once and feed both its DOM styles and sibling effects from it, rather than writing to the DOM and re-measuring it elsewhere).

Hand-roll layout when you already know the geometry. When synchronous DOM measurements (`getBoundingClientRect`, `offsetWidth`) are unavoidable, batch all reads before writes in one pass to prevent forced synchronous layout (layout thrashing). Avoid feeding `ResizeObserver` back into layout logic: it fires post-layout, inverting dependency order and forcing extra layout passes.

For heterogeneous ordering and precedence, write the order explicitly in one list or resolver per competing scope, rather than letting it emerge from implicit execution order, callback registration, or scattered magic numbers (e.g. one ordered z-index table instead of scattered `z-index: 999`, one scroll resolver instead of competing auto-scroll, `scrollTo`, or listeners, one explicit config precedence list for CLI flags / env / file defaults). Truly independent subsets can stay in their own local scope (e.g. an isolated CSS stacking context, their own file) to avoid one noisy centralized table.

## Caching

Recompute instead of caching by default: computing is cheap and ephemeral, whereas manual dependency tracking and cache invalidation rarely stay correct as code evolves (missing one ambient input like a web font load, or one new mutation path, silently serves stale data. See all buggy reactive/incremental systems). Cache only when recomputation is genuinely expensive (e.g. DOM nodes, see [ui.md](./ui.md); I/O; or measured hot computations), and treat any cache as a temporary acceleration structure (like DP) with stable input identity, complete dependency keys, real reuse, and bounded size.

Avoid React's `useMemo` and `useCallback` for speculative perf; use them only for measured hot subtrees or when referential identity is required for correctness (e.g. preventing effect re-subscriptions).

## Workflow

All sections above describe the **target state** of finished code. The phases below describe **how** to move, to reconcile (like React), an existing codebase toward that state. **You should do this proactively within the conversation round**, otherwise the user wouldn't know and might ship your half-finished prototype.

Scale process to stakes: keep genuinely local tweaks (styling, copy, isolated UI experiments) fast and in-place; run the full loop for shared data models, persistence, concurrency, and multi-file core logic. If a seemingly "1-line fix" forces a new flag, fallback check, special-case branch, or workaround shim, it is not a local tweak: trace upstream and recompile the affected slice from scratch as if the new requirement existed on day one.

### 1. Falsify First

Instead of speculating or guesstimating, verify ground truth against the real source, `git log`, real usage, DB, or wire (never guess schemas or fabricate why something exists).

**Question whether the feature or requirement can be deleted or simplified away before building it**.

### 2. Explore (Divergent)

Action produces information. Instead of providing statements or guesstimating (code's behavior, perf claim, etc.), aggressively probe and build **brutalist prototypes** an order of magnitude cheaper than the real thing (a standalone script, a scratch HTML page, repl, quick temp worktree, sandbox, or even stripped-down distributed machines. The absolute size of the prototype matters less than its relative size compared to the project/task). Cut corners, skip any or all guidelines from the above engineering guides, to **invalidate** or **validate** the statement.

- Skip throwaway prototyping on familiar, well-understood implementation work (go straight to 1 clean pass).
- When a hard architectural decision blocks you, build 2-3 independent candidates from the problem statement (not a pre-baked blueprint) and compare them side by side in hindsight.
- Protect fragile early ideas: ideas start incomplete and pivot until the original framing matters less than the new value prop. Do NOT abort an exploratory direction on vague objections ("probably won't work", "feels messy"); test it with a concrete, falsifiable counterexample, and use failures to pivot the idea or scope rather than killing it on first friction.
- If exploration drifts or debate loops without new empirical data, stop talking and validate the general architecture with a quick prototype.
- Never merge or incrementally patch a hacky prototype into production. Redo cleanly from scratch once the approach is proven; delete immediately if the win is near zero. When recording a dead end, note how hard it was tried so future work knows whether it is worth reopening.

### 3. Implement & Verify (Convergent)

- **Reconcile holistically (compile fresh):** treat code like IR/assembly rather than minimizing diff size. When editing existing code, trace upstream and downstream to lift validation, shared setup, structured parsing, or bug fixes to the source so the whole path satisfies the target state above instead of bolting on local patches or legacy glue (unless legacy code is still running in production). During rapid iterations with unknown access patterns, rough-patching is fine only if you run a solidification pass before finishing (unfinished shapes ship and rot). Before replacing old code, check if it was faster or handled more edge cases so you snatch back what it got right.
- **Verify the real integrated runtime:** typechecks verify types, not time, wiring, or rendered UI. Exercise the real lifecycle, teardown, and callbacks under test (never mock the callback under test); verify rendered UI/DOM behavior and test shell commands before handing them to the user.
- **Verify failing tests:** when a change breaks passing tests, inspect whether they passed by accident (two bugs cancelling out) or are themselves wrong before assuming a regression. Weight pass rates by real usage (99.8% sounds great until you notice it's mostly trivial cases), and periodically fold one-off bug repros into general or generated tests.
- **Run 1 fresh adversarial review:** review non-trivial diffs with a clean-slate reviewer hunting real bugs, races, broken invariants, and simpler whole-architecture pivots (ignore style nits; cap at 1 round unless a major rewrite occurs). If an estimate blows up >3x on contact with code, pause and rethink the architecture instead of grinding audit rounds.
- **Shrink entropy (check net LOC):** on refactors and review fixes, challenge additive band-aids and check net LOC. Delete overlapping state handles and guesswork rather than layering guards on top. Measure before adding or deleting perf code (Chesterton's fence).
- **Guard long-running jobs:** put hard limits directly in job scripts (timeout, memory cap, and child-process cleanup, since orphaned children can eat 40+ GB). Check back frequently at first (e.g. every other minute on an unfamiliar training run), then back off once stable.
