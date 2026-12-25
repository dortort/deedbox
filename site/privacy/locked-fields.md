---
title: Locked fields
order: 155
changes: [{ "date": "2026-12-25", "text": "New: what a household can encrypt with its own passphrase, and what stays readable." }]
---

A household can encrypt its sensitive details, such as passwords and account numbers, with a passphrase. This is off until a full member turns it on.

| Data | Where it is kept | Seen by the publisher |
|---|---|---|
| The sensitive details, encrypted on your device | The household's folder in Google Drive. Google cannot read them | No |
| The key for them, encrypted once with your passphrase and once with the code on your recovery sheet | The same folder | No |
| Who has unlocked the details with the key in use, so that Deedbox can suggest a new key when they leave | The same folder, for its owner and full members | No |
| Your passphrase and the recovery code | Nowhere. Deedbox forgets them when it has used them | No |
| The unlocked key | The memory of the open tab, until you lock it, close it or do not use it for 10 minutes | No |

Documents, notes, names and all other details are not encrypted this way. If you lose both the passphrase and the recovery sheet, neither you nor the publisher can open the details again.
