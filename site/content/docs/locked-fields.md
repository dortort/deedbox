---
title: Locked fields
section: guides
order: 780
summary: Encrypt passwords, account numbers and other sensitive details with a passphrase that only your household knows.
---

Your records are files in your Google Drive. Whoever can open the folder there can read everything in it, and so can Google. With locked fields, Deedbox encrypts the sensitive details before they go to Google Drive. Only somebody with the passphrase or the recovery sheet can then read them.

```video /media/locked-fields/locked-fields-offered-set-up-unlocked-recovered-with-the-sheet-turned-off.mp4
Locking a code in Passwords: the passphrase, the recovery sheet, unlocking, the sheet when the passphrase is gone, and turning it off.
```

Locked fields are off until a full member turns them on.

## What is locked

| Locked | Not locked |
|---|---|
| Details that Deedbox hides on the screen, such as passport numbers, policy numbers, codes and passwords | All other details, and the names of records |
| The numbers of service accounts | Notes |
| Such details in the suggestions of the Inbox | The documents themselves. A scan of a passport still shows its number |

Do not write a password into a note or a name. It would stay readable there.

## Set it up

1. Open **Settings**, go to **Locked fields** and select **Set up**. Deedbox also offers this when you add your first record in **Passwords**.

   ![The offer to lock passwords on a record in Passwords, with the button Set up](/media/locked-fields/offer-light.webp)

2. Choose a passphrase of at least 15 characters. Four or more words that do not belong together are easy to remember and hard to guess.
3. Print or download the **recovery sheet**. It has a code that opens the locked fields without the passphrase. Deedbox does not show the code again.
4. Type one group of the code from the sheet, and select **Turn on**.

![The dialog Set up locked fields with a passphrase typed twice](/media/locked-fields/passphrase-light.webp)

Deedbox first waits about a minute, to be sure that nobody else in your household is doing the same. Then it rewrites the records that have sensitive details. You can go on working. If you close Deedbox before it is done, it goes on when you next unlock.

**If you lose both the passphrase and the sheet, nobody can open the locked details again.** Keep the sheet where you keep important papers, and not in this household.

## What happens to older copies

- Google Drive keeps earlier versions of files. Deedbox deletes those of the records it rewrites, so the history of these records starts anew.
- A saved [Family summary](/docs/family-summary/) is made again, with "Locked" in place of each sensitive detail.
- ZIP files and PDFs that somebody has already downloaded are not affected. Delete those you do not need. The same goes for copies that you have filed as documents, and for what is in the trash of Google Drive.

## Unlock

Select **Unlock** beside a locked detail and type the passphrase. This opens all locked details in this tab. They lock again when you reload or close it, after 10 minutes without use, or with **Lock now** in the settings.

![The dialog Unlock sensitive details, with the passphrase typed and the link Use the recovery sheet](/media/locked-fields/unlock-light.webp)

Forgotten the passphrase? Select **Use the recovery sheet** and type the nine groups. Deedbox then offers you to choose a new passphrase. The sheet stays the same.

While the details are locked, a Family summary or an [export](/docs/export/) that you make says "Locked" in their place.

![Locked fields in Settings: locked on this device, with the buttons to change the passphrase and turn them off](/media/locked-fields/settings-light.webp)

## Who can unlock

The owner and full members can, once you have told them the passphrase. Tell it to them in person.

People who only see some of the records see "Locked". They cannot open or change sensitive details, but they can work with all others.

## When somebody leaves

Somebody who knew the passphrase could still know the key. When such a person is no longer a full member, Deedbox suggests **Make a new key**. You choose a new passphrase and get a new recovery sheet, and Deedbox encrypts all sensitive details again. Destroy the old sheet, because it does not work any more, and give the others the new passphrase.

This does not take back what the person has read or copied before.

If you only want another passphrase, use **Change passphrase**. The sheet then stays the same. If somebody else changes it at the same time, only one of the two passphrases counts, and Deedbox tells the other person after about a minute.

## Turn it off

Select **Turn off** in the settings. Deedbox stores the sensitive details readable in Google Drive again. Your passphrase and your sheet still work if you turn locked fields on again.

You can also select **Set up from the start** and choose a new passphrase. Deedbox then asks for the old passphrase or the old sheet, because a record in the trash, or a device that was offline, may still have details that were locked with it. If you have neither, tick **I have neither the old passphrase nor the old sheet**. Such details then stay locked for good, also when you restore the record.
