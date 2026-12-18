# Engineering

## Data Modeling

**Eliminate state** first, including tightening state-space cardinality (sum types over product types, e.g. tagged union instead of independent `loading`/`error`/`data` fields).

For irreducible state, model data structures and access patterns first. Remodel when a feature requires it; do NOT tack fields on for convenience.

Prefer `type` and union over `interface` and `enum`.

Parse and validate at the earliest entry boundary (API response, file/CLI read, user input) into a strict typed projection of what's actually consumed; ignore unused extra info and avoid downstream re-transforms.

Normalize early, interpret late: store raw facts you'd otherwise lose (e.g. click coordinates in the event handler) and interpret them at the narrowest scope seeing all interacting state (e.g. render, which also sees scroll, hit targets, and route).

Own core data shapes; isolate library/subsystem representation mismatches (text layout, canvas, search index) behind thin adapters. Roll your own data and logic; keep proven libraries for security or spec-heavy interop (crypto, auth).

Encode an invariant in a type only when it holds everywhere; otherwise enforce it as a postcondition in the producer.
- Good: `type NonEmpty<T> = readonly [T, ...T[]]` (holds for every reader; use only when mostly read/passed through, since `.map()` drops back to `T[]` and spawns wrapper churn).
- Bad (weak): `type SortedRows = Row[]` if callers can push unsorted rows. Use `readonly` + opaque constructor (cloning/owning the array), or enforce at the producer.
- Bad (leaky): forcing every renderer to take `StackedRowsFromThisOneLayoutHelper` when it only needs `{ row, y }[]`. Don't leak one helper's algorithm into app-wide types.

Do NOT prematurely optimize data for perf at the cost of simplicity:
- Avoid caching unless proven necessary (see Caching).
- Compute derived data ephemerally in local scope, then discard it. Do NOT store derived fields alongside their inputs (turns computation into state with lifetime/invalidation bugs).
- Keep a single source of truth; don't denormalize or add auxiliary fields without measured proof.
- Keep fewer, flatter structures and colocate same-lifetime values so they are created and deleted together. Don't split one fact across 2+ places (false degrees of freedom).

Default to immutability, but prefer mutability for scoped data, loops, and large collections, since reckless immutability thrashes perf/memory and forces worse patches on top. Prefer tight low-level engineering over layers of high-level workarounds.

When behavior varies by a dimension (browser, flag, mode), resolve it once at the boundary instead of scattering conditionals.

Do NOT write defensive code (`foo?.bar?.baz`) inside typed internals; let upstream bugs fail loudly. Check defensively only at untrusted boundaries (user input, network, etc.).

Use tagged unions, records, and tuples for heterogeneous domains; arrays for homogeneous domains (linear scans on small arrays beat hashing, and packed primitives / `TypedArray` / SoA get cache locality). Use `Map`/`Set` last, when you truly need `O(1)` lookup on large data. Code like C.

Data structures tier:
- Tagged unions
- Record/tuple
- Array
- Map/Set

Match structures to hot access patterns. If you have `folders: Map<folderName, Set<imageId>>` and often ask "which folders contain this image?", build the inverted index (`imageToFolders: Map<imageId, Set<folderName>>`) upfront instead of scanning all folders.

For local refactors, remodel in one shot and let types fix callsites. For persisted userdata, migrate eagerly at the entry boundary with frozen versioned schemas (see `data-migration.md`); for live multi-version DBs, add new schema alongside old, dual-write & backfill, switch reads, then drop old.

### String

Avoid stringly-typed data (almost as bad as `any`). Parse into structured types upstream instead of repeatedly parsing/splitting/regexing (if you still need the raw string, **widen** the structured type; you over-trimmed upstream). Use opaque non-string IDs (or branded strings just to prevent mixing ID kinds). Do NOT concatenate strings for hot-loop keys (`` `${id}-${index}` `` allocates per lookup).

Prefer zero-copy views (`{ start, end }`) over copying substrings across multiple passes; materialize strings only at print/measure/render time. If the source is already chunked, carry views into chunks instead of flattening/rejoining them (e.g. an editor token points at the source range for `user.name` rather than storing `['user', '.', 'name']`).

### Nullability

Typing nullable strings:
- Non-nullable: do NOT add nullability.
- Nullable, no valid `''` (e.g. optional non-empty nickname, logged-out username): `string | null`. Bare `string` (`''` as `null`) matches cardinality `1 + (n - 1)` but hides absence from the type checker. Use branded `NonEmptyString | null` only when mostly passed through untouched (otherwise generic string ops drop the brand and cause wrapper churn, a bigger evil than mismatched cardinality).
- Nullable, valid `''`: `string | null`.

Apply the same analysis to arrays and other types.

Do NOT add unnecessary nullables (including suspiciously optional fields/args); future readers can't tell if they're meaningful or defensive clutter, making them hard to remove.

## Control Flow

**Eliminate control flow** first. Every extra branch multiplies states, hides bugs, and creates uneven latency. **Take this seriously.**

Keep logic inline on first use. Extract a helper only when multiple real uses share substantial logic behind a narrow interface; if sharing needs mode flags or callbacks to paper over caller differences, duplicate inline.

Helpers should adapt to the app's data and control flow, not reshape them (library, not mini-framework). Quick test: replacing/inlining the helper should touch only callsites or a thin adapter, not remodel app state or control flow (e.g. wrapping your array in its class or handing over lifecycle callbacks).

Before adding an optimization branch or cache, run the unconditional worst-case path and measure tail latency against budget. Keep work isochronous: uniform and branchless (like shaders/real-time systems) whenever fast enough. Do NOT hide bad perf behind nested `if`s or lazy imports.

Reach for **optimization branches and caches last**: they speed average-case while worsening tail latency (e.g. 4ms → 1ms average, 10ms spike dropping frames). Add a fast path only when complexity is negligible or tail latency can't improve further and still misses UX thresholds.

When measured perf demands low-level tuning, use JIT-stable patterns: monomorphic shapes, `TypedArray` or packed homogeneous arrays (no sparse holes like `new Array(n)` or mixing numbers with `null`/`undefined`/objects), reusing one preallocated buffer, SoA, etc. Measure first and comment any JIT trick.

Minimize `async` sprawl; prefer top-down flow. Batch concurrent awaits with `Promise.all` instead of scattered `.then()` callbacks and manual readiness flags (`if (fooReady && barReady)`).

Aggressively prefer `switch` over `if/else` on unions for exhaustiveness checking:
- Do: `switch (payload.type) { case 'image': return handleImage(payload); case 'text': return handleText(payload); }`
- Don't: `if (payload.type === 'image') { handleImage(payload); } else if (payload.type === 'text') { handleText(payload); }`
- Don't: `const dispatch = { image: handleImage, text: handleText }; dispatch[payload.type](payload)` (breaks static analysis, forces uniform signatures).

**Strongly** hoist loop invariants outside the loop.

Prefer `for` over `while` unless `while` is genuinely needed; when using `while`, make progress and termination obvious.

Compute shared setup once at the common upstream scope instead of repeating across callsites or hiding behind a helper.

Avoid iterators (extra work/allocations) when regular loops work. A single `forEach`/`map` or `filter`+`map` is fine; convert longer chains to loops. Avoid `reduce` (except trivial sums) and `flatMap`; `reduce` on objects usually signals bad data modeling.

`O(n^2)` and `O(nm)` are fine when domain-bounded (~4 items × tens of collections, or 10k rows × ~4 items); avoid when both dimensions (or `n` in `O(n^2)`) grow unboundedly with user data. Watch for hidden multiplicative loops across function/module boundaries and hot re-renders (`O(n)` `.find()`/`.includes()` inside an `O(n)` loop = `O(n^2)`, amplified by re-renders). Treat `O(n^3)` outside math algorithms as a data-modeling bug.

If monkey-patching is unavoidable, patching control flow is less evil than patching data.

Quick patch test: describe the fix in one sentence. A proper fix states a domain rule ("February has 29 days in leap years"); a patch targets the failing input ("if date is 2024-02-29, skip check"). If the proper rule is too costly, document the simpler assumption and when it fails.

### Exceptions

Avoid exceptions for expected, recoverable failures (non-local control flow hiding error paths and leaving partial state). Model them as data (`Result` union) and wrap throwing external APIs in `try/catch` at the call boundary.

Reserve `throw` for unrecoverable errors and invariant violations (e.g. React context outside provider, missing guaranteed DOM node). Do NOT swallow them into `null` and bloat state; catch at top-level boundaries (ErrorBoundary + global `error`/`unhandledrejection` on client, per-request handler on server) so crashes stay loud and contained.

### Model The Dependency Order Directly

Derive sibling outputs once from their shared upstream fact and pass down (e.g. compute an animated card's position once for both DOM styles and sibling effects instead of writing to DOM and re-measuring).

Hand-roll layout when you know the geometry. When synchronous DOM reads (`getBoundingClientRect`, `offsetWidth`) are unavoidable, batch all reads before writes in one pass to prevent layout thrashing. Don't feed `ResizeObserver` back into layout (fires post-layout, inverting dependency order and forcing extra passes).

For heterogeneous ordering/precedence, write order explicitly in one list or resolver per competing scope instead of implicit execution order, callback order, or magic numbers (one z-index table vs `z-index: 999`, one scroll resolver vs competing listeners, one config precedence list). Keep independent subsets in their own local scope (isolated CSS stacking context, own file).

## Caching

Recompute by default: computation is cheap and ephemeral, while manual dependency tracking and invalidation rarely stay correct as code evolves (one missed ambient input like font load or mutation path silently serves stale data). Cache only when recomputation is genuinely expensive (DOM nodes per [ui.md](./ui.md), I/O, or measured hot paths), and treat caches as temporary DP structures with stable input identity, complete keys, real reuse, and bounded size.

Don't use React's `useMemo`/`useCallback` for speculative perf; use only for measured hot subtrees or referential-identity correctness (e.g. avoiding effect re-subscriptions).

## Workflow

Above is the **target state** of finished code. Below is **how** to reconcile (like React) an existing codebase toward it. **Do this proactively within the round**, otherwise the user might ship your half-finished prototype.

Act as a neural compiler rewriting the codebase idempotently from scratch on every feature change (incremental edits are just a cheap approximation). Even for small changes, check whether they'd look this way in a fresh project: trace static callers/callees and runtime dependents, apply Data Modeling, Control Flow, and Caching, and loop recursively.

### 0. Eliminate

**Question whether the feature or requirement can be deleted or simplified before building it.** Cut dead code and redundant layers proactively.

Chesterton's fences: before deleting or replacing code, check history (`git log`/`blame`) and callers for edge cases or perf invariants it protects. Leave a 1-line comment on non-obvious fences you keep.

### 1. Explore (Divergent)

Never guess from mental models on assumptions, even in Q&A/analysis (causes, failure rates, code behavior, UI feel, perf). Measure against real logs/traces and/or build a **brutalist prototype** 10× cheaper than the real thing (script, scratch HTML, repl, temp worktree, sandbox), cutting corners to **quickly validate or invalidate** the hypothesis.

- Prototypes are surgical proofs of concept; never merge or patch them into production. Redo cleanly in-round once proven, or discard if the win is near zero (note dead ends and how hard they were tried).
- When blocked on architecture, build independent candidates and compare in hindsight.
- Protect fragile early ideas: don't abort on vague objections ("probably won't work", "feels messy"). Test with concrete falsifiable counterexamples and pivot on implementation failures (never on user goal); if debate loops without new data, stop talking and prototype.
- Skip prototyping on familiar, well-understood work.

### 2. Implement & Verify (Convergent)

- **Shrink entropy:** reconcile changes against the guidelines above.
- **Verify the real integrated runtime:** run typechecks/builds and inspect real rendered UI, logs, or non-mocked integration checks (green typechecks alone aren't enough). Re-run checks to zero after each fix; one bug often shadows another. Avoid nitty unit tests; keep only tiny fast checks for pure state machines and real failure boundaries (corrupt/legacy persisted data, migrations, live-reload/wire seams).
- **Fresh adversarial reviews to fixpoint:** hunt real bugs, races, boundary/state↔I/O seams, broken Chesterton's fences, weakened assertions, and simpler architectures (ignore nits; same-context self-review doesn't count). Review the _final_ diff you're shipping (after rebases/reverts/patches): if ≥1 real bug turns up, fix, re-verify, and re-review fresh until clean. Pivot after each review if needed.

Iterate Explore & Implement to near fixpoint; ignore nits.
