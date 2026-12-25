# 0013. Change feed with a per-device cursor

Status: accepted, 2026-12-24. Verification: **needs live-account check**.

## Context

Each device follows Drive's change feed from a cursor. A cursor in the app-data folder would be shared by two devices, and one would skip changes the other consumed.

## Decision

- One cursor per vault per device, in IndexedDB, committed in the same transaction as the cache. There is no `sync.json`.
- Poll on open, on focus, and every 30 seconds while visible, from one tab (Web Lock).
- Rebuild with `getStartPageToken`, then a tag listing, then replay: on first open, on a cursor error, after a grant, and after 7 days.
- `removed` and `trashed` evict. `removed` reads "no longer available", never "deleted".
- Tags (`appProperties`) are an index; `page.json` is the truth. Every record and file carries the page ID, because a collaborator may not hold the parent folder.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/guides/about-changes> | "does not distinguish between loss of access and deletion" |
| <https://developers.google.com/workspace/drive/api/guides/limits> | quota per minute; no daily cap |
| <https://developers.google.com/workspace/drive/api/guides/properties> | 30 properties per app, 124 bytes each |

## Rejected

- Full listing at each poll: larger payload for the same quota
- `changes.watch`: needs a server

## Consequences

- Polling uses under 0.1% of a person's quota.
- Live check: which entries a `drive.file` app receives, and cross-user reading of tags.
