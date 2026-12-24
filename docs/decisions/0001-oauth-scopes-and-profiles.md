# 0001. OAuth scopes and one configurable build

Status: accepted, 2026-12-24. Verification: **confirmed by documentation**.

## Context

The public app must avoid restricted scopes, while a household hosting its own copy may want the full `drive` scope and Gmail import.

## Decision

- Public build requests `drive.file drive.appdata drive.install` at sign-in. `calendar.app.created` is requested only when the person turns on Calendar reminders.
- Client ID, API key, app ID, Drive scope, Calendar and Gmail import are build-time configuration (`VITE_*`). No runtime profile switch exists.
- Behaviour that only the `drive` scope allows (`drives.create`, watching the Inbox folder) is not built.
- An in-app disclosure immediately precedes each first scope request.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/guides/api-specific-auth> | `drive.file` covers files created with, opened with, or picked for the app; it is non-sensitive |
| <https://developers.google.com/workspace/drive/api/reference/rest/v3/drives/create> | `drives.create` accepts only `drive` |
| <https://developers.google.com/workspace/workspace-api-user-data-developer-policy> | disclosure must "accompany and immediately precede a request for user consent" |

## Rejected

- Full `drive` in the public build: restricted scope, and the token would reach the whole Drive
- Runtime profile toggle: ships restricted scope strings to everyone

## Consequences

- Every person other than a file's creator needs a grant for it (ADR 0002).
- CI builds a second bundle with every optional capability on, so gated code is still tested.
