# 0021. Delete, leave and disconnect are three actions

Status: accepted, 2026-12-24. Verification: **confirmed by documentation**.

## Context

Deleting a household could also revoke the app's access, so that nothing is left. But revoking drops every scope and breaks the person's other households. In My Drive only a file's owner can trash it.

## Decision

- Delete means trash, when `capabilities.canTrash`. Otherwise the entry is marked `removed` and the owner's app trashes the file at its next open. `files.delete` is used only for link copies and app-data files.
- Delete household (owner): end links, remove every permission of other people, also those that Deedbox did not give, delete reminder calendar, trash the root, drop it from `prefs.json` and the cache.
- Others get Leave household. Disconnect is separate: delete app-data files, call `google.accounts.oauth2.revoke`, check it, and wipe local data in every case.
- The library reports success even when its request was blocked. The check is `about.get` with the old token, up to three times over ten seconds. A 401 means revoked. Anything else shows "Could not confirm" with a link to `myaccount.google.com/permissions`.
- Leaving deletes the person's reminder calendar before the household is dropped from `prefs.json`. Other people's calendars are removed by their own apps (ADR 0004).
- No ownership transfer. Removing a member lists the files they still own.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/identity/oauth2/web/reference/js-reference> | revoke drops all scopes |
| Local run of the live library | with the request blocked by the CSP, the callback still said `successful: true` |
| <https://developers.google.com/workspace/drive/api/guides/delete> | owner-only trash; emptied after 30 days |
| <https://developers.google.com/workspace/drive/api/guides/transfer-file> | transfer needs the recipient's consent |

## Rejected

- Revoking automatically with a household
- Posting to the revoke endpoint ourselves: Google's browser guide documents only the library method, and the check works for either
- `files.delete` on the root: removes the 30-day undo

## Consequences

- Deletion cannot promise to erase files other people own; the dialog says so.
