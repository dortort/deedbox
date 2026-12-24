# 0017. Undo by patch, history from Drive revisions

Status: accepted, 2026-12-24. Verification: **needs live-account check**.

## Context

The spec makes Drive's revision history the undo.

## Decision

- Immediate undo writes the previous register values as a new patch.
- A History panel lists revisions for people who can edit, downloads one, compares registers locally, and restores chosen values as a new patch. On 403 it sets `keepForever` and retries.
- Google documents that `keepForever` cannot be set back to false, and that only deleting the version undoes it. So a version is kept only when somebody opens it, and opening the panel later deletes versions of that record that were kept and are older than 30 days. Drive would have removed them by then.
- Autosave waits for 2 seconds idle, so 100 revisions last.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/guides/manage-revisions> | kept about 30 days or 100 revisions; blob download needs Keep Forever |
| <https://developers.google.com/workspace/drive/api/reference/rest/v3/revisions> | `keepForever` holds for at most 200 revisions of a file |

## Rejected

- `keepRevisionForever` on each write: 200-revision cap and storage cost
- Our own history files: duplicate Drive
- Deleting a kept version right after reading it: looking at the past would destroy it

## Consequences

- The panel says how long history lasts, and lists no version older than that.
- A version that was opened stays in Drive past its time until the panel is opened for that record again. The guide says so.
- Live check: whether the download rule is enforced.
