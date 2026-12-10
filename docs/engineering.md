# Engineering

## Data Modeling

First and foremost: **eliminate state**, including tightening state-space cardinality (algebraic data types: sum types over product types, e.g. a tagged union instead of independent `loading`/`error`/`data` fields).

For irreducible state, model data structures and access patterns first. Remodel data when a feature requires it; do NOT incrementally tack fields on for convenience. During quick iterations with unknown access patterns, rough-patch data to unbottleneck hypotheses, then **always** run a final data solidification pass before finishing (unfinished shapes ship and rot). Do NOT optimize for fewer edits; remodeling at the data source lets types guide trivial downstream fixes.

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
- Default to immutability, but prefer mutability for scoped data, loops and large collections since reckless immutability thrashes perf/memory and forces worse architectural patches on top. Prefer tight, careful low-level engineering over layers of post-hoc high-level workarounds.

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

## Iteration

You can, but do not use enough of, small prototypes to validate your ideas. Start with quick, cheap, exploratory ways to gain confidence and/or to cut down on hypothesis space: temporary scaffold, debug helpers, repl. Make estimates and refine them through these quick iterations. Not enough cheap tries during the process!

Speaking of estimates: you also underestimate your ability to just directly write the final code, then come back and judge in hindsight. Sometime the devil's in the detail and you should do the full task instead of guesstimating. Action produces information. So your way of estimating works much better if you do a few prototypes or maybe even the final code instead of doubting either way. We've had success blitzing through and producing the final code MVP (ignoring hacks and bugs), gain holistic understanding, then do a second more diligent redo. You should feel free to do that whenever needed. If a decision's blocking you, build all the candidates (unmerged) and we'll compare in hindsight. You might even revise your own estimates after building them. Just don't lose the plot!

Put a long-running job's limits in its script, e.g. a timeout, a memory cap, and child processes that die with it (we've had orphaned children eat 40+ GB each!). When you launch long-running task, unless the task's scope and structure is certain (e.g. known tasks, repeated tasks, etc.), you should be checking back more often than you think. For example, for a training run, don't just launch and check every 30m. Check every other minute if you have to, for blowups and others, then do back offs when you're more certain that the task won't drift.

When a change makes passing tests fail, don't just go "regression bad!". First check whether those tests passed for the right reason. Some pass by accident (e.g. two bugs cancelling out), or the test itself is wrong. Also weight pass rates by real usage. 99.8% sounds great until you notice it's mostly trivial cases. And don't let one-off bug repros pile up. Every now and then, fold them into general or generated cases.

### Exploration

Exploratory work works better without overdosing subagents with context. Careful when setting overly concrete goals. Careful also not to have subagents over-critique details. Ideas start fragile and sometime wrong; they then pivot and pivot until the original problem isn't necessarily solved, but rendered unimportant compared to the new idea's value props. If you're handling exploratory tasks, do NOT give up early and view experiments too much in the scope of present day. Prevent subagents from prematurely reducing entropy through petty adversarial critiques. But if you feel we're drifting off to the deep end and confusing ourselves, then validate the general architecture first (again, through quick prototypes). Some early critiques are fine, and sometime crucial and dovetail with rapid iteration & cutting down bad exploration space; for example, concretely actionable/verifiable critiques, falsifiable hypotheses (as opposed to "this'll usually not work" which is sometime just cynicism and are "not even wrong", per Wolfgang Pauli). For actual correctness, early counterexamples obviously help, but those refutations, during explorations, should serve more as spawn new ideas and scope changes/pivots rather than invalidating the exploration.

When you write down a dead end, also write down how hard it was tried. A quick attempt nobody checked doesn't prove much, and someone might want to reopen it later.

## Refactors

Traditional refactors minimize diff size out of archaic concerns like typing speed. Under AI, treat code like IR/assembly and compile fresh: do the full, deep change holistically as if the desired feature were written from scratch, without superficial incrementalism or glue code bridging legacy shapes (unless that legacy code is still running in production).

That said, if the old code was faster or handled more cases, find out why before replacing it. Maybe it did something right you should snatch back.

## Project Setup

A quick iteration & verification loop is important especially for AI now. To that end, we use nuanced TypeScript + linting to essentially monkeypatch the type system into a mostly correct one, while dropping slow checks (e.g. hook rules, even on oxlint) and stylistic engineering theater that distract AI.

Big items that make TypeScript "unsound" or dangerous:
- `any` (use `unknown` as the sound escape hatch when a value truly needs runtime narrowing)
- unsound assertions (`as T`, non-null `!`) and unchecked type predicates
- non-exhaustive or redundant `switch` / conditional branches (over/under-coverage in pattern matching)
- dynamism around object fields (e.g. add/remove field, unchecked index access, reading keys as raw strings)

We type check with `bun check`, Bun's built-in checker. Since it and oxlint's type-aware mode (whose `oxlint-tsgolint` brings its own TypeScript) cover checking, a project usually doesn't need the `typescript` package at all. If a tool you use still needs TypeScript's programmatic API or `tsserver`, install TypeScript 6 under the `typescript` package name for that tool. TypeScript 7 ships neither.

When `package.json` has a `check` script, a bare `bun check` runs that script instead. So inside the script itself, call `bun check --no-script`, or the script calls itself.

Concretely, for TS config:

```jsonc
"strict": true,
"noUncheckedIndexedAccess": true,
"noImplicitReturns": true,
"noImplicitOverride": true,
"noUnusedLocals": true,
"noUnusedParameters": true,
"exactOptionalPropertyTypes": true,
"allowUnreachableCode": true, // we allow this because our editor settings use "source.fixAll", which fixes everything on save. But then temporarily dead code gets removed during iteration, which sucks. So we replace this with oxlint's "no-unreachable" rule, which isn't auto-fixed
"noFallthroughCasesInSwitch": true,
"noPropertyAccessFromIndexSignature": true, // life-saver
```

For linting, we use `oxlint` + `oxlint-tsgolint` for AI verification loop perf:

```jsonc
{
  "plugins": ["typescript", "oxc", "promise"], // only add plugins whose checks are intentional. Others might be noisy for AI
  "options": {
    "denyWarnings": true // keep diagnostics labeled as warnings, but still fail the check
  },
  "rules": {
    "typescript/prefer-ts-expect-error": "error",
    "typescript/no-unnecessary-type-assertion": "error",
    "no-unreachable": "error", // we use this instead of typescript's "allowUnreachableCode" (see tsconfig)
    "typescript/no-explicit-any": "error",
    "typescript/no-unsafe-assignment": "error",
    "typescript/no-unsafe-argument": "error",
    "typescript/no-unsafe-call": "error",
    "typescript/no-unsafe-return": "error",
    "typescript/prefer-promise-reject-errors": "error",
    "promise/no-callback-in-promise": "error",
    "typescript/no-unsafe-member-access": "error",
    "typescript/prefer-nullish-coalescing": ["error", {
      "ignorePrimitives": { "boolean": true }
    }],
    "typescript/strict-boolean-expressions": ["error", {
      "allowNullableBoolean": true,
      "allowString": false // disable `!myString` (`!myNullableString` is already disabled by default)
    }],
    "typescript/switch-exhaustiveness-check": ["error", {
      "allowDefaultCaseForExhaustiveSwitch": false,
      "considerDefaultExhaustiveForUnions": true, // allows an explicit `default:` catch-all on unions; set false if every new union member must force an update
      "requireDefaultForNonUnion": true
    }],
    "typescript/no-unnecessary-condition": ["error", {
      "allowConstantLoopConditions": true
    }],
    "no-unused-expressions": ["error", {
      "allowTernary": true,
      "allowShortCircuit": true
    }]
    // "typescript/no-base-to-string": "error", // enabled by default as a warning in oxlint --type-aware (turned into an error by denyWarnings). Prevents "[object Object]" and blocks accidental String(id) / template coercion on opaque non-string IDs
  }
}
```

Some of these configs for preventing extra checks (e.g. erroring on checking a value is null when it can't be) are crucial to shrink the codebase back when a feature's cleaned away. See early section for handling nulls for example.

Recommended alias in package.json as e.g.:

```jsonc
"scripts": {
  "check": "bun check --no-script && oxlint --type-aware yourSourceFolder && knip",
}
```

Use Knip to find unused files, exports, types, dependencies, and binaries. The config's straightforward, with one nuance below:

```ts
// knip.config.ts
import type { KnipConfig } from 'knip'

// Test files are in `ignore` so their imports don't count as "usage", flagging exports used only by test files as unused.
// Tradeoff: dead code & exports within test files won't be detected. See: https://github.com/webpro-nl/knip/issues/1374. This is acceptable
const config: KnipConfig = {
  entry: ['src/client.ts', 'scripts/**/*.ts'],
  ignore: [
    '**/*.test.ts', // Exclude tests so their imports don't count as "usage"
  ],
  // slightly confusing config. We detect dead code just fine
  // this one's just to silence exported types and values that aren't used elsewhere but that are still used within their file
  // yelling on unnecessary exports is a bit noisy so we turn it off
  ignoreExportsUsedInFile: true,
}

export default config
```
