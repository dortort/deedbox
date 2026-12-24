# 0023. Gmail import is built, and absent from the public bundle

Status: accepted, 2026-12-24. Verification: **confirmed by documentation**.

## Context

`gmail.readonly` is restricted. Adding it unverified would put a warning and a 100-user cap on the public app.

## Decision

- `VITE_GMAIL_IMPORT` defaults to `off`. The feature, scope string and CSP host are then absent from the bundle, and CI asserts that.
- Query: `has:attachment filename:pdf after:<epoch seconds>` plus an OR group of senders and the plus-address. Wildcard domains are sent coarsely and matched exactly in the browser. Domain blocks apply only in the browser.
- Identity is `messageId:partId`, then the checksum. Each Gmail account has its own token client. Concurrency 4, resumable.
- Without the flag, email-in and scanners use Drive import through Picker.

## Evidence

| Source | Shows |
|---|---|
| <https://support.google.com/cloud/answer/13464325> | restricted scope list |
| <https://developers.google.com/workspace/gmail/api/guides/filtering> | date strings are Pacific time |
| <https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages> | `partId` is immutable |

## Rejected

- Runtime toggle: ships the scope to everyone
- `gmail.metadata`: no search query, no bodies

## Consequences

- Self-hosting households must choose an External project, not Personal mode, which allows one account.
- Open: whether Google would waive the yearly security assessment for an app with no server.
