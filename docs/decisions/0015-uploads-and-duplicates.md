# 0015. Two upload paths and checksum duplicate detection

Status: accepted, 2026-12-24. Verification: **needs live-account check**.

## Context

Documents reach 5 GB, must stay byte for byte, and must not be created twice on retry.

## Decision

- Multipart for app JSON. Resumable with one `PUT` of the `File` through XHR for documents; resume with `Content-Range: bytes */size`.
- IDs are pre-generated, so a retry returns 409 instead of a second file.
- Two documents and six other requests at once. Full-jitter retry, 1 to 32 seconds, 6 tries, on 429, 5xx and rate-limit 403.
- Duplicates: SHA-256 with Web Crypto before upload for files up to 50 MB, against cached `sha256Checksum`; otherwise after upload.
- Files already in Drive (a large upload, a Drive copy, the extension, another person's file) are compared before filing by `sha256Checksum`, then `md5Checksum`, from the cache. The Inbox shows "Already filed in" with Delete or File anyway, and bulk accept leaves them out.
- Set `originalFilename` at create. Never request a Google Workspace type.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/guides/manage-uploads> | single-request resumable is preferred; sessions last a week |
| <https://developers.google.com/workspace/drive/api/guides/create-file> | 409 on retry with a pre-generated ID |
| <https://developers.google.com/workspace/drive/api/reference/rest/v3/files> | checksum fields |

## Rejected

- Fixed chunks: more requests for nothing
- The batch endpoint: no media support
- An MD5 library: Drive also returns SHA-256

## Consequences

- The accepted types and the 5 GB cap are interface rules from the registry.
- Live check: `Location` and `Range` readable on a real session; otherwise restart the session.
