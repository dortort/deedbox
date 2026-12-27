---
title: Reading documents with AI
section: guides
order: 600
summary: Turn on a service that reads more out of your documents, and know what it receives.
---

Deedbox can suggest where to file a document without sending it anywhere. If you want more, you can turn on an AI service. It also fills in details such as dates, amounts and names, writes a short summary, and shows the page where it found each detail. The same service answers your questions in [Ask](/docs/ask/). It is off until you turn it on.

## Choose a service

| Service | Where the text of your documents goes | What you need |
|---|---|---|
| Anthropic | To Anthropic | An account there and a key |
| OpenAI | To OpenAI | An account there and a key |
| OpenRouter | To OpenRouter and the company that runs the model you choose | An account there and a key |

If your browser can run a model itself, **Settings** also offers to read on this device. The text then stays with you, but the results are less complete and take longer.

![Reading documents with AI in Settings, with a button to set up each service](/media/ask/ai-services-light.webp)

Each service bills you for what it reads. A usual document costs a few cents at most.

## What is read

While the service is on, it receives the text of:

- every document that this device reads in the Inbox. The Inbox belongs to the whole household, so that includes what others have added, and what waited there before you turned the service on.
- a filed document for which you or somebody else chooses **Read again** or **Replace scan…**.

Documents in **Passwords** are never sent. Put them directly into their record instead of the Inbox, because Deedbox cannot know what they are before they are filed. The saved [Family summary](/docs/family-summary/) is never sent either.

If another member of your household uses a service, their device may read a document that you have added to the Inbox. Its text then goes to their service.

## Turn it on

1. Open **Settings** and find **Reading documents with AI**.
2. Select **Set up** beside a service, and read what it receives.
3. Follow **Create a key** and make a new key only for Deedbox. Give it a spending limit if the service offers one.
4. Paste the key and select **Turn on**.

![The dialog to turn on Anthropic, which says what the service receives, with the key pasted](/media/ask/ai-setup-light.webp)

Deedbox loads again, because the browser opens the address of the service only after that. Select **Reconnect** if you are asked to. Deedbox then tries the key out and says whether it works.

To check it later, select **Test**. With **Change key or model** you can enter another key, or the name of another model of the same service.

![Reading documents with AI in Settings, which says that Anthropic works](/media/ask/ai-on-light.webp)

## Use it on your other devices

Your key is available on all devices where you sign in, but the service stays off there. In **Settings**, select **Turn on … on this device**. Other members of your household do not get your key. Everybody chooses for themselves.

## Check what it found

A service can be wrong, so nothing is saved until you have reviewed it. Look at these first:

- A detail with a warning. Deedbox did not find it in the document, or it can be read in two ways.
- Dates and amounts. Open the page that is shown beside them.

A document can contain text that tries to give the service orders. Deedbox tells the service to ignore such text, and only accepts types and details that it knows. A service cannot change, send or delete anything in your household.

## Turn it off

- **Turn off on this device** stops it here. Your key stays available for your other devices, and you can turn it on again. Signing out does the same.
- **Delete key** turns it off on all your devices and deletes the key from your Google Drive.

Also delete the key at the service if you no longer need it.

## If it does not work

| Message | What to do |
|---|---|
| Did not accept the request | Check the key, the name of the model, and whether your account there has credit. |
| Does not accept requests from a browser | Your organization at the service does not allow it. Use a key of another organization, or ask its administrator. |
| Is busy, or you have reached the limit | Wait a few minutes. If it stays like this, look at the limits of your account there. |
| Refused to answer | Some models refuse some documents. Try another model, or fill in the details yourself. |

What each service receives is described in the [privacy policy](/privacy/).
