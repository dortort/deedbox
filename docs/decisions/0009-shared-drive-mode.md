# 0009. Shared-drive vaults start from a folder the person picks

Status: accepted, 2026-12-24. Verification: **needs live-account check**. Covers spike 6.

## Context

`drives.create`, `drives.list` and `drives.get` need restricted scopes. `about.get` accepts `drive.file` and reports `canCreateDrives`.

## Decision

- Offer shared-drive mode when `about.get?fields=user,storageQuota,canCreateDrives` returns `canCreateDrives: true`. Missing or false means My Drive, with "use a shared drive someone else made" still available.
- The vault root is always a folder, never the drive itself. The person creates the drive in Google Drive, then picks a folder in it or uses New > Deedbox there. `driveId` comes from `files.get`.
- Everyone in the drive can read the whole vault. The wizard lists who already has access, asks the person to confirm that they get Full access and that the drive is used only for Deedbox, and adds them to the roster. The Full invite says that it covers the whole drive.
- Every files, changes and permissions call sends `supportsAllDrives=true` in both modes. Members use the drive's change log.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/reference/rest/v3/about/get> | accepts `drive.file` |
| <https://developers.google.com/workspace/drive/api/reference/rest/v3/drives/list> | needs `drive` or `drive.readonly` |
| <https://developers.google.com/workspace/drive/api/guides/about-changes> | a shared drive has its own change log |

## Rejected

- Picking the drive root: undocumented
- Converting a My Drive vault: not part of the first version
- Limiting access to the vault folder: access in a shared drive only widens further down the tree

## Consequences

- If `changes.list` with `driveId` is refused, sync falls back to a listing ordered by `modifiedTime`.
- The drift job compares drive membership with the roster, so a member added in Google Drive is noticed.
- Live check: the `canCreateDrives` value per Workspace edition, and `changes.list` with `driveId`.
