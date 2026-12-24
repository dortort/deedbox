# 0036. CI: build once, test each tree once

Status: accepted, 2026-12-24. Verification: **confirmed by documentation**.

## Context

Minimise CI usage: one pull request per milestone, fail fast.

## Decision

- `ci.yml` runs on pull requests, pushes to `main` and `workflow_call` (tags). On pull requests and tags, job `check`: commits, format, lint, types, unit and integration tests with coverage, build, upload. Job `e2e` tests that artifact.
- A push to `main` runs one job with only what the pull request did not cover: the reproducible-build comparison and WebKit smoke tests. It first checks that the merged pull request passed on the same git tree, and runs everything if not. Branches must be up to date before merging, so a rebase merge keeps the tree.
- Tags run in full, because the version is compiled in and those bytes ship.
- Superseded runs are cancelled. Only the pnpm store and the pinned model file are cached. The browser is installed each run.
- Changes limited to root Markdown and licence files skip `e2e` through a job condition. Actions are pinned by commit SHA.
- Implementers run `pnpm verify` before pushing.

## Evidence

| Source | Shows |
|---|---|
| <https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-jobs-with-conditions> | a skipped job reports success |
| <https://raw.githubusercontent.com/microsoft/playwright/main/docs/src/ci.md> | caching browsers is not recommended |
| <https://docs.github.com/en/rest/commits/commits#list-pull-requests-associated-with-a-commit> | finds the merged pull request of a commit |
| <https://docs.github.com/en/actions/reference/security/secure-use> | pin to a full SHA |

## Rejected

- A cache entry keyed by tree hash: caches made on a pull request are not visible on `main`
- Path filters on the workflow: leave required checks pending
- Sharding, containers: repeat setup

## Consequences

- Shard only if `e2e` passes five minutes.
- The build must work with placeholder Google IDs.
