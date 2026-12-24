---
title: Reading documents with AI
order: 270
changes: [{ "date": "2026-12-24", "text": "You can turn on an AI service that reads documents, answers questions about your household and drafts eulogies for you. This is off until you turn it on." }]
---

Deedbox suggests where to file a document without sending it anywhere. You can turn on an AI service in **Settings** that reads more out of a document, answers your questions and drafts eulogies. It is off until you turn it on, and you turn it on for each device separately.

### What an AI service receives

- The text of each document you add while the service is on, including names, numbers and amounts in it. The file itself is not sent.
- When you use **Ask**: your question, your name, the earlier questions and answers of that chat, and the parts of your records and documents that Deedbox looks up for the answer. Deedbox shows each step of that. It leaves out the values it hides on the screen, such as passport numbers, account numbers and codes, also where it recognises them in a document. **Ask** never sends notes or documents of the category Passwords.
- When you ask for a draft of a eulogy: what you typed into its form, and the facts from your records that you ticked. The form shows them before you send them.
- The kinds of records and fields that Deedbox knows, which are the same for everyone
- The key you entered, which tells the service whose account to bill

Deedbox sends it nothing else, neither your Google sign-in nor other records and documents. All this goes straight from your browser to the service, and the publisher sees none of it. You use the service under your own agreement with it, so its rules decide how long it keeps the text.

### Addresses the app contacts

| Address | When | Its rules |
|---|---|---|
| `https://api.anthropic.com` | When you turned on Anthropic | [Anthropic's privacy policy](https://www.anthropic.com/legal/privacy) |
| `https://api.openai.com` | When you turned on OpenAI | [OpenAI's privacy policy](https://openai.com/policies/privacy-policy/) |
| `https://openrouter.ai` | When you turned on OpenRouter, which passes the text on to the company that runs the model you chose | [OpenRouter's privacy policy](https://openrouter.ai/privacy) |
| `https://huggingface.co` and `https://*.hf.co` | When you turned on reading on this device with a downloaded model. They send the model to your browser and receive no text. | [Hugging Face's privacy policy](https://huggingface.co/privacy) |

While a service is off on a device, the browser refuses its address there.

### Your key

Deedbox keeps the key in its private app data in your Google Drive, and in the memory of the open tab. It does not write the key to this browser's storage, and leaves it out of the file with your chats and preferences. **Delete key** in **Settings** removes it. To make sure that nobody can use the key any more, also delete it at the service.
