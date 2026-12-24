# 0014. One activity file per member

Status: accepted, 2026-12-24. Verification: **needs live-account check**.

## Context

Drive cannot append, and under `drive.file` every new file needs a grant from every other member.

## Decision

- Live file `_system/activity/<memberId>.jsonl`, created with the vault for the owner and at invite for others.
- Flush reads, unions by event ID, sorts by `(t, id)` and uploads, through the ADR 0012 outbox: after 10 seconds idle, at 20 events, or when the tab hides.
- At 512 KB the older half moves to `<yyyy-mm>.<memberId>.jsonl`.
- Private view history uses the same code on `views.jsonl` in the app-data folder. Partial collaborators see a feed derived from Drive metadata.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/guides/api-specific-auth> | access is per file |
| <https://www.googleapis.com/discovery/v1/apis/drive/v3/rest> | uploads replace content; no append |

## Rejected

- Monthly live files, as in the spec's layout: a new grant per member per month
- One shared file: every writer contends

## Consequences

- Monthly names are used for archives only.
