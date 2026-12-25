# 0012. Per-field merge with a persisted outbox

Status: accepted, 2026-12-24. Verification: **confirmed by local experiment**.

## Context

Drive v3 has no conditional write. A loop that reads, merges, uploads and checks still loses an edit when another client's slow upload lands after the check.

## Decision

- Every mergeable value is a register `{v, t, by}`; collections are maps keyed by ID. One generic `merge(a, b)` serves every JSON document.
- Later `t` wins, then `by`, then canonical JSON of the whole register. Where the kinds of node differ, a fixed rank decides (register, object, array or scalar, missing), which keeps the merge associative. `t = max(now + server offset, replaced t + 1 ms)`. A delete is a tombstone, purged after 90 days.
- A patch goes to an IndexedDB outbox first and leaves it only when a check at least 60 seconds after the upload finds it covered. An upload must end within 30 seconds of the read it was merged with. Waiting for a sign-in, a free connection or another try counts, so a refused upload is merged again instead of repeated.
- A write that others build on (a new folder ID, a new field key) waits until that check has passed, then uses the winning value.
- Values that change for different reasons are separate registers: order, removal, reminder state and account numbers are not part of the file, reminder and account entries.
- Merge reports registers where the local value lost, so the UI can offer it back.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/guides/v2-to-v3-reference> | `etag` has no v3 equivalent |
| <https://www.googleapis.com/discovery/v1/apis/drive/v3/rest> | no precondition on `files.update` |
| <https://raw.githubusercontent.com/jgraph/drawio/dev/src/main/webapp/js/diagramly/DriveClient.js> | v2 `If-Match` needs stale-ETag workarounds |

## Rejected

- Drive v2 `If-Match`: undocumented for uploads
- Lock files: no atomic create by name
- A CRDT library: complexity for form fields

## Consequences

- Simulation, 5,000 hostile runs: lost edits in 4,999 with no check, 4,839 with an immediate check, 0 with the delayed check.
- In a record, `connections`, `reminders`, `files` and `accounts` are maps, not lists. A reminder stores `doneThrough`, the last occurrence done, and not when it was done, so a repeating one keeps its original date.
