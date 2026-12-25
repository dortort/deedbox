# Decisions

Each record holds the context, the choice, its evidence and what was rejected. "Confirmed by local experiment" means the behaviour was run in this repository's build environment, without a Google account. Items that need a live account are probed by the app's Platform checks screen and listed in [the manual checklist](../platform-checks.md).

| No. | Decision | Spike | Verification |
|---|---|---|---|
| [0001](0001-oauth-scopes-and-profiles.md) | OAuth scopes and one configurable build |  | confirmed by documentation |
| [0002](0002-join-manifest-and-picker-grants.md) | Collaborator access through a join manifest and Picker | 1 | needs live-account check |
| [0003](0003-time-boxed-access.md) | Drive expiry reinforces app-enforced expiry | 2 | needs live-account check |
| [0004](0004-calendar-reminder-mirroring.md) | Reminders mirror into an app-created Google Calendar | 3 | needs live-account check |
| [0005](0005-token-model-and-renewal.md) | Access tokens in memory, renewed only by a click | 4 | needs live-account check |
| [0006](0006-default-reading-tier.md) | Default document reading: pdf.js, Tesseract and a small static-embedding model | 5 | confirmed by local experiment |
| [0007](0007-opt-in-ai-providers.md) | Opt-in AI providers behind one method | 5 | needs live-account check |
| [0008](0008-extraction-and-ask-protocol.md) | Schema-constrained extraction and a shared Ask loop | 5 | needs live-account check |
| [0009](0009-shared-drive-mode.md) | Shared-drive vaults start from a folder the person picks | 6 | needs live-account check |
| [0010](0010-shared-drive-roles.md) | Roles in shared drives, decided by capabilities | 7 | needs live-account check |
| [0011](0011-drive-open-with.md) | Drive's Open with and New menus as a grant path | 8 | confirmed by documentation |
| [0012](0012-register-merge-and-outbox.md) | Per-field merge with a persisted outbox |  | confirmed by local experiment |
| [0013](0013-change-feed-and-cache.md) | Change feed with a per-device cursor |  | needs live-account check |
| [0014](0014-activity-log-files.md) | One activity file per member |  | needs live-account check |
| [0015](0015-uploads-and-duplicates.md) | Two upload paths and checksum duplicate detection |  | needs live-account check |
| [0016](0016-schema-versions.md) | Upcast on read, fence through vault.json |  | confirmed by documentation |
| [0017](0017-undo-and-history.md) | Undo by patch, history from Drive revisions |  | needs live-account check |
| [0018](0018-cache-encryption-and-app-lock.md) | Encrypted cache, with a WebAuthn-released key when locked |  | needs live-account check |
| [0019](0019-locked-fields.md) | Locked fields with Web Crypto and a recovery sheet |  | confirmed by local experiment |
| [0020](0020-share-links.md) | Share links are permissions on a copy |  | confirmed by documentation |
| [0021](0021-deletion-and-disconnect.md) | Delete, leave and disconnect are three actions |  | confirmed by documentation |
| [0022](0022-legacy-access.md) | Legacy access is a guided checklist and a printable kit |  | confirmed by documentation |
| [0023](0023-gmail-import-gating.md) | Gmail import is built, and absent from the public bundle |  | confirmed by documentation |
| [0024](0024-extension-without-oauth.md) | The extension captures, the app uploads |  | confirmed by local experiment |
| [0025](0025-offline-reading.md) | Offline is read-only, with critical documents kept |  | confirmed by documentation |
| [0026](0026-ui-stack.md) | Preact, signals, CSS Modules and native elements |  | confirmed by local experiment |
| [0027](0027-toolchain-and-layout.md) | Monorepo, toolchain and pins |  | confirmed by local experiment |
| [0028](0028-csp-integrity-and-workers.md) | CSP meta tag, integrity and blob workers |  | confirmed by local experiment |
| [0029](0029-feature-self-registration.md) | Features register through the file system |  | confirmed by local experiment |
| [0030](0030-type-registry-format.md) | Type registry: one JSON file per category |  | confirmed by documentation |
| [0031](0031-pdf-zip-markdown.md) | PDF, ZIP, Markdown and vCard |  | confirmed by local experiment |
| [0032](0032-mobile-scan.md) | Scan with the phone's camera and our own TypeScript |  | needs live-account check |
| [0033](0033-service-worker.md) | Hand-written service worker |  | confirmed by local experiment |
| [0034](0034-search-index.md) | MiniSearch, rebuilt in memory |  | confirmed by local experiment |
| [0035](0035-testing-and-fake-google.md) | One fake Google behind a local proxy |  | confirmed by local experiment |
| [0036](0036-ci-pipeline.md) | CI: build once, test each tree once |  | confirmed by documentation |
| [0037](0037-release-and-deploy.md) | Tag-only deploys of the tested bytes |  | confirmed by documentation |
| [0038](0038-website-generator.md) | A small site build of our own |  | confirmed by local experiment |
| [0039](0039-licence-commits-and-contributions.md) | Licence, commits and sign-off |  | confirmed by documentation |

## The eight spikes

Eight questions about Google and browsers had to be answered before the first code was written. The records call them spikes.

| Question | Record | Outcome without a live account |
|---|---|---|
| 1. Second user's Picker grant on a shared folder | 0002 | A folder pick does not cover its contents. Join manifest and exact-file Picker. |
| 2. `expirationTime` on a user permission | 0003 | Probably unavailable to personal accounts. App-enforced, Drive-reinforced. |
| 3. Calendar notifications and scope tier | 0004 | Email overrides documented; tier unstated. Opt-in, behind a flag. |
| 4. Token renewal with third-party cookies blocked | 0005 | Renewal is a popup from a click; cookies should not matter. |
| 5. Extraction quality by tier | 0006, 0007, 0008 | Small model benchmarked. Language-model quality unmeasured. |
| 6. `canCreateDrives` under `drive.file` | 0009 | The scope is accepted. The value per edition is unmeasured. |
| 7. Role of a personal account in a shared drive | 0010 | Probably any role: inferred from the rule for other unlicensed external users. Personal accounts are not named. |
| 8. Open with grants access | 0011 | Google's error guide names it as the remedy. |
