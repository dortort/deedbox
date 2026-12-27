---
title: Import from Gmail
section: guides
order: 355
when: gmail
summary: Bring the PDFs from your mail into the Inbox, and give your scanner an address to send to.
---

Many documents arrive by email. Deedbox can look through your Gmail for mails with a PDF and put a copy of each into the [Inbox](/docs/inbox/), where you check and file it as usual. Your mail stays as it is.

Only members who share the whole household can do this, because the Inbox belongs to them. Your accounts and rules are yours alone. The others see the imported documents, but not your mail.

## Connect an account

1. Open **Settings** and go to **Import from Gmail**.
2. Read what Deedbox gets, and select **Connect a Gmail account**. Google asks which account and whether Deedbox may read its mail. It can be another account than the one you sign in with.
3. Choose **whose mail to import** and **how far to look back**, and select **Save and import**.

With **Connect another account** you can add more, each with its own rules.

![Import from Gmail in Settings, which says what Deedbox gets, with the button Connect a Gmail account](/media/gmail-import/settings-light.webp)

## Whose mail to import

- **Only senders on my list** imports PDFs from these senders and nothing else. If the list is empty, only mail to your [email-in address](#your-email-in-address) is imported.
- **Everybody except senders on my list** imports all PDFs in your mail but theirs. It leaves out mail that you have sent yourself.

Write one sender on each line:

| Sender | Fits |
|---|---|
| `bills@water.example` | this address only |
| `bank.example` | every address at this domain, but not at `mail.bank.example` |
| `*.bank.example` | every address at this domain and at all domains below it |

Dots in a Gmail address make no difference, as in Gmail itself.

![The rules of a mailbox: senders on the list, how far to look back, and the button Save and import](/media/gmail-import/rules-light.webp)

## How far to look back

- **One year** or **Two years** begins with the mail of that time and then goes on with new mail.
- **Between two dates** imports the mail of these days only. Once that is done, Home does not offer another import.
- **New mail only** begins when you save.

If you change the rules, Deedbox looks through the whole time again. It does not import a document a second time. An import that is under way ends, and the next one follows the new rules.

## When mail is imported

Deedbox has no server, so it can look for mail only while you have it open. Google also ends the access to your mailbox after an hour, or when you close or reload Deedbox. The next import therefore begins with a click: on **Import from** and your address on Home, or on **Reconnect and import** in **Settings**. Deedbox never opens Google's window by itself.

![The card Import from Gmail on Home, with the button Import from and the address of the mailbox](/media/gmail-import/home-light.webp)

The first import can take several minutes. You can go on working. Home shows how far it is, and then what came of it. If you close Deedbox or the connection breaks, the next import goes on where this one ended.

Under **What it found**, **Settings** lists up to 50 mails of the last import and what came of each file:

- **Added to the Inbox**
- **Already in your household**: the same document is there, for example from another mail
- **Not a real PDF**: the file has the name of a PDF but is something else
- **Gmail could not open it**

![What it found after an import: one document added to the Inbox, and one that is in the household already](/media/gmail-import/found-light.webp)

A document that you have imported and then deleted does not come back while it is in the trash of Google Drive.

## Your email-in address

Each account gets an address such as `sam.rivers+deedbox-k7m2q9ab@gmail.com`. Gmail delivers what is sent there to your normal mailbox. Deedbox imports the PDFs in it whatever your list says, unless you have blocked the sender.

- **Copy** puts the address on the clipboard, and **Save as contact** gives you a contact file for your phone.
- **Send a test** opens a mail to it in your mail program. Attach any PDF, send it, and import.
- **Change address…** makes a new one when the old one gets unwanted mail. Mail to the old one still reaches your mailbox.

The address is not a secret that protects anything. Whoever knows it can put a PDF in your Inbox, but cannot see anything.

### Scan to email

Many printers and scanners can send a scan by email:

1. Add your email-in address to the address book of the device, or as a target for scans.
2. Choose PDF as the format. Pictures are not imported.
3. Scan a page to the address, and import in Deedbox.

Some devices send from your own Gmail address. That works too.

## Stop importing

Select **Remove…** below the account. An import that is under way ends, and Deedbox forgets the rules and the address, and your documents stay. To take back the permission to read your mail too, remove Deedbox in the [permissions of your Google Account](https://myaccount.google.com/permissions). If you sign in to Deedbox with the same account, this also ends its access to your documents until you sign in again.

## If something is not right

- **A mail is missing.** Check that its sender fits your rules, that it is recent enough and that a PDF is attached. A link to a document is not enough. Deedbox does not look in the spam folder or the trash of Gmail. If you take a mail out of them, the next import finds it, unless it is more than 30 days older than your newest mail that Deedbox has looked at. For older ones, save the rules again.
- **Google refuses to give any mail.** Whoever hosts your copy of Deedbox has to turn on the Gmail API.
- **Google warns that it has not checked the app.** This is expected on a copy that somebody hosts for the family. Go on only if you know who hosts it.
