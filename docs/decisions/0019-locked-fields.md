# 0019. Locked fields with Web Crypto and a recovery sheet

Status: accepted, 2026-12-24. Verification: **confirmed by local experiment**.

## Context

Sensitive fields may be encrypted under a household passphrase, with no crypto library.

## Decision

- A random 256-bit field key is wrapped twice in `vault.json`: by PBKDF2-HMAC-SHA-256 (600,000 iterations, 16-byte salt, passphrase of at least 15 characters) and by HKDF of a random 160-bit recovery code.
- A locked register replaces `v` with `e: {k, n, c}`: AES-256-GCM, additional data `deedbox/field/v1\0vaultId\0pageId\0fieldKey`, plaintext padded to 64-byte blocks.
- Service account numbers are sealed like fields, with the key `account/<accountId>/number`.
- Turning it on rewrites sensitive fields and account numbers, regenerates the saved Family summary with locked values printed as "Locked", and then deletes the older revisions of every file it rewrote. Records that become readable later are treated the same way by a job. Sensitive values in Inbox extraction files are sealed the same way. They never enter the search index, calendar text, activity or Ask.
- Changing the passphrase rewraps the key. Excluding someone who knew it makes a new key and re-encrypts. The old key stays in `vault.json`, wrapped under the new one, until no register uses it and 30 days have passed, so an interrupted run or a late write loses nothing.
- The recovery sheet carries the code as text and QR. The person retypes one group before the feature turns on.

## Evidence

| Source | Shows |
|---|---|
| <https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html> | 600,000 iterations |
| <https://pages.nist.gov/800-63-4/sp800-63b.html> | 15-character minimum |
| <https://developers.google.com/workspace/drive/api/reference/rest/v3/revisions/delete> | the last revision cannot be deleted |

## Rejected

- Argon2id: needs a shipped WASM library
- Deriving the field key from the passphrase directly: no recovery, full re-encryption on change

## Consequences

- Partial collaborators cannot read `vault.json`, so their manifest says whether locked fields are on. Those fields show "Locked" and are read-only for them; otherwise their app would write plain text.
- Summaries and ZIPs already downloaded keep the values. Setup says so.
- Losing both passphrase and sheet loses the fields; setup says so.
