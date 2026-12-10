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
- Bad (weak): `type SortedRows = Row[]` if callers can still push unsorted rows. Use `readonly` or an opaque constructor, or enforce the invariant at the producer instead.
- Bad (leaky): forcing every renderer to take `StackedRowsFromThisOneLayoutHelper` (when they only need `{ row, y }[]`). Don't encode a single helper's algorithm into app-wide types.

DO NOT prematurely optimize data for performance at the cost of simplicity:
- Avoid caching unless proven necessary (see Caching).
- Compute derived data ephemerally in the local scope where it is used, then let it go. Do NOT store derived fields on the object/state holding their inputs; that turns a computation into state with lifetime & invalidation problems.
- Keep a single source of truth. Do NOT denormalize or add auxiliary fields you can compute on the fly unless you have measured proof.
- Keep fewer, flatter data structures, and colocate same-lifetime values in the same object so they are created and deleted together. Avoid splitting one fact across 2+ places (false degrees of freedom).
- Default to immutability, but prefer mutability for scoped data, loops and large collections since reckless immutability thrashes perf/memory and forces worse architectural patches on top. Prefer tight, careful low-level engineering over layers of post-hoc high-level workarounds.

When behavior varies by a dimension (e.g. browser, feature flag, mode), collect it into one place at the boundary and resolve it once instead of scattering local conditionals.

Do NOT write defensive code (`foo?.bar?.baz`) inside typed internals; let upstream bugs fail loudly so they get fixed at the source. Put defensive checks only at genuinely untrusted boundaries (user input, network), and don't overdo it.

Use tagged unions, records and tuples for heterogeneous domains. Use arrays for homogeneous domains (linear scans on small arrays win on cache locality). Prefer Map and Set last, when you truly need `O(1)` access over a large amount of data. Code like C.

Data structures tier:
- Tagged unions
- Record/tuple
- Array
- Map/Set

Orient data structures to match your hot access pattern. If you have `folders: Map<folderName, Set<imageId>>` and frequently ask "which folders contain this image?", build an inverted index (`imageToFolders: Map<imageId, Set<folderName>>`) upfront instead of scanning all folders per lookup.

For local refactors, remodel in one shot and let types fix callsites. For persisted userdata, migrate eagerly at the earliest entry boundary with frozen versioned schemas (see `data-migration.md`); for live multi-version production databases, add the new schema alongside the old, dual-write & backfill, switch reads, then drop the old schema.

### String

Avoid stringly-typed data; strings are almost as bad as `any` and `unknown`. Represent parsed values as structured types upstream rather than repeatedly parsing, splitting, or regexing the same string (if you still need the raw string, **widen** the structured type. This means you over-trimmed upstream). Use opaque/branded types for IDs so they aren't manipulated as raw strings. Do NOT build hot-loop composite keys by concatenating strings (e.g. `` `${id}-${index}` `` allocates per lookup).

Prefer zero-copy views, e.g. `{ start, end }`, over copying substrings when multiple passes slice or group the same source text; materialize strings only at print/measure/render time. If the source is already a list of chunks, carry views into those chunks instead of flattening them (e.g. a code editor token points at the source range for `user.name` rather than storing `['user', '.', 'name']` and rejoining it for highlighting, search, and wrapping).

### Nullability

Typing nullable strings:
- The string's actually non-nullable: do NOT add nullability.
- String's nullable, with no valid `''` state (e.g. optional non-empty nickname, or username when logged out): use `string | null`. Bare `string` (with `''` as `null`) matches the cardinality `1 + (n - 1)`, but hides the absent case from the type checker so callsites silently pass it through. Use a branded `NonEmptyString | null` only when the value is mostly passed through untouched (otherwise good reusable generic string operations would drop the brand and this creates wrapper churn which is a bigger evil than mismatched cardinality).
- String's nullable, with valid `''` state: `string | null`

Do the same analysis for arrays and others.

Do NOT add unnecessary nullables to types (including suspiciously optional object fields and arguments). Future readers cannot tell whether the extra state was meaningful or defensive over-coverage, making it hard to remove.

## Control Flow

First and foremost: **eliminate control flow**.

Resist future-proofing with generic helpers if you've only encountered one instance of the logic. The more abstract it gets, the bigger the risk for vagueness. The more indirection there is, the more the reader has to mentally compute the chain of generic logic to understand the callsite. This also closes off cleaner situation-specific algorithms and naming. Keep it local first. Generalize later when there are more real uses.

A good helper should create _local_, not global, "shape" pressure. Quick test: if you removed the helper tomorrow, would you only delete one adapter, or would you have to remodel your app state and control flow? If only the adapter breaks, the helper fits. If the whole app now has to carry the helper's shape around, the API is too prescriptive.

**The best control flow is no control flow**. Every branch is an evil that might not be necessary. No branching means catering to the worst-case, which enables static & uniform reasoning, enables predictable runtime cost, avoids hiding bugs that need to be discovered & debugged later on due to state explosion, etc. **Take this seriously**

Do not patch bad perf by hiding them behind obscure control flows, e.g. nested ifs & lazy imports. These often obscure the root degradation. The reason to prefer making systems with even latency and throughput (like shaders or real-time systems), is that they're branchless, predictable, uniform-cost; they automatically cover tail cases _and_ lower code complexity and iteration complexity (fewer ifs to test). So before adding more conditionals, empirically check if catering to the worst case is good enough.

Branches and caches often lower the cost of golden scenarios while raising the cost of worst-case scenarios; **these should be reached for last**. We don't want to reduce a 4ms frame to 1ms while increasing it to 10ms in the worst case (a frame drop).

So try to cater to worst-case frame latency first, though not only. A slight worst-case regression can be fine for a real gain, and a best-case gain that barely adds complexity is usually worth taking. And if the worst case can't improve and still misses a UX threshold (say it still drops frames), improve the best case too.

For performance, careful not to reward hack against JIT heuristics, since browser JITs are moving targets. If you need that level of perf, aim for the stable heuristics, like stable types, good allocation patterns and brutalist C-like code. E.g. forcing a number array to hold only floats instead of a mix of ints and floats, or filling one preallocated buffer instead of allocating per item (measure though. No perf theatrics when optimizing). Leave comments for JIT tricks. Although stable types (numbers, fixed object shapes) are less about JIT and more about general good coding practice.

Avoid excessive asyncs. If needed, at least spot the asyncs that need to go together, and wrap them in a group with Promise.all. Prefer top-down control flow. E.g. don't do one `configLoaded.then(...)`, one `dataLoaded.then(...)`, then some shared `maybeStart()` / `if (fooReady && barReady)` handshake if what you really mean is "wait for both, then start".

Aggressively prefer `switch` over `if/else`, when possible (e.g. union values). Get those exhaustiveness coverages. Write conditions like a functional language with pattern matching:
- Do: `switch (payload.type) { case 'image': return handleImage(payload); case 'text': return handleText(payload); }`
- Don't: `if (payload.type === 'image') { handleImage(payload); } else if (payload.type === 'text') { handleText(payload); }`
- Don't: `const dispatch = { image: handleImage, text: handleText }; dispatch[payload.type](payload)`

The latter's especially prominent (using objects as dynamic dispatch tables). It's overly cute, wrecks static analysis, and cannot vary the value (function)'s shape

Loop invariants are extremely underutilized in reasoning. Understanding what doesn't change makes each iteration easy to verify, and makes static parts easier to lift outside of the loop.

With while loops, make progress/index advancement intuitive. It's usually more general/powerful, and thus more troublesome, than regular loops. Model it as much as possible as regular loops without contorting yourself (you probably used `while` instead of `for` for a good reason).

Not all code reuse is good. Before extracting similar calls into helpers, consider whether the redundant work is actually a manifestation of a control flow that didn't properly compute the shared part before the downstream usage sites.

Avoid iterators if regular loops work. They hide extra work and allocs
A single forEach or map over data is fine. filter + map or map + filter are too. But more than that, you're not saving on conciseness; convert to regular loops.
Avoid `reduce` in most cases except for simple cases like summing up numbers. Using reduce, especially with objects, likely means the data modeling is wrong. Likewise with `flatMap` most of the time.

Usually, O(n^2) or O(nm) are fine if n and m are bounded by the domain, e.g. images per job (~4) × collections (~tens) = ~hundreds. It's not fine when one n or m are user data that grows unboundedly (10k jobs, feed items). Watch out for bounded-looking inner loops that get nested inside an unbounded outer loop and repeated across the system — each instance is cheap but 4 repetitions × 10k jobs × 18 re-renders adds up. If you encounter O(n^3), then you're either doing interesting mathy things or you're likely modeling your product data wrong.

Between monkey-patching data vs control flow, the latter is the lesser evil, but still, don't do it.

Quick test for a patch: describe the fix in one sentence. A proper fix sounds like a rule of the domain, e.g. "February has 29 days in leap years". A patch sounds like a rule about the inputs that failed, e.g. "if the date is 2024-02-29, skip the check". If the proper rule's too costly, say what simpler assumption you're making instead, and when it's wrong.

### Exceptions

Exceptions are non-local control flow. They cause invalid states. Avoid them, apart from 2 cases:
- _Do_ throw when something is unrecoverable. Use it the same way some languages use `panic`
- _Do_ throw instead of silently hiding big invariant violations, e.g. when a React context is only supposed to be used in certain paths, or when a DOM node that's guaranteed to be present is missing. Silencing those end up making you propagate e.g. a null value, making your app state look much bigger than it actually is. See the early `null` section

If the error is actually expected and recoverable, don't throw; model with regular data/control flow. When using APIs that throw, try & catch them early.

### Model The Dependency Order Directly

If two parts of your app depend on the same upstream fact, derive both from that fact. Don't make the program rediscover dependencies it already knows.

Reactive systems, event-driven systems, and DOM-driven code often do black-box theater here: one part "emits", "updates", or "writes to the DOM", and another part tries to recover info later. This hides order and precedence, then later someone has to reconstruct them from timing, subscription order, or DOM reads. DOM-related layout especially causes this problem: `getBoundingClientRect`, `ResizeObserver` and others should be considered escape hatch hacks exemplary of such unclear control flow/ordering. Unfortunately, a giant ecosystem of APIs rely on DOM layout and thus call these. If you're able to e.g. hand-roll layout logic, doing so might be worthwhile.

- don't update an animated card's DOM position, then measure the DOM somewhere else to drive a sibling effect. Compute the card position once, then feed both the DOM styles and the sibling effect from it.
- don't fire several events and let downstream listeners reconstruct which state won. Put that ordering logic in one place that sees the relevant state, then feed the result downstream.

Your app is more of a white box than these systems pretend. Keep the ordering logic in one place. If something has to be messy, let it be visibly messy in one place instead of spread across listeners, effects, and DOM reads.

## Caching

Modern computing's much cheaper than memory. Recompute instead of storing the result. Computing, being ephemeral, avoids lifetime issues. If you have to cache, consider it more as a temporary acceleration structure, like in dynamic programming. Here are some notable exceptions:
- DOM, because they're genuinely expensive. We have a dedicated DOM caching section in [ui.md](./ui.md).
- truly expensive computations after real measurements
- computations with stable input identity, real reuse, bounded cache size

Careful with what counts as the input. It includes stuff the call doesn't pass in, e.g. a web font that finishes loading later, which changes every width you cached for it.

React recommends useMemo and useCallback, but actually, try avoiding them.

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
- `any`
- `unknown` (although this one we allow, as an ok escape hatch)
- over/under-cover switch & if statements (aka non-exhaustive pattern matching, in FP theory)
- dynamism around object fields (e.g. add/remove field, read key as string)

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

For linting, we prefer the `oxlint` + `oxlint-tsgolint` npm packages for AI verification loop perf. But the recs below work for eslint too:

```jsonc
"plugins": ["typescript", "oxc", "promise"], // only add plugins whose checks are intentional. Others might be noisy for AI
"options": {
  "denyWarnings": true, // keep diagnostics labeled as warnings, but still fail the check
},
"prefer-ts-expect-error": "error",
"no-unnecessary-type-assertion": "error",
"no-unreachable": "error", // we use this instead of typescript's "allowUnreachableCode" (see tsconfig)
"@typescript-eslint/no-explicit-any": "error",
"@typescript-eslint/no-unsafe-assignment": "error",
"@typescript-eslint/no-unsafe-argument": "error",
"@typescript-eslint/no-unsafe-call": "error",
"@typescript-eslint/no-unsafe-return": "error",
"prefer-promise-reject-errors": "error",
"promise/no-callback-in-promise": "error",
"@typescript-eslint/no-unsafe-member-access": "error",
"@typescript-eslint/prefer-nullish-coalescing": ["error", {
  "ignorePrimitives": { "boolean": true },
}],
"@typescript-eslint/strict-boolean-expressions": ["error", {
  "allowNullableBoolean": true,
  "allowString": false, // disable `!myString` and `!myNullableString`
}],
"@typescript-eslint/switch-exhaustiveness-check": ["error", {
  "allowDefaultCaseForExhaustiveSwitch": false,
  "considerDefaultExhaustiveForUnions": true,
  "requireDefaultForNonUnion": true,
}],
"@typescript-eslint/no-unnecessary-condition": ["error", {
  "allowConstantLoopConditions": true,
}],
"no-unused-expressions": ["error", {
  "allowTernary": true,
  "allowShortCircuit": true,
}],
// "@typescript-eslint/no-base-to-string": "error", // enabled by default in oxlint. Prevents showing string [object Object]. This also lets us construct IDs from strings, without letting these IDs be subject to string manipulations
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
