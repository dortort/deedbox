# 0025. Offline is read-only, with critical documents kept

Status: accepted, 2026-12-24. Verification: **confirmed by documentation**.

## Context

The spec asks for offline reading of all records and a fixed set of documents.

## Decision

- Records and documents live in IndexedDB; only the app shell is in Cache Storage.
- Document types flagged `offline` in the registry are cached automatically, others when opened. Files over 20 MB are skipped. Above 500 MB, or when the disk is full, evict least recently used, critical ones last. A critical document makes way only for another critical one that somebody has opened, never for one the job keeps by itself: the two would take turns for ever.
- Once a household is open and online, the service worker caches every screen and the document viewer, because a document is of no use without them. Text recognition is left out for its size.
- `navigator.storage.persist()` is requested from a click after the first save. Edit controls are disabled offline.

## Evidence

| Source | Shows |
|---|---|
| <https://web.dev/articles/persistent-storage> | ask for persistence from a click, not at load |
| <https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria> | seven-day eviction without interaction |

## Rejected

- An offline edit queue: no stated need; the outbox already retries an interrupted save

## Consequences

- iPhone users are prompted to add the app to the Home Screen.
- 500 MB is a judgement call.
