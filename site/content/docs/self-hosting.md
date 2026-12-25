---
title: Host your own copy
section: guides
order: 900
summary: Run Deedbox at your own address, with your own Google Cloud project.
---

Deedbox is a set of static files, so any web host will do. You need your own Google Cloud project, because Google ties sign-in to an address.

## Why the release archive does not work elsewhere

Each release has an archive of the finished site. The publisher's Google IDs are built into it, and Google accepts them only at `deedbox.dortort.dev`. The app's security policy and integrity hashes are also fixed when it is built. To host a copy, build the source with your own values.

## Set up Google Cloud

1. Create a project in the [Google Cloud console](https://console.cloud.google.com/).
2. Turn on the **Google Drive API**, the **Google Picker API** and, if you want Calendar reminders, the **Google Calendar API**.
3. Configure the consent screen. Choose **External** as the audience, unless everybody has an account in the same Google Workspace. Add these permissions:
   - `https://www.googleapis.com/auth/drive.file`, or `https://www.googleapis.com/auth/drive` in its place if you build with [access to the whole Drive](#access-to-the-whole-drive)
   - `https://www.googleapis.com/auth/drive.appdata`
   - `https://www.googleapis.com/auth/drive.install`
   - `https://www.googleapis.com/auth/calendar.app.created`, if you want Calendar reminders
4. While the project is in testing, only the test users you add can sign in, and Google may end their access after seven days. Publish the project to lift that.
5. Create an **OAuth client** for a web application. Add your address, for example `https://records.example.com`, as an authorised JavaScript origin.
6. Create an **API key**. Limit it to the Google Picker API, and to the websites `https://records.example.com/*` and `https://docs.google.com/*`. The picker needs the second one.
7. In the settings of the Google Drive API, configure the **Drive UI integration**, so that Google Drive offers Deedbox under **Open with** and **New**:
   - Open URL and New URL: `https://records.example.com/app/`
   - Default MIME type: `application/vnd.deedbox.page+json`. This is the type of a record, and without it Google Drive does not offer to open records with Deedbox.
   - Secondary MIME types: `application/pdf`, `image/jpeg` and `image/png`
   - Tick the support for shared drives.

   The members of your household can then [give access from Google Drive](/docs/joining-a-household/#give-access-from-google-drive).

## Get the source

You need Git, [Node](https://nodejs.org/) 22.18 or later, and the source of a released version:

```sh
git clone https://github.com/dortort/deedbox
cd deedbox
git checkout v1.0.0   # the version you want
corepack enable
pnpm install
```

## Put in your address

These files hold the publisher's address. Change it to yours before you build:

- `ORIGIN` in `site/layout.ts`. The canonical links and the sitemap are made from it, and search engines follow them.
- `site/public/CNAME`, a file for GitHub Pages. Other hosts ignore it.
- `site/content/index.md`, with a link to the privacy page

## Build

Put your values in the environment and build:

```sh
export VITE_GOOGLE_CLIENT_ID=...   # the OAuth client
export VITE_GOOGLE_API_KEY=...     # the API key
export VITE_GOOGLE_APP_ID=...      # the project number, not its name
export VITE_CALENDAR=off           # or on
pnpm build
```

None of these values is a secret. Everyone who opens the app can see them.

| Variable | Meaning |
|---|---|
| `VITE_DRIVE_SCOPE` | `drive.file` by default. `drive` lets the app see the whole Drive. See below. |
| `VITE_CALENDAR` | `on` offers Calendar reminders |
| `VITE_GMAIL_IMPORT` | `on` offers to import PDFs from Gmail. It is off by default, because Google reviews apps that ask everyone to read their mail. See below. |
| `VITE_AI_ENDPOINT` | One more address of an AI service, for example on your own network. Add it to `site/privacy/ai.md`, because the privacy page does not name it by itself. |

[The architecture](https://github.com/dortort/deedbox/blob/main/docs/architecture.md#configuration) lists the others.

### Access to the whole Drive

By default the app sees only the files that it made and those that somebody picks for it. Whoever joins a household therefore has to pick its documents once in Google's window. With `VITE_DRIVE_SCOPE=drive` nobody has to, but the app can then open everything in the Google Drive of each person who signs in.

1. On the consent screen, add `https://www.googleapis.com/auth/drive` in place of `https://www.googleapis.com/auth/drive.file`. Without it, nobody can sign in.
2. Build with `export VITE_DRIVE_SCOPE=drive`. The privacy page of your build then names this permission.
3. Change the sentences that say that Deedbox sees only its own files, in `site/content/index.md`, `site/content/security.md` and `site/content/docs/getting-started.md`.

Google reviews apps that ask everybody for this permission. For your own family you do not need the review, but Google warns people when they sign in, and lets at most 100 of them do so.

### Import from Gmail

With `VITE_GMAIL_IMPORT=on`, turn on the **Gmail API** in your project and add the permission `https://www.googleapis.com/auth/gmail.readonly` to the consent screen. Choose **External** as the audience there, because everybody imports from an account of their own. Until Google has reviewed your project, it warns people when they connect an account and lets at most 100 of them do so. For one family, that is enough. The guide and the privacy page of your build then describe the import.

## Publish

Upload the content of `dist/` to the root of your address, and serve it over HTTPS. The app has to be at `/app/`. Serve `404.html` for addresses that do not exist.

Do not let the host change the files, for example by compressing scripts again or adding its own. The browser would refuse them.

The website, its privacy page included, describes the publisher's copy. The privacy page still names GitHub Pages as the host, for example. Change `site/content/` and `site/privacy/` before you invite other people.

## Update

Security fixes go only into new versions. Fetch the new tag, build and upload again. Open copies of the app offer to reload.
