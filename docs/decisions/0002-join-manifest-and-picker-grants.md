# 0002. Collaborator access through a join manifest and Picker

Status: accepted, 2026-12-24. Verification: **needs live-account check**. Covers spike 1.

## Context

`drive.file` grants are per user, per file. Picking a folder grants the folder object, not its contents, and the owner's app cannot see files a collaborator adds.

## Decision

- Each member has a manifest `_system/access/<memberId>.json` listing every item ID in their scope. The invite links to `/app/#/join/<manifestId>`.
- Picker opens with `setFileIds(manifest)`, then with the ungranted IDs, multi-select, at most 100 IDs a batch.
- Any client that creates an item adds its ID to every manifest it can write whose scope covers the item. A catch-up job reconciles this, so a crash loses nothing.
- Every open compares manifest and accessible items and shows "N items need access" with one button. After a pick, each returned ID is fetched directly.
- Fallbacks: Drive's Open with menu (ADR 0011), then `setParent` browsing.
- With the `drive` scope there is no Picker step: the manifest is read and the household opens.
- 403 `appNotAuthorizedToFile` and 404 are one state: needs access or no longer available.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/picker/reference/picker.docsview.setfileids> | files the user cannot access are excluded from the view |
| <https://developers.google.com/workspace/drive/picker/reference/picker.docsview.setparent> | "Don't combine this setting with setEnableDrives or setFileIds" |
| <https://developers.google.com/workspace/drive/picker/reference/picker.pickerbuilder.setappid> | app ID is required for `drive.file` |
| <https://eghuro.cz/posts/google-drive-file-picker-folder-empty-list/> | tested: a picked folder lists as empty |
| <https://issuetracker.google.com/issues/330555392> | owner cannot see a collaborator's uploads through the same app |

## Rejected

- Picking the shared folder once: does not cover children
- All IDs in the invite link: long, and stale after the first upload
- A service account owning the files: needs a backend

## Consequences

- The design keeps the file count low; see ADR 0014.
- Local test of the real library: 400 IDs (14,877-character URL) reached Google's application layer, 500 returned HTTP 400.
- Live check: folders in a `setFileIds` view, select-all, phone layout, and browsers that block third-party cookies.
