# 0018. Encrypted cache, with a WebAuthn-released key when locked

Status: accepted, 2026-12-24. Verification: **needs live-account check**.

## Context

A shared or lost device must not expose the vault. Where the browser supports it, WebAuthn should release the key.

## Decision

- Every cached record and file is AES-256-GCM ciphertext under a random cache key. One code path in all cases.
- App lock on with PRF: only the key wrapped by HKDF of the PRF output is stored. App lock on without PRF: a verification gate, labelled a screen lock and not encryption. App lock off: a non-extractable `CryptoKey` in IndexedDB, and the UI says the device lock is the protection.
- PRF support is decided by an actual `get()` that returns 32 bytes.
- The cache key is made once per sign-in and never changes when the lock goes on or off, so nothing has to be encrypted again. The page can use the stored key but not export it, so a second copy lies beside it, wrapped by another key that cannot be exported. Turning the lock on wraps that copy with the passkey and deletes the rest.
- Locking means loading the page again, because nothing else empties the memory of a tab. The screen is covered at once. The reload waits for whatever has asked the browser to warn before leaving, such as an upload.
- Each tab asks for the passkey after a reload, and no tab hands the key to another. All of them lock together.
- Turning the lock off needs the passkey too. A new passkey gets a new user ID, because a synced password manager would otherwise replace the one that another device locks with.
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
- A browser may keep deleted database entries on its disk until it tidies up. For a while after the lock goes on, somebody who reads the raw disk could find the old key there. Encryption of the device covers that.
- A lock ends the Google session of the tab, because the token is only in its memory. What is cached can be read again at once; saving needs Reconnect.
- Live check: iPhone and Android devices.
