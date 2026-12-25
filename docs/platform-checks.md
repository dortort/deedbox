# Platform checks

Some decisions rest on how Google, browsers and phones really behave, which the fake Google of the tests cannot show. This page is the checklist for finding out. Go through it before the first public release, and again for the rows of an area when it changes.

## What you need

- Two personal Google accounts of yours, A and B. Neither should hold anything important.
- One Workspace account, W, that may share outside its organisation.
- A deployed Deedbox whose Cloud project lists A, B and W as test users.
- An iPhone and an Android phone for the rows that name them.

Never use a real document or somebody else's address.

## How to run the probes

Sign in, then open **Settings**, **About**, **Platform checks**. Each row there is a probe. **Run all automatic checks** runs those that need nothing from you. The others ask for an address, a window or an answer. Probes only touch a folder named "Deedbox checks" and a calendar with the same name. **Clean up everything** deletes both.

For the second person, run `share` as A with the address of B, copy the link, and open it as B in another browser profile.

**Copy report** gives the results without names, addresses or IDs. Paste it below the table, then fill in the row: a date, and "yes", "no" or what you saw. A result that contradicts a decision needs a change to the decision first, then to the code.

## Checklist

A name in `code` is a probe.

| Decision | Question | Probe or manual step | A | B | W |
|---|---|---|---|---|---|
| [0002](decisions/0002-join-manifest-and-picker-grants.md) | Does the Picker grant folders in a `setFileIds` view, and 100 items at once? | `share` as A, then `picker` as B | | | |
| [0002](decisions/0002-join-manifest-and-picker-grants.md) | Is there a way to select all, and does it work on a phone? | Manual: run `picker` as B on a computer and on a phone, and note how many taps it takes | | | |
| [0002](decisions/0002-join-manifest-and-picker-grants.md) | Does the Picker open where third-party cookies are blocked? | Manual: run `picker` in Safari, in Firefox with strict protection and in a private Chrome window | | | |
| [0003](decisions/0003-time-boxed-access.md) | What does Google answer when a free account sets an end date? | `expiry` with the address of B | | | |
| [0003](decisions/0003-time-boxed-access.md) | How soon after a one-hour end is the access gone? | `expiry` again after the hour, then every 15 minutes until it is gone | | | |
| [0004](decisions/0004-calendar-reminder-mirroring.md) | Which tier does the console show for `calendar.app.created`? | Manual: Cloud console, Google Auth Platform, Data access | | | |
| [0004](decisions/0004-calendar-reminder-mirroring.md) | Does the reminder mail arrive, and at what hour for an all-day event? | `calendar-mail`, answered the next day | | | |
| [0004](decisions/0004-calendar-reminder-mirroring.md) | Does Google expand `BYSETPOS` as the app does? | `calendar-recurrence` | | | |
| [0005](decisions/0005-token-model-and-renewal.md) | Does a session renew in Safari, Firefox and the app installed on an iPhone, and how fast? | `renewal` in each of them | | | |
| [0007](decisions/0007-opt-in-ai-providers.md) | Do calls with a real key work for each provider? | Manual: for each provider, turn it on in Settings with your own key and choose Test | | | |
| [0007](decisions/0007-opt-in-ai-providers.md) | How good and how fast is reading on the device? | Manual: turn on each on-device tier, run the probe of decision 0008 and note the seconds | | | |
| [0008](decisions/0008-extraction-and-ask-protocol.md) | How many fields does each tier get right in the bundled samples? | `extraction`, once per tier | | | |
| [0009](decisions/0009-shared-drive-mode.md) | What is `canCreateDrives` for this edition? | `drives`. Note the Workspace edition | | | |
| [0009](decisions/0009-shared-drive-mode.md) | Does `changes.list` with `driveId` report the changes of a shared drive? | `shared-drive-changes` | | | |
| [0010](decisions/0010-shared-drive-roles.md) | Can a Gmail account be a Content manager, and do `permissions.*` accept the ID of a drive? | `shared-drive-members` as W with the address of B | | | |
| [0011](decisions/0011-drive-open-with.md) | Does Open with pass every selected file? | `open-with` | | | |
| [0011](decisions/0011-drive-open-with.md) | Can the app write into the folder where New was used? | Manual: in Drive, New, More, Deedbox, then create a household there | | | |
| [0012](decisions/0012-register-merge-and-outbox.md) | Can the page read Google's clock? | `date` | | | |
| [0013](decisions/0013-change-feed-and-cache.md) | Does the changes feed report a file after access is granted? | `changes` as B | | | |
| [0013](decisions/0013-change-feed-and-cache.md) | Can one person's app read the tags of another's? | `tags` as B | | | |
| [0015](decisions/0015-uploads-and-duplicates.md) | Can the page read `Location` and `Range` of an upload? | `upload` | | | |
| [0017](decisions/0017-undo-and-history.md) | Can an earlier version be downloaded only when it is kept forever? | `history` | | | |
| [0017](decisions/0017-undo-and-history.md) | Can "Keep forever" be taken away again? | `keep-forever` | | | |
| [0018](decisions/0018-cache-encryption-and-app-lock.md) | Does the app lock open with the phone's own unlock, and does the cache stay unreadable? | Manual: iPhone and Android phone, turn the lock on, close the app, open it again, then cancel the unlock once | | | |
| [0020](decisions/0020-share-links.md) | What does a signed-out visitor see for a `.dbx` file? | Manual: open a share link's Drive page in a private window, on a computer and on a phone | | | |
| [0022](decisions/0022-legacy-access.md) | How is the download of Inactive Account Manager laid out, and which waits can be chosen? | Manual: myaccount.google.com/inactive for the waits. For the layout, a Takeout export of the household folder | | | |
| [0023](decisions/0023-gmail-import-gating.md) | Does Gmail find mail to an address with a plus, and how many mails can be read before it asks to wait? | Manual: on a copy that you host with `VITE_GMAIL_IMPORT` on, connect A, send mail with a PDF to the email-in address, and import two years | | | |
| [0023](decisions/0023-gmail-import-gating.md) | What does Google show when a copy that it has not reviewed asks for `gmail.readonly`, and can people get past it? | Manual: on the same copy, connect A, which is a test user of the project, then take B off the list of test users and connect it. Note the warning, whether it can be passed, and what happens when the permission is left unticked | | | |
| [0024](decisions/0024-extension-without-oauth.md) | Does the extension still find attachments in Gmail, and follow the download? | Manual: file a PDF and a photo from a message in Gmail | | | |
| [0032](decisions/0032-mobile-scan.md) | Does edge detection find a document in real photos? | Manual: ten photos on each phone, of blank forms on light and dark tables, and note how many needed the corners moved | | | |
| [0033](decisions/0033-service-worker.md) | Does Android offer Deedbox in its share menu, and do shared files arrive? | Manual: install Deedbox on an Android phone, share two PDFs at once from another app while signed out, then sign in | | | |

## Reports

None yet.
