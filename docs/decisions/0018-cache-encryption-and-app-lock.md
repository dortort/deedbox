# 0018. Encrypted cache, with a WebAuthn-released key when locked

Status: accepted, 2026-12-24. Verification: **needs live-account check**.

## Context

A shared or lost device must not expose the vault. The spec asks for a key released by WebAuthn where supported.

## Decision

- Every cached record and file is AES-256-GCM ciphertext under a random cache key. One code path in all cases.
- App lock on with PRF: only the key wrapped by HKDF of the PRF output is stored. App lock on without PRF: a verification gate, labelled a screen lock and not encryption. App lock off: a non-extractable `CryptoKey` in IndexedDB, and the UI says the device lock is the protection.
- PRF support is decided by an actual `get()` that returns 32 bytes.
- Files shared to the app while it is locked or closed wait unencrypted in a second database, because the service worker has no key. They move into the encrypted cache at the next unlock, and the lock screen shows their number.
- Sign-out wipes both, in every tab. The key has an ID that each write checks in its own transaction, so work that was under way cannot fill the cache again. A lost passkey means wipe, sign in, rebuild.

## Evidence

| Source | Shows |
|---|---|
| <https://webkit.org/blog/15865/webkit-features-in-safari-18-0/> | PRF in Safari 18 |
| <https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/CredentialsContainer.json> | PRF support table |

## Rejected

- Encrypting only when the lock is on: two code paths
- Trusting `getClientCapabilities`: it reported PRF where none existed

## Consequences

- 3,000 records decrypted in 18 ms here.
- Live check: iPhone and Android devices.
