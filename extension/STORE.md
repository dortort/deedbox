# Chrome Web Store

What the publisher enters in the developer dashboard. Nothing here is done by a script, and no build publishes the extension.

## Before the first upload

The store signs with a key of its own, and the ID of the extension follows from that key. The app must know the ID.

1. Run `pnpm build`. Upload `dist-meta/deedbox-extension.zip` as a new item, and leave it as a draft. If the store refuses the `key` in the manifest, take that line out of the manifest in a copy of the zip for this one upload.
2. In the dashboard, open **Package**, then **View public key**. Put that key into `extension/key.pub`, between the two lines that are there. The key in the repository only gives test builds a fixed ID. Its private half was not kept.
3. Compare the ID in the dashboard with the one that Settings links to after another `pnpm build`.
4. Release the app with this key first, then submit the extension from the same version. Until it is published, the link in Settings leads to a page that does not exist.

Later versions: upload the zip of the release. Its version comes from the tag, and the store refuses a version twice.

## Listing

| Field | Text |
|---|---|
| Name | Deedbox |
| Summary | From the manifest |
| Category | Tools |
| Language | English |
| Website | `https://deedbox.dortort.dev/` |
| Support | `https://deedbox.dortort.dev/docs/browser-extension/` |
| Privacy policy | `https://deedbox.dortort.dev/privacy/#browser-extension` |

Description:

> Save what you find in the browser to your household's records.
>
> - Take a screenshot of the tab you are looking at: a confirmation, a statement, a warranty page.
> - Save the attachments of an email that is open in Gmail, without downloading them first.
> - Collect several things, then send them all to Deedbox at once.
>
> Everything arrives in the Inbox of your Deedbox household, which is a folder in your own Google Drive. The extension keeps its copy until Google Drive has confirmed the file, so nothing is lost if you close the tab.
>
> The extension works only when you select its icon. It has no access to your Google account, contains no advertising or analytics, and sends nothing to its publisher. You need a Deedbox household, which is free at deedbox.dortort.dev. The source code is open.
>
> Deedbox is not made or endorsed by Google. Gmail, Google Drive and Chrome are trademarks of Google LLC.

Pictures: the icon of 128 px from the zip, and at least one screenshot of 1280 × 800 px. Use invented names and documents in it.

## Privacy practices

Single purpose:

> Captures a screenshot of the current tab or the attachments of the open email when the user asks for it, and hands them to the Deedbox web app, which saves them.

| Permission | Justification |
|---|---|
| `activeTab` | Access to the one tab in which the user selects the icon, to take a screenshot of it or to find the attachments of the email it shows. |
| `scripting` | Runs a function of the package in that tab, after the user has chosen "Attachments from this email", to read the names and addresses of the attachments and to fetch them. |
| `https://*.googleusercontent.com/*` (optional) | Gmail can redirect a download to this address. It is requested only when that happens and the user chooses "Allow and try again". |

Remote code: no. All code is in the package.

Data that is collected. The form also counts what stays on the user's computer:

| Kind | Answer |
|---|---|
| Personal communications | Yes: attachments of an email that the user chooses to save |
| Website content | Yes: screenshots and attachments that the user chooses to save |
| Everything else, including web history, location and user activity | No |

All three statements are true and can be confirmed:

- Data is not sold or transferred to third parties, outside of the approved use cases.
- Data is not used or transferred for purposes that are unrelated to the single purpose.
- Data is not used or transferred to determine creditworthiness or for lending.

Note for the review:

> The extension does nothing by itself. To try it, open any page, select the icon and "Screenshot this tab". To see the file arrive, choose "Send 1 item to Deedbox" and sign in there with any Google account.
