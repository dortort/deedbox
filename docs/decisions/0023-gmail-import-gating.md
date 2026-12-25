# 0023. Gmail import is built, and absent from the public bundle

Status: accepted, 2026-12-24. Verification: **confirmed by documentation**.

## Context

`gmail.readonly` is restricted. Adding it unverified would put a warning and a 100-user cap on the public app.

## Decision

- `VITE_GMAIL_IMPORT` defaults to `off`. The feature, scope string and CSP host are then absent from the bundle, and CI asserts that.
- Query: `has:attachment filename:pdf after:<epoch seconds>` plus an OR group of senders and the plus-address. Domains and Gmail addresses are sent coarsely and matched exactly in the browser. A list too long for a query is left out of it. Blocks apply only in the browser, because the coarse query would also drop mail that the list does not name.
- Identity is `messageId:partId`, then the checksum. Each Gmail account has its own token client. Mails are read four at a time and filed one by one, from the oldest, so the time of the last one says how far it got. The next search begins 30 days before that and leaves out the mails that were looked at, because a mail that somebody takes out of the spam folder keeps its old date. Both belong to a version of the rules: other rules start again, and the identities keep that from adding anything twice.
- Files in the trash count as imported. Once Drive has deleted them for good, new rules can bring them back.
- Rules, results and cursor belong to one person, one household and one account. Tokens live in the memory of one tab for an hour, and only a click opens Google's window.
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
- Live check: a search for an address with a plus, the rate limits, and the consent screen of the restricted scope.
- Open: whether Google would waive the yearly security assessment for an app with no server.
