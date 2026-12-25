# 0034. MiniSearch, rebuilt in memory

Status: accepted, 2026-12-24. Verification: **confirmed by local experiment**.

## Context

Search runs on the device, over every record. Its index can be stored in IndexedDB or built anew each time.

## Decision

- `minisearch` 7.3.0, built from decrypted records at the first search and brought up to date before each one, so that opening a household does not wait for it. It is not stored.
- Only fields the registry declares and does not mark sensitive are indexed.
- Drive's `fullText` query is offered as "Search inside documents" when online.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/guides/ref-search-terms> | `fullText` matches whole tokens |

## Rejected

- Storing the index: a second sensitive copy, 124 ms to load against 328 ms to build
- FlexSearch: contains code generation the CSP blocks
- Fuse.js: scans everything per query

## Consequences

- A test asserts that no sensitive value appears in the serialised index.
