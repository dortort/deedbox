# 0035. One fake Google behind a local proxy

Status: accepted, 2026-12-24. Verification: **confirmed by local experiment**.

## Context

No live account exists here, and the real HTTP client must run in end-to-end tests.

## Decision

- `fake-google` is one stateful function `(Request) => Promise<Response>`. Vitest passes it as `fetch`.
- For Playwright the same function runs behind a local TLS server and a CONNECT proxy given to the browser context. Google hosts reach the fake; every other host is refused.
- Its router is built from trimmed Google discovery documents. Unknown methods or parameters throw, a token without a listed scope gets 403, and responses are checked against the schema.
- It models per-user, per-file grants, silent omission from lists, change logs, revisions, permission rules and expiry.
- Its contract suite also runs against a real account with `DEEDBOX_LIVE_TOKEN`, by hand, never in CI.
- Vitest in Node with `fake-indexeddb`; Playwright on Chromium desktop and Pixel 7; WebKit smoke tests on main and tags only. axe on every screen. Coverage gate 90% lines, 85% branches on `.ts` logic. Files that run only in a browser are excluded by name, each covered by a named spec.
- One `advance(ms)` moves the fake's clock and the browser's together, for expiry of links, tokens and access.

## Evidence

| Source | Shows |
|---|---|
| <https://www.googleapis.com/discovery/v1/apis/drive/v3/rest> | methods, parameters, scopes and schemas |
| <https://raw.githubusercontent.com/microsoft/playwright/main/docs/src/service-workers-js-python.md> | service workers are Chromium only |

## Rejected

- `context.route`: tried here, a disk-backed `File` sent by XHR arrives with a null body and upload progress stays 0
- MSW: its service worker collides with ours
- HAR recordings: need an account
- Visual regression and mutation testing: cost over value

## Consequences

- Proxy approach tried here in Chromium: 5,000,000 bytes arrived intact with progress events, CORS preflight and popups were real, and an unlisted host was refused.
- It also proves the claim that the app contacts no other host.
- The fake cannot prove Google's behaviour. In-app Platform checks and the manual checklist do that.
