import type { KnipConfig } from 'knip'

const config: KnipConfig = {
  entry: ['demos/*/index.ts'], // each demo's index.html loads its index.ts
  project: ['demos/**/*.ts'], // todos/ holds messy experiments; leave them out
  // slightly confusing config. We detect dead code just fine
  // this one's just to silence exported types and values that aren't used elsewhere but that are still used within their file
  // yelling on unnecessary exports is a bit noisy so we turn it off
  ignoreExportsUsedInFile: true,
}

export default config
