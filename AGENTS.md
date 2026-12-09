# Agent Instructions

- Mobile-only Expo React Native app; do not use a browser for verification.
- Full check suite: `pnpm run verify`, then `pnpm run doctor` when online.

## Commands

- `pnpm run verify`: lint, typecheck, unit tests, QA script tests, Android release config checks, and color-token checks. Needs no network.
- `pnpm test`: one Vitest run, then exit. `pnpm run test:watch` watches.
- `pnpm run typecheck`: TypeScript without emit.
- `pnpm run lint`: ESLint over `src`.
- `pnpm run doctor`: Expo Doctor. Needs the network. CI and `scripts/nightly-release.mjs` run it after `verify`.
- `pnpm run test:nightly`: tests for the release scripts and the workflow.
