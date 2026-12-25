# 0003. Drive expiry reinforces app-enforced expiry

Status: accepted, 2026-12-24. Verification: **needs live-account check**. Covers spike 2.

## Context

Access for a named person must be able to end on a date. Drive offers `expirationTime` for that, but Google announces the feature for work and school accounts, not free personal ones.

## Decision

- `expiresAt` is always stored in `links.json` or `access.json` and enforced by a catch-up job at open.
- Eligible grants also send `expirationTime`: user or group, any role on a file, `reader` only on a folder, at most one year ahead.
- On `cannotSetExpiration` retry once without it and record `enforcedBy: 'app'`. One helper, `grantWithExpiry()`.
- The UI names who enforces the date. Default wording: "ends when a full member next opens Deedbox after this time".

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/guides/manage-sharing> | only user and group permissions; folders only with `reader` |
| <https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions> | "cannot be more than one year in the future" |
| <https://workspaceupdates.googleblog.com/2022/10/expiring-access-controls-google-drive.html> | "Not available to users with personal Google Accounts" |

## Rejected

- Trusting Drive alone: probably unavailable to the typical user
- Probing eligibility with a throwaway permission: the fallback already answers it

## Consequences

- Live check: what a free Gmail owner receives from the API, and how promptly a one-hour expiry fires.
