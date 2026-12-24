# 0037. Tag-only deploys of the tested bytes

Status: accepted, 2026-12-24. Verification: **confirmed by documentation**.

## Context

Whoever controls the deploy chain controls the code every user runs.

## Decision

- `deploy.yml` runs on `v*` tags and by dispatch on a tag. It calls `ci.yml`, then publishes the artifact that `e2e` tested. Rollback: `gh workflow run deploy.yml --ref v1.2.3`.
- The `github-pages` environment allows only `v*`. The deploy job runs no repository dependency. A tag build fails if a Google ID is missing or `VITE_CALENDAR` is not set.
- `pnpm release` uses git-cliff to write `CHANGELOG.md` through a normal pull request; the maintainer pushes the tag. A separate job creates the release with attested zips.
- The site zip is the attested copy of the live site and works only at its address, because the publisher's IDs are compiled in. Self-hosters build the tagged source with their own values. The release notes and the guide say so.
- The domain is a repository setting; no `CNAME` file. Hidden files are included in the Pages artifact.

## Evidence

| Source | Shows |
|---|---|
| <https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments> | rules match the run's `GITHUB_REF` |
| <https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site> | `CNAME` is ignored for workflow deploys |
| <https://docs.github.com/en/actions/concepts/security/github_token> | `GITHUB_TOKEN` events start no workflow |

## Rejected

- release-please: needs a long-lived credential
- A tag input for rollback: conflicts with the tag-only rule
- Rebuilding in the deploy job: ships untested bytes

## Consequences

- Owner tasks: make `main` the default branch, set the environment rule, variables, domain and DNS, the two Cloud projects, Search Console, brand verification and two-factor sign-in. Listed in `docs/release.md`.
