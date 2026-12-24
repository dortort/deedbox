# 0037. Tag-only deploys of the tested bytes

Status: accepted, 2026-12-24. Verification: **confirmed by documentation**.

## Context

Whoever controls the deploy chain controls the code every user runs.

## Decision

- `deploy.yml` runs on `v*` tags. It calls `ci.yml`, then publishes the artifact that `e2e` tested. Rollback: `gh workflow run deploy.yml -f tag=v1.2.3`. That run only starts the workflow again on the tag, so the tag-only rule holds.
- The `github-pages` environment allows only `v*`. The deploy job runs no repository dependency. The run stops before the build if a Google ID is missing or `VITE_CALENDAR` is not set. Every other build uses placeholders.
- `pnpm release` uses git-cliff to write `CHANGELOG.md` through a normal pull request; the maintainer pushes the tag. A separate job creates the release with attested zips.
- The site zip is the attested copy of the live site and works only at its address, because the publisher's IDs are compiled in. Self-hosters build the tagged source with their own values. The release notes and the guide say so.
- The domain is a repository setting. The site also holds `CNAME` and `.nojekyll`, which a workflow deploy ignores, so that the same files work when published from a branch. Hidden files are included in the Pages artifact.

## Evidence

| Source | Shows |
|---|---|
| <https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments> | rules match the run's `GITHUB_REF` |
| <https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site> | `CNAME` is ignored for workflow deploys |
| <https://docs.github.com/en/actions/concepts/security/github_token> | `GITHUB_TOKEN` events start no workflow, except `workflow_dispatch` and `repository_dispatch` |

## Rejected

- release-please: needs a long-lived credential
- Deploying a tag from a run on a branch: conflicts with the tag-only rule
- Rebuilding in the deploy job: ships untested bytes

## Consequences

- Owner tasks: make `main` the default branch, set the environment rule, variables, domain and DNS, the two Cloud projects, Search Console, brand verification and two-factor sign-in. Listed in `docs/release.md`.
