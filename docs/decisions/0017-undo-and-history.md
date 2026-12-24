# 0017. Undo by patch, history from Drive revisions

Status: accepted, 2026-12-24. Verification: **needs live-account check**.

## Context

The spec makes Drive's revision history the undo.

## Decision

- Immediate undo writes the previous register values as a new patch.
- A History panel lists revisions for people who can edit, downloads one, compares registers locally, and restores chosen values as a new patch. On 403 it sets `keepForever`, retries, and clears it afterwards.
- Autosave waits for 2 seconds idle, so 100 revisions last.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/guides/manage-revisions> | kept about 30 days or 100 revisions; blob download needs Keep Forever |

## Rejected

- `keepRevisionForever` on each write: 200-revision cap and storage cost
- Our own history files: duplicate Drive

## Consequences

- The panel says how long history lasts.
- Live check: whether the download rule is enforced and the flag can be cleared.
