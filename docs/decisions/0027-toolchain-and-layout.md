# 0027. Monorepo, toolchain and pins

Status: accepted, 2026-12-24. Verification: **confirmed by local experiment**.

## Context

Several implementers work in parallel, and the build must be reproducible.

## Decision

- pnpm 12.30.1 workspaces: `app`, `site`, `registry`, `extension`, `fake-google`, `e2e`. `scripts/` holds build and repository scripts. Packages export TypeScript source; there is no package build step.
- TypeScript 7.1.2 strict, Vite 8.4.5, Vitest 5.1.2, Playwright 1.66.1, oxlint 1.99.0 with `oxlint-tsgolint`, Prettier 3.10.3. Node 24 in CI, 22.18 or later locally. Scripts run on Node's type stripping.
- Exact versions, frozen lockfile, one-day release-age gate, no build scripts unless allowed.
- `fake-google` is a package of its own because two test runners share it, and `e2e` because it tests the built site as a whole.

## Evidence

| Source | Shows |
|---|---|
| <https://typescript-eslint.io/users/dependency-versions/> | supports TypeScript below 6.1 only |
| <https://pnpm.io/supply-chain-security> | release-age gate |

## Rejected

- ESLint with typescript-eslint: incompatible with TypeScript 7
- Biome: missed 2 of 7 floating promises, and a dropped promise can be a lost write
- Turborepo, Nx: no benefit at this size

## Consequences

- Google API clients live in `app/src/google`; the extension does not call Google, so they need no package.
