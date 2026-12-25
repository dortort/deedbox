---
title: Gmail
order: 295
when: gmail
changes: [{ "date": "2026-12-25", "text": "New: the label with the ID of the mail that each imported file has." }, { "date": "2026-12-25", "text": "You can have Deedbox import the PDFs from your mail in Gmail. This is off until you connect a Gmail account." }]
---

Deedbox can import the PDFs from your mail. It asks for this permission only when you connect a Gmail account under **Settings**, and only for the account you choose.

| Permission | Why |
|---|---|
| `https://www.googleapis.com/auth/gmail.readonly` | To find mails with a PDF and to read them. Deedbox cannot send, change or delete mail. Google offers no smaller permission that can search mail and open attachments. |

The app then also contacts `https://gmail.googleapis.com`, which is where Gmail gives out mail. Your browser asks it directly, and nobody else is in between.

- Deedbox searches for mails with a PDF from the time you chose and, if you import only from a list, from the senders on it. For Gmail addresses and unusual ones the search is wider, and when a list is very long it covers all senders. Deedbox then drops what does not fit.
- Of each mail found, Google sends your browser the whole text, because it cannot leave it out. Deedbox uses the sender, the recipients, the subject, the date and the PDFs. It does not keep the text or show it.
- The PDFs go into the Inbox of your household in Google Drive. Everybody who shares the whole household can see them there. From then on they are treated like any other document, which includes [reading documents with AI](#reading-documents-with-ai) if you or another member have turned that on.
- Each imported file gets a label with the ID that Gmail gives its mail and the place of the file in it, so that Deedbox does not import it twice. The label stays on the file. Deedbox can read it for everybody who can open the document, but it gives nobody access to your mail.
- Your private settings keep the address of the account, your rules, your email-in address, the sender, subject, date and file names of up to 50 mails from the last import, and the IDs that Gmail gives the mails which Deedbox has looked at in the last weeks. Other members cannot see these settings.

The access to your mailbox stays in the memory of the open tab and ends after an hour at the latest. **Remove…** in **Settings** deletes the rules, the address and the results. It does not take back the permission, because Google would then also end the access to your documents if you sign in with the same account. You can take it back in the [permissions of your Google Account](https://myaccount.google.com/permissions). Documents that were imported stay in your household until you delete them.
