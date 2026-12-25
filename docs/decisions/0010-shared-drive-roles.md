# 0010. Roles in shared drives, decided by capabilities

Status: accepted, 2026-12-24. Verification: **needs live-account check**. Covers spike 7.

## Context

A family often has relatives with personal Gmail accounts. Which role such an account can hold in a shared drive was an open question.

## Decision

- Assume that a personal account may hold any role when the organisation allows external members. This is an inference. Full access = `fileOrganizer` membership.
- UI is gated on each item's `capabilities` (`canShare`, `canTrash`, `canDelete`, `canEdit`, `canAddChildren`), never on role names.
- If member management on the drive is refused under `drive.file`, deep-link to Drive's Manage members screen and record the roster only.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/guides/about-shareddrives> | personal accounts "can be added as members if the organization permits external sharing" |
| <https://knowledge.workspace.google.com/admin/drive/set-up-shared-drives-for-your-organization> | external users on certain listed licences without shared drives can have any level, including Manager; personal accounts are not named |
| <https://developers.google.com/workspace/drive/api/guides/manage-sharing> | who may share files and folders |

## Rejected

- Treating Gmail relatives as viewers: that rule covers an organisation's own under-licensed users

## Consequences

- If a personal account is refused as Content manager, the invite says so and the household uses My Drive mode or Partial access.
- Partial access on a folder may be refused to Content managers; the message names the drive setting.
- Live check: a Gmail member as Content manager, and `permissions.*` with `fileId = driveId`.
