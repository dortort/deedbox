---
title: Browser extension
section: guides
order: 340
summary: Save a screenshot of a web page or the attachments of an email in Gmail to your household, without downloading them first.
---

The Deedbox extension for Chrome on a computer collects what you find in the browser: a confirmation page, a statement on the website of your bank, the PDFs in an email. You send it all to your household when you are ready.

```video /media/browser-extension/a-screenshot-and-the-attachments-of-an-email-reach-the-inbox.mp4
A screenshot and the attachments of an email collected in the extension, sent to Deedbox and waiting in the Inbox.
```

The extension has no access to your Google account or your household. It hands files to Deedbox in a tab, and Deedbox adds them to your Google Drive.

## Install it

1. Open **Settings** in Deedbox and find **Browser extension**.
2. Select **Get the extension**, then add it from the Chrome Web Store.
3. Select the puzzle piece beside the address bar and pin Deedbox, so that its icon is always in sight.

Settings offers the extension only where it works, which is Chrome and related browsers on a computer. It works with `deedbox.dortort.dev`. A copy of Deedbox at [another address](/docs/self-hosting/) needs its own build of the extension.

## Take a screenshot

1. Open the page, and scroll to the part you want to keep.
2. Select the Deedbox icon, then **Screenshot this tab**.

The picture shows what you see in the tab, not the parts further down. It gets the title of the page and the time as its name. Browsers do not let extensions capture their own pages, such as the settings or the Chrome Web Store.

## Save the attachments of an email

1. Open the email in Gmail.
2. Select the Deedbox icon, then **Attachments from this email**.

The extension takes the attachments that the open email shows. Those that wait already are left out.

If Gmail keeps the attachments at another address of Google, the extension asks for permission to fetch from there. Select **Allow and try again**, and confirm the question of Chrome. You can take this permission back at any time in the settings of the extension.

If it finds no attachments, or cannot fetch one, download the attachment in Gmail and choose **Upload files**. Google changes Gmail now and then, and the extension may need an update before it can read the new page.

![The popup of the extension with a screenshot and two attachments waiting, and the button Send 3 items to Deedbox](/media/browser-extension/popup-light.webp)

## Send everything to Deedbox

What you capture waits in the extension, also when you close the browser. The number on the icon says how much. Select the cross beside an item to remove it.

1. Select the Deedbox icon, then the button that sends them, such as **Send 3 items to Deedbox**. A tab with Deedbox opens.
2. Sign in if Deedbox asks you to. The upload then starts by itself.
3. Select **Go to the Inbox** to file the documents.

![Deedbox in a tab, which has added the three items, with a link to the Inbox](/media/browser-extension/added-light.webp)

Everything goes to the household that is open in this browser. If you belong to several, open the right one before you send.

If only a part of the household is shared with you, there is no Inbox. Choose the record that the files belong to instead. You need permission to edit it.

![The three items in the Inbox, waiting to be read](/media/browser-extension/inbox-light.webp)

## If something interrupts the upload

The extension deletes its copy only after Google Drive has confirmed the file. If you close the tab, lose the connection or are signed out, nothing is lost. Send again, and Deedbox goes on with what is missing. A file that has arrived already is not added twice, up to a size of 50 MB.

If Deedbox says that the extension did not answer, check that it is turned on, and that you use the same browser profile. Then select **Look again**.

## Remove it

Send or remove what is waiting first. Then select the Deedbox icon with the right mouse button and choose **Remove from Chrome**. What still waits in the extension is deleted with it. What you have sent stays in your household.
