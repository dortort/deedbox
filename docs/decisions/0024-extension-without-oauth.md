# 0024. The extension captures, the app uploads

Status: accepted, 2026-12-24. Verification: **confirmed by local experiment**.

## Context

What the extension captures has to reach Drive. It cannot use the app's OAuth client: a Web client is bound to an HTTPS origin, and Chrome's own sign-in needs a second client.

## Decision

- The extension holds captured bytes in its own IndexedDB and opens the Deedbox tab, which pulls them through `externally_connectable` in 8 MiB base64 chunks and uploads through the normal Inbox path.
- Permissions: `activeTab`, `scripting`; optional host `https://*.googleusercontent.com/*`.
- Screenshot uses `captureVisibleTab`. Bulk upload opens `/app/#/add`. Gmail capture reads each attachment chip's `download_url`; if none is found, it says how to save the file by hand.
- An item is deleted only after the app acknowledges the Drive file ID. The extension ID is fixed by the manifest key.

## Evidence

| Source | Shows |
|---|---|
| <https://developer.chrome.com/docs/extensions/develop/concepts/messaging> | 64 MiB message limit; the page must start the exchange |
| <https://developer.chrome.com/docs/extensions/how-to/integrate/oauth> | a separate client type |
| <https://playwright.dev/docs/chrome-extensions> | persistent context for tests |

## Rejected

- A second OAuth client and uploader: duplication
- The Gmail API: restricted scope

## Consequences

- Tested here: message transfer, origin restriction, and a real `activeTab` screenshot.
- Live check: Gmail's current page structure and its download redirects.
