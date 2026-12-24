# Security

## Reporting a problem

Report it privately through [GitHub's advisory form](https://github.com/dortort/deedbox/security/advisories/new). Please do not open a public issue.

Say what an attacker could do, how to reproduce it, and the version (Settings shows it). Leave out real documents and personal data. This is a small project without a bounty programme.

Only the version at <https://deedbox.dortort.dev> gets fixes. If you host your own copy, update it when a new version is released.

## What counts

Deedbox has no server. These are in scope:

- The app, the website and the browser extension
- The build and release chain in this repository

Problems in Google Drive, Google sign-in or a browser belong to their makers, but tell us if Deedbox should protect people from one.

## What protects a household's data

- **Google account.** Anyone who can sign in to it, or whom it has shared the folder with, can read the records. The publisher cannot.
- **Narrow permission.** The app can reach only the files it created and the files a person picked for it.
- **Content security policy.** The app's pages list the addresses they may contact. `scripts/csp.ts` generates the list, and a check compares it with the privacy page.
- **Integrity hashes.** The page has a hash for each script and stylesheet of Deedbox that it loads itself, so one of those files changed on its own is refused.
- **Releases.** Only version tags are deployed, and the files that go live are the files the tests ran on. Release archives carry a GitHub attestation: `gh attestation verify <file> --repo dortort/deedbox`.

## Known limits

- Integrity hashes are in the page itself. Someone who controls the host or the release chain can change both.
- Browsers check no hash for the service worker (`/app/sw.js`), nor for the scripts that a background worker loads, such as the PDF reader and the text recognition under `/app/vendor/`. The service worker checks the files it caches against its own list. In a browser without it, or before it has started, nothing checks them.
- Google's sign-in and file picker scripts have no fixed version, so they cannot carry a hash.
- Records and documents in Google Drive are not encrypted by Deedbox beyond what Google does.
