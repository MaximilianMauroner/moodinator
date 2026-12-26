# Agent Instructions

- Mobile-only Expo React Native app; do not use a browser for verification. Take screenshots from an emulator or simulator.

## Commands

- `pnpm run verify`: lint, typecheck, unit tests, QA script tests, Android release config checks, and color-token checks. Needs no network.
- `pnpm test`: one Vitest run. Also `pnpm run typecheck` and `pnpm run lint`.
- `pnpm run doctor`: Expo Doctor. Needs the network. When online, run it after `verify` for a full check. CI and `scripts/nightly-release.mjs` run it after `verify`.
- `pnpm run test:nightly`: tests for the release scripts and the workflow.
