# 0005. Access tokens in memory, renewed only by a click

Status: accepted, 2026-12-24. Verification: **needs live-account check**. Covers spike 4.

## Context

A browser-only app gets one-hour tokens and no refresh token.

## Decision

- Google Identity Services token client behind one single-flight `Auth` module. Tokens live in memory only.
- `requestAccessToken` runs synchronously inside a click handler, with `prompt: ''` and `login_hint` after the first sign-in. Never at page load.
- Five minutes before `expires_in` ends, a non-modal "Keep working" button appears. On expiry or 401, requests wait, "Reconnect" appears, and each request replays once.
- A reload opens the cached vault with "Reconnect". The returned account must match the expected one. Missing scopes are detected with `hasGrantedAllScopes`.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/identity/oauth2/web/guides/use-token-model> | renew "from a user-driven event such as a button press" |
| <https://developers.google.com/identity/oauth2/web/reference/js-reference> | `prompt`, `login_hint`, error types |
| <https://developers.google.com/terms/api-services-user-data-policy> | undocumented APIs are not allowed |

## Rejected

- Authorization-code flow: needs a client secret and a server
- `prompt: 'none'`: still opens a popup
- Undocumented silent refresh in the library
- sessionStorage: a token must never be written to storage

## Consequences

- Local run of the live library: without a gesture the call fails with `popup_failed_to_open`. E2E launches Chromium without `--disable-popup-blocking` so this stays visible.
- Third-party-cookie blocking should not matter, because the popup is a top-level page (inference). Live check: Safari, Firefox, installed iPhone app.
