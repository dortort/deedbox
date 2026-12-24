# 0004. Reminders mirror into an app-created Google Calendar

Status: accepted, 2026-12-24. Verification: **needs live-account check**. Covers spike 3.

## Context

Nothing runs while the app is closed, so Google must deliver reminder mail. Google does not state the verification tier of `calendar.app.created`.

## Decision

- Opt-in per person, for full-access members. One calendar per vault per person; its ID is kept in `prefs.json`, because `calendarList.list` does not accept the scope.
- All-day events with `useDefault: false` and email overrides only: `P0D` = 0 minutes, `P7D` = 10080. A pop-up would fire at midnight.
- Deterministic event ID `db` + 40 hex characters of SHA-256(vaultId|pageId|reminderId). Content hash in `extendedProperties.private.vfHash`. Reconcile by list, then insert, patch or delete, serially. 409 becomes a patch; 404 and 410 on delete count as success.
- Monthly on day 29 to 31: `FREQ=MONTHLY;BYMONTHDAY=28,..,d;BYSETPOS=-1`. Yearly on 29 February: `FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1`. The in-app date function clamps the same way. The series starts at the next open occurrence, so one marked done is not mailed again.
- A tag build fails unless `VITE_CALENDAR` is set to `on` or `off` explicitly. It may be `on` only once the Cloud Console shows the scope as non-sensitive or verification has passed. `on` is the default for development and tests only. The site's Calendar text follows the same flag.
- Each person's app removes its own calendar: when leaving a household, and by an offer at start when the household is gone or the role is no longer full. The stored calendar ID is dropped only after the delete succeeds or returns 404 or 410, because nothing else can find the calendar.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/calendar/api/auth> | what the scope permits; no tier given |
| <https://developers.google.com/workspace/calendar/api/v3/reference/events> | override range 0 to 40320 minutes, at most 5; ID alphabet a-v, 0-9 |
| <https://support.google.com/cloud/answer/13464018> | an unverified sensitive scope brings the unverified-app screen and a 100-user cap for the whole app |
| <https://www.rfc-editor.org/rfc/rfc5545.txt> | invalid recurrence dates are ignored, so a plain rule skips short months |

## Rejected

- `calendar.events`: wider than needed
- Timed 9:00 events: drift across time zones
- Storing Google's event IDs in the page record: they differ per member
- `on` by default in releases: a wrong guess about the tier would cap the app at 100 users

## Consequences

- In-app reminders work with Calendar off.
- An event deleted in Google Calendar returns at the next open; a missing calendar (404/410) turns mirroring off and asks.
- The request is made in context, so a sensitive tier would show the warning screen only to people who enable Calendar. The 100-user cap would still apply to the app.
- Someone who lost access keeps getting mail until they next open Deedbox. The dialogs say so.
- Live check: console tier, whether mail arrives, the hour at which mail for an all-day event arrives, `BYSETPOS` expansion.
