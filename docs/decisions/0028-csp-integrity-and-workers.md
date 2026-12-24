# 0028. CSP meta tag, integrity and blob workers

Status: accepted, 2026-12-24. Verification: **confirmed by local experiment**.

## Context

GitHub Pages sends no custom headers. Workers loaded from a URL ignore the page's meta policy.

## Decision

- One module, `scripts/csp.ts`, produces the app policy and a strict subset for site pages.
- Every worker starts through `spawnWorker()`: a blob module that imports the real script, which inherits the policy. Lint bans `new Worker(` elsewhere. The service worker stays small and dependency-free because nothing can cover it.
- A build plugin writes `integrity` on the entry files and an import map with integrity for lazy chunks, whose hash is in `script-src`.
- Google Picker's dialog rules ship in our stylesheet, because its inline style is blocked.
- If `window.top !== window.self`, the app shows only a link to open itself in a tab.

## Evidence

| Source | Shows |
|---|---|
| <https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers> | blob workers inherit the creator's policy |
| <https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/script/type/importmap> | integrity in import maps |
| <https://www.w3.org/TR/CSP3/> | `frame-ancestors` is ignored in a meta tag |
| <https://developers.google.com/workspace/drive/picker/guides/web-picker> | the API key must also allow `https://docs.google.com/*` |

## Rejected

- `style-src 'unsafe-inline'`
- A hash of Google's inline style: changes with their releases
- Trusted Types: a Google release could break sign-in

## Consequences

- Verified in Chromium: a plain worker reached an unlisted host, a blob worker did not; a tampered chunk was refused.
- Integrity does not protect against a compromised host, since the page carries the hashes. The security page says so.
- Tests allow exactly two CSP reports: the inline styles of Google Identity Services and Picker.
