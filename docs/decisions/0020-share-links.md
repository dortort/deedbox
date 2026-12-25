# 0020. Share links are permissions on a copy

Status: accepted, 2026-12-24. Verification: **confirmed by documentation**.

## Context

A link must be revocable without touching the original. Trashing a file does not cut off people it was shared with.

## Decision

- `files.copy` into `_system/links/<linkId>/`, with the permission on the copy: a named reader (with notification), or anyone with the link, not discoverable.
- Revoke and expiry share one idempotent `endLink()`: delete the permission first, then `files.delete` the copy if allowed, else mark it `pendingDelete` for its owner.
- When somebody is removed or loses full access, the links they have made end too. A copy that nobody else can open yet stays on the list of what needs access, and its link ends once access is given.
- Named recipient is the default. A named link is refused for someone who already has access.
- A passphrase link uploads a `.dbx` envelope: `DBX1`, salt, iterations, IV, AES-256-GCM with the 36-byte header as additional data; name and type inside. Cap 50 MB. The passphrase is generated, shown once and never stored.
- Recipients open it at `/unlock/`, a static page with `connect-src 'none'` and no sign-in. Output is a download, never rendered.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/guides/delete> | others can still access a trashed file |
| <https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions/create> | notification rules |
| <https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto> | secure contexts only |

## Rejected

- Sharing the original: exposes later edits
- A self-decrypting HTML file: not guaranteed a secure context, and teaches people to type secrets into attachments
- Key in the URL fragment: the link alone would open the file

## Consequences

- Overdue links show red until ended. No access alerts exist.
- Live check: how Drive presents a `.dbx` to a signed-out visitor.
