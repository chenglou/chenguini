# Project Setup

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
    "typescript/ban-ts-comment": ["error", {
      "ts-expect-error": true,
      "ts-ignore": true,
      "ts-nocheck": true
    }],
    "typescript/no-unsafe-type-assertion": "error",
    "typescript/no-unnecessary-type-assertion": "error",
    "no-eval": "error",
    "typescript/no-implied-eval": "error",
    "no-new-func": "error",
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

Some of these configs for preventing extra checks (e.g. erroring on checking a value is null when it can't be) are crucial to shrink the codebase back when a feature's cleaned away. See [engineering.md](./engineering.md#nullability) for handling nulls for example.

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
