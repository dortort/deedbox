---
title: Your Google account
order: 200
---

You sign in with Google, and your browser then talks to Google directly. The publisher never receives your Google data, your password or your sign-in token.

### What is stored, and where

| Data | Where it is kept | Seen by the publisher |
|---|---|---|
| Records, documents and who they are shared with | A folder in your Google Drive | No |
| Your personal settings | Deedbox's private app data in your Google Drive | No |
| A copy of your records for faster loading | This browser, encrypted | No |
| Your sign-in token | The memory of the open tab, for about an hour | No |

### Permissions the app asks for

| Permission | Why |
|---|---|
| `https://www.googleapis.com/auth/drive.file` | To create your household's folder and to read and change the files in it. It covers only files that Deedbox created and files that you pick or open with Deedbox. |
| `https://www.googleapis.com/auth/drive.appdata` | To keep your personal settings in a private area of your Drive that other apps cannot read. |
| `https://www.googleapis.com/auth/drive.install` | To offer Deedbox in Google Drive's "Open with" and "New" menus. |

### Addresses the app contacts

| Address | Why |
|---|---|
| `https://accounts.google.com` | Sign-in |
| `https://oauth2.googleapis.com` | Ending the app's access when you disconnect |
| `https://www.googleapis.com` | Your files in Google Drive, and the permissions listed above |
| `https://apis.google.com` and `https://docs.google.com` | Google's file picker |
| `https://lh3.googleusercontent.com` | Your Google profile picture |

The browser refuses any other address, because the app's pages carry a content security policy with this list.

### How Deedbox uses Google data

The use of information received from Google Workspace scopes will adhere to the [Google User Data Policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy), including the Limited Use requirements. Deedbox's use and transfer of information received from Google APIs also follows the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

- Deedbox uses Google data only to provide the features you see in the app.
- Deedbox does not sell your data, use it for advertising, or use it to judge credit or for lending.
- Deedbox does not use your data to create, train or improve AI models.

### Ending access and deleting your data

- Signing out deletes the copy in this browser.
- To end the app's access to your account, choose Disconnect in Deedbox, or remove Deedbox on your [Google permissions page](https://myaccount.google.com/permissions).
- To delete your records, delete the household's folder in Google Drive.
