# 0017. Undo by patch, history from Drive revisions

Status: accepted, 2026-12-24. Verification: **needs live-account check**.

## Context

A wrong edit must be reversible, also days later. Drive keeps earlier versions of a file, but only for a while, and not each of them can be downloaded.

## Decision

- Immediate undo writes the previous register values as a new patch.
- A History panel lists revisions for people who can edit, downloads one, compares registers locally, and restores chosen values as a new patch. On 403 it sets `keepForever` and retries.
- Google documents that `keepForever` cannot be set back to false, and that only deleting the version undoes it. So a version is kept only when somebody opens it, and opening the panel later deletes versions of that record that were kept and were replaced more than 30 days ago. Drive would have removed them by then.
- Drive counts the 30 days from when newer content came, not from when the version was written. A record that was stable for a year keeps its old values for 30 days after a wrong edit, so the panel judges each version by the time of the next one.
- Autosave waits for 2 seconds idle, so 100 revisions last.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/guides/manage-revisions> | kept about 30 days or 100 revisions; blob download needs Keep Forever |
| <https://www.googleapis.com/discovery/v1/apis/drive/v3/rest> | a version is "automatically purged 30 days after newer content is uploaded" |
| <https://developers.google.com/workspace/drive/api/reference/rest/v3/revisions> | `keepForever` holds for at most 200 revisions of a file |

## Rejected

- `keepRevisionForever` on each write: 200-revision cap and storage cost
- Our own history files: duplicate Drive
- Deleting a kept version right after reading it: looking at the past would destroy it

## Consequences

- The panel says how long history lasts, and lists no version that was replaced longer ago than that.
- A version that was opened stays in Drive past its time until the panel is opened for that record again. The guide says so.
- Live check: whether the download rule is enforced.
