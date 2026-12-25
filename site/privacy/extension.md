---
title: Browser extension
order: 185
changes: [{ "date": "2026-12-25", "text": "New: the browser extension, what it can see, and where captures wait until they are in your Google Drive." }]
---

The extension is optional. It looks at a page only when you select its icon there and choose to capture something. It does not run on the pages you visit, and it does not know your browsing history. It has no access to your Google account and sends nothing to the publisher or anyone else.

| Data | Where it is kept | Seen by the publisher |
|---|---|---|
| Screenshots you take, named after the title of the page and the time | In the extension on your computer, until Deedbox has added them to your Google Drive or you remove them | No |
| Attachments you take from an open email in Gmail: the files, their names and their address in Gmail | The same | No |

While they wait, these files are not encrypted by Deedbox. Anyone who can use your browser profile can read them, like a file in your downloads folder. Removing the extension deletes them.

| Permission of the extension | Why |
|---|---|
| The current tab, after you select the icon (`activeTab`) | To take the screenshot, and to find the attachments of the open email |
| Run a script there (`scripting`) | To read the names and addresses of the attachments, and to fetch them with your own sign-in to Gmail, as a click on them would. The text of the email is not read |
| Addresses that end in `googleusercontent.com`, only if you allow it when asked | To fetch attachments that Gmail keeps there |

The extension hands over its files only to Deedbox at `deedbox.dortort.dev`. The browser refuses every other website, and the extension checks the address again. Deedbox then adds the files to the household that is open in that tab, where they are treated like any other upload.

The use of information received from Gmail by the extension follows the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use), including the Limited Use requirements. It is used only to save the files you choose, is not sold, and is not read by people.
