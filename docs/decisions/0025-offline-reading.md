# 0025. Offline is read-only, with critical documents kept

Status: accepted, 2026-12-24. Verification: **confirmed by documentation**.

## Context

The spec asks for offline reading of all records and a fixed set of documents.

## Decision

- Records and documents live in IndexedDB; only the app shell is in Cache Storage.
- Document types flagged `offline` in the registry are cached automatically, others when opened. Files over 20 MB are skipped. Above 500 MB, evict least recently used, critical ones last.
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
