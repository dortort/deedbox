---
title: Reading documents with AI
order: 270
changes: [{ "date": "2026-12-25", "text": "New: what happens with the text when a model on your own device reads it." }, { "date": "2026-12-24", "text": "Deedbox never sends a saved Family summary to an AI service." }, { "date": "2026-12-24", "text": "You can turn on an AI service that reads documents, answers questions about your household and drafts eulogies for you. It also reads what others in your household have added to the Inbox. This is off until you turn it on." }]
---

Deedbox suggests where to file a document without sending it anywhere. You can turn on an AI service in **Settings** that reads more out of a document, answers your questions and drafts eulogies. It is off until you turn it on, and you turn it on for each device separately.

### What an AI service receives

- The text of each document in the Inbox of your household that this device reads while the service is on, including names, numbers and amounts in it. That includes documents that others in your household have added, and those that waited there before you turned the service on. The file itself is not sent.
- The text of a filed document when you or somebody else in your household chooses **Read again** or **Replace scan** for it, and this device reads it
- When you use **Ask**: your question, your name, the earlier questions and answers of that chat, and the parts of your records and documents that Deedbox looks up for the answer. Deedbox shows each step of that. It leaves out the values it hides on the screen, such as passport numbers, account numbers and codes, also where it recognises them in a document. **Ask** never sends notes or documents of the category Passwords.
- When you ask for a draft of a eulogy: what you typed into its form, and the facts from your records that you ticked. The form shows them before you send them.
- The kinds of records and fields that Deedbox knows, which are the same for everyone
- The key you entered, which tells the service whose account to bill

Deedbox never sends it the documents of the category Passwords, nor the **Family summary** that it saved to your household. A summary that you download and add again yourself is a document like any other. Before you file it, Deedbox does not know that a document belongs there, so add such documents directly to their record. It sends nothing else either, neither your Google sign-in nor other records and documents. All this goes straight from your browser to the service, and the publisher sees none of it. You use the service under your own agreement with it, so its rules decide how long it keeps the text.

### Models on your own device

Two of the choices in **Settings** are not a service: the model built into Chrome, and a model that Deedbox downloads into your browser. With either of them, the text of your documents, your questions and the answers are worked on only on your device, and nobody receives the text.

Chrome gets its own model from Google, if it does not have it yet. The other one comes from Hugging Face, which learns your IP address, but nothing about you or your documents from Deedbox.

### Services that others in your household use

Everybody turns a service on for themselves. If another member of your household has one on, their device may be the one that reads a new document in the Inbox you share. Its text then goes to their service, also when you have added the document and use no service yourself. Read-only members and people who only see a part of the household read no documents.

### Addresses the app contacts

| Address | When | Its rules |
|---|---|---|
| `https://api.anthropic.com` | When you turned on Anthropic | [Anthropic's privacy policy](https://www.anthropic.com/legal/privacy) |
| `https://api.openai.com` | When you turned on OpenAI | [OpenAI's privacy policy](https://openai.com/policies/privacy-policy/) |
| `https://openrouter.ai` | When you turned on OpenRouter, which passes the text on to the company that runs the model you chose | [OpenRouter's privacy policy](https://openrouter.ai/privacy) |
| `https://huggingface.co` and `https://*.hf.co` | When you turned on reading on this device with a downloaded model. They send the model to your browser and receive no text. | [Hugging Face's privacy policy](https://huggingface.co/privacy) |

While a service is off on a device, the browser refuses its address there.

### Your chats

Your questions to **Ask** and the answers are kept for you alone. [Your records and documents](#your-records-and-documents) says where.

### Your key

Deedbox keeps the key in its private app data in your Google Drive, and in the memory of the open tab. It does not write the key to this browser's storage, and leaves it out of the file with your chats and preferences. **Delete key** in **Settings** removes it. To make sure that nobody can use the key any more, also delete it at the service.
