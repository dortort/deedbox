---
title: Security
section: project
order: 200
summary: What protects your records, what does not, and how to report a problem.
---

Deedbox has no server that could be broken into. Your records are as safe as your Google account, your devices and the app that your browser loads.

## What could go wrong

| Risk | What Deedbox does | What remains |
|---|---|---|
| Somebody gets into your Google account | Encrypts sensitive details, if you turn on [locked fields](/docs/locked-fields/). Google guards the rest | They can read everything that is not locked. Turn on [two-step verification](https://myaccount.google.com/security). |
| Somebody uses or steals your device | Encrypts its copy, and deletes it when you sign out. With [App lock](/docs/app-lock/), only your passkey opens the copy, if your browser can encrypt with a passkey | Without App lock, a person who can use your unlocked browser can open Deedbox in it. Lock your devices. |
| A changed app is published | Only tagged versions go live, after every test has passed on the same files | Whoever controls the publisher's GitHub account or address could still publish a changed app. |
| A script tries to send your data away | The browser refuses every address that the [privacy page](/privacy/#addresses-the-app-contacts) does not list | Google is on that list, because your records are there. |
| Your sign-in token is stolen | Keeps it only in the memory of the tab, for about an hour | Until then it opens the files that Deedbox can open, not the rest of your Drive. |
| Somebody gets access who should not have it | Shares a household only with the people you [invite](/docs/sharing-with-family/), as far as you choose. When you open the household, it compares its list of people with Google Drive and shows [what was shared outside Deedbox](/docs/sharing-with-family/#shared-outside-deedbox) | The owner and full members see this only once they open the household. What somebody has downloaded by then stays with them. |

## Integrity checks and their limits

The app's page names a fingerprint for each script and stylesheet that it loads from this site. If one of these files is changed on its own, the browser refuses it.

This does not protect you from everything:

- The fingerprints are in the page itself. Somebody who can change the page can change them too.
- Browsers do not check the script that keeps the app available offline, or scripts that a background task loads.
- Google's sign-in and file picker have no fixed version, so they cannot have a fingerprint.

If you want to be sure which version you run, [host your own copy](/docs/self-hosting/).

## Your documents in Google Drive

Deedbox does not encrypt documents a second time. Google encrypts them in storage but can read them, as it can with everything in Drive. In return, your family can open them without Deedbox.

You can encrypt passwords, account numbers and other sensitive details in your records with a passphrase of your household. Google cannot read them then. See [Locked fields](/docs/locked-fields/).

## Check a release

Each release has an archive with a signed statement of where it was built. With the [GitHub command line tool](https://cli.github.com/) you can check it:

```sh
gh attestation verify <file> --repo dortort/deedbox
```

## Report a problem

Report it privately through [GitHub's form](https://github.com/dortort/deedbox/security/advisories/new), not in a public issue. Say what an attacker could do, how to repeat it, and the version from **Settings**. Leave out real documents and personal data.
