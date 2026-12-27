---
title: Lock Deedbox on a shared device
section: guides
order: 720
summary: How to lock Deedbox with your fingerprint, face or PIN, what that protects, and what to do when you lose the passkey.
---

Deedbox keeps a copy of your records on your device, so that it opens quickly and works offline. Whoever can use your unlocked browser can open that copy. App lock asks for your fingerprint, face or PIN first. It is off until you turn it on, and you turn it on for each device separately.

```video /media/app-lock/lock-the-app-on-a-shared-device.mp4
Turning on App lock, locking and unlocking, locking by itself, and starting again without the passkey.
```

## Turn it on

1. Open **Settings** and find **App lock**.
2. Select **Turn on App lock**, then **Create the passkey**.
3. Confirm twice with your fingerprint, face or PIN: once to make the passkey and once to try it out.

![The dialog Turn on App lock, which explains the passkey, with the button Create the passkey](/media/app-lock/turn-on-light.webp)

If the section says that your browser cannot check who you are, the device has no such lock set up or the browser does not support passkeys.

## What it protects

Deedbox finds out what your browser can do when it tries the passkey, and tells you.

| What your browser can do | While Deedbox is locked |
|---|---|
| **Your browser can encrypt with a passkey** | The copy on this device is encrypted, and only your passkey opens it. Nobody can read it, not even with access to the files of the browser. |
| **Your browser cannot** | Deedbox offers a screen lock. It asks for the passkey before it shows anything, but **it is not encryption**. Somebody who knows how to read the data of a browser can still get at the copy. |

App lock protects the copy on this device and nothing else. It does not lock your Google Drive: if your browser is signed in to Google, somebody can open the folder of your household there. Files that you have downloaded are not protected either.

Files that you share to Deedbox while it is locked are not encrypted until you unlock it. The lock screen says how many are waiting.

## When it locks

- **After some time without use.** You choose between 1 minute and 1 hour. Without a choice it is 5 minutes.
- **A minute after you leave Deedbox**, if you tick that. It counts from the moment when no tab or window with Deedbox can be seen.
- **When you say so.** Select **Lock** in the account menu, on a phone under **More**, or **Lock now** in **Settings**.
- **Whenever the page is loaded**, also in a new tab.

![App lock in Settings: App lock is on, locks after 15 minutes without use and a minute after you leave Deedbox, with the buttons Lock now and Turn off](/media/app-lock/settings-light.webp)

All tabs lock together, and you unlock each one that you want to use. If an upload, an export or another piece of work is still running, Deedbox hides everything at once and finishes that work before it closes the rest.

Most of what you type is saved at once. A form with a button such as **Save** or **File** is not, so Deedbox hides it, keeps it open and shows it again when you unlock. Until then the tab still has your records in its memory, although nobody can see them. To close them for good on a device that you hand on, save or cancel the form before you lock, or close the tab.

After unlocking you can read everything that is kept on the device. To save changes, select **Reconnect** and sign in with Google again, because locking also ends the Google session of the tab.

## If you lose the passkey

Nobody can restore it, but your records are in your Google Drive and not in the lock.

![The lock screen: Deedbox is locked, with the buttons Unlock and I cannot unlock it](/media/app-lock/locked-light.webp)

1. On the lock screen, select **I cannot unlock it**.
2. Select **Delete and sign in**. Deedbox deletes everything that it keeps on this device.
3. Sign in with Google. Your household comes back from Google Drive.

![The question Start again on this device?, which says that Deedbox deletes what it keeps on the device, with the button Delete and sign in](/media/app-lock/start-again-light.webp)

Changes that had not reached Google Drive yet are lost, and so are shared files that were waiting.

## Turn it off

In **Settings**, select **Turn off** and confirm with the passkey. Signing out also ends App lock on this device. The passkey itself stays in your password manager. You can delete it there; it is named Deedbox.
