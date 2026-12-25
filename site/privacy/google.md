---
title: Your Google account
order: 200
changes: [{ "date": "2026-12-25", "text": "The page no longer names an address for your Google profile picture, because Deedbox does not load it." }]
---

You sign in with Google, and your browser then talks to Google directly. The publisher never receives your Google data, your password or your sign-in token.

### Permissions the app asks for

| Permission | Why |
|---|---|
| `https://www.googleapis.com/auth/drive.file` | To create your household's folder and to read and change the files in it. It covers only files that Deedbox created and files that you pick or open with Deedbox. When you pick files, Google shows its own file picker. Deedbox learns only which files you chose. |
| `https://www.googleapis.com/auth/drive.appdata` | To keep your personal settings in a private area of your Drive that other apps cannot read. |
| `https://www.googleapis.com/auth/drive.install` | To offer Deedbox in Google Drive's "Open with" and "New" menus. |

### Addresses the app contacts

| Address | Why |
|---|---|
| `https://accounts.google.com` | Sign-in |
| `https://oauth2.googleapis.com` | Ending the app's access when you disconnect |
| `https://www.googleapis.com` | Your files in Google Drive, and the permissions listed above |
| `https://apis.google.com` and `https://docs.google.com` | Google's file picker |

The browser refuses any other address, because the app's pages carry a content security policy with this list. The addresses of a service that reads documents come from [Reading documents with AI](#reading-documents-with-ai) and stay closed until you turn it on.

### How Deedbox uses Google data

The use of information received from Google Workspace scopes will adhere to the [Google User Data Policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy), including the Limited Use requirements. Deedbox's use and transfer of information received from Google APIs also follows the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

- Deedbox uses Google data only to provide the features you see in the app.
- Deedbox does not sell your data, use it for advertising, or use it to judge credit or for lending.
- Deedbox does not use your data to create, train or improve AI models.
