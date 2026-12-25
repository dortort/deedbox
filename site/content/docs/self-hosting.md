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
3. Configure the consent screen. Choose **External** as the audience, unless everybody has an account in the same Google Workspace. Add the permissions that the [privacy page](/privacy/#permissions-the-app-asks-for) lists.
4. While the project is in testing, only the test users you add can sign in, and Google may end their access after seven days. Publish the project to lift that.
5. Create an **OAuth client** for a web application. Add your address, for example `https://records.example.com`, as an authorised JavaScript origin.
6. Create an **API key**. Limit it to the Google Picker API, and to the websites `https://records.example.com/*` and `https://docs.google.com/*`. The picker needs the second one.
7. In the settings of the Google Drive API, configure the **Drive UI integration**. Set both the Open URL and the New URL to `https://records.example.com/app/`.

## Build

You need Git, [Node](https://nodejs.org/) 22.18 or later, and the source of a released version:

```sh
git clone https://github.com/dortort/deedbox
cd deedbox
git checkout v1.0.0   # the version you want
corepack enable
pnpm install
```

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
| `VITE_DRIVE_SCOPE` | `drive.file` by default. `drive` lets the app see the whole Drive, so nobody has to pick files for it. Google reviews apps that ask everyone for this. |
| `VITE_CALENDAR` | `on` offers Calendar reminders |
| `VITE_GMAIL_IMPORT` | `on` offers to import PDFs from Gmail. It is off by default, because Google reviews apps that ask everyone to read their mail. See below. |
| `VITE_AI_ENDPOINT` | One more address of an AI service, for example on your own network |

### Import from Gmail

With `VITE_GMAIL_IMPORT=on`, turn on the **Gmail API** in your project and add the permission `https://www.googleapis.com/auth/gmail.readonly` to the consent screen. Choose **External** as the audience there, because everybody imports from an account of their own. Until Google has reviewed your project, it warns people when they connect an account and lets at most 100 of them do so. For one family, that is enough. The guide and the privacy page of your build then describe the import.

[The architecture](https://github.com/dortort/deedbox/blob/main/docs/architecture.md#configuration) lists the others.

## Publish

Upload the content of `dist/` to the root of your address, and serve it over HTTPS. The app has to be at `/app/`. Serve `404.html` for addresses that do not exist.

Do not let the host change the files, for example by compressing scripts again or adding its own. The browser would refuse them.

The website, its privacy page included, describes the publisher's copy. Change `site/content/` and `site/privacy/` before you invite other people.

## Update

Security fixes go only into new versions. Fetch the new tag, build and upload again. Open copies of the app offer to reload.
