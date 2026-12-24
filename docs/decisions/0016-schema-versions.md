# 0016. Upcast on read, fence through vault.json

Status: accepted, 2026-12-24. Verification: **confirmed by documentation**.

## Context

Under `drive.file` the person who migrates may lack grants for some records, so no sweep is ever complete.

## Decision

- Each read runs pure `n -> n+1` functions that keep stamps.
- The first full member on a new build raises `vault.json.schema`. A build that meets a higher schema than its own turns read-only and offers a reload.
- That member's app then rewrites old records through the normal write path.
- Version 1 ships with no migrations and one synthetic migration in tests. Added fields and registry changes do not raise the schema.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/guides/api-specific-auth> | per-file access |

## Rejected

- One blocking bulk migration: cannot reach ungranted files

## Consequences

- Rolling back a release after a migration is safe, because the older build stops writing. This is reasoning from first principles; an integration test with two schema versions must prove it.
