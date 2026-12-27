---
title: Export
section: guides
order: 560
summary: Get a copy of everything in your household as one ZIP file, with folders that make sense without Deedbox.
---

Your documents are ordinary files in Google Drive, so you always have them. An export is for when you want a copy somewhere else: as a backup, for a member of the family without a Google account, or because you stop using Deedbox.

```video /media/export/export-everything.mp4
Exporting a household as a ZIP from Settings, and the export in the activity.
```

## Export your household

1. Open **Settings** and go to **Export**. You can also open Search and choose **Export the household as a ZIP file**.
2. Choose whether to **Include sensitive details**.
3. Select **Export as ZIP**. Some browsers, such as Chrome and Edge on a computer, ask where to save the file. The others put it with your downloads.

Beside the button you see how many documents there are and how large they are together. The ZIP takes about as much room.

![The Export section of Settings, with Include sensitive details ticked and 7 documents beside the button Export as ZIP](/media/export/settings-light.webp)

You can go on using Deedbox meanwhile, but keep the tab open. If your connection breaks off, the export waits and then goes on where it stopped. **Cancel** ends it, and nothing of it is kept.

![The export under way, at 2 of 7 documents, with a progress bar and the button Cancel](/media/export/progress-light.webp)

## What is in it

| In the ZIP | What it is |
|---|---|
| Folders such as `Insurance/Home insurance/` | Your documents, just as they are in Google Drive, in a folder for each category and record |
| `Inbox/` | Documents that wait to be filed |
| `Family summary.pdf` | A new [Family summary](/docs/family-summary/), to read or print |
| `Records.json` | All records with their details, notes, accounts, connections, reminders and the list of their documents, for other programs |
| `Contacts.vcf` | The people and companies from **Contacts**, for an address book |
| `Not included.txt` | Only when something is missing: what it is, and why |

If a record has two documents with the same name, the second one gets a number, such as `Policy (2).pdf`. Characters that some computers do not allow in file names are left out.

## If something is missing

At the end Deedbox lists what it could not download or read, and `Not included.txt` lists it too. The usual reasons are:

- It is a document of Google Docs, Sheets or Slides. Those are not files, so select its name to open it in Google Drive and download it there.
- It was deleted, or you no longer have access to it.
- The file `page.json` with the details of a record is damaged. The ZIP then has the documents of the record, and the damaged file as it is if you include sensitive details. In Google Drive you can go back to an [earlier version](https://support.google.com/drive/answer/2409045) of the file.

The rest of the ZIP is complete.

## Sensitive details

**The ZIP is not encrypted.** Whoever has the file can read everything in it, so keep it in a safe place, and delete it from your downloads when you have moved it.

If you clear **Include sensitive details**, account numbers, passport numbers, codes and passwords are left out of the summary, the records and the contacts. Deedbox also removes copies of them from notes and names where it recognises them. The documents and notes of **Passwords** stay out too, and so do copies of the Family summary that are in a record. All other documents are in the ZIP as they are. A scan of a passport still shows its number.

If your household uses [locked fields](/docs/locked-fields/), unlock them first. Otherwise the ZIP says that they are locked.

## Large households

An export of many gigabytes works best in Chrome or Edge on a computer, which write it straight to the place you choose. Other browsers first need room for it in their own storage. If a browser can only make the ZIP in its memory and yours is large, Deedbox warns you before you start.

## What members can do

The owner and full members can export the whole household, and its [activity](/docs/activity/) then shows that they did. Members with access to some records can export what they can see, without the Family summary.

![The activity of the household, which begins with You downloaded a copy of the household](/media/export/activity-light.webp)
