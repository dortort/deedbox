export default {
  name: 'Deedbox',
  description:
    'Save a screenshot of a tab, or the attachments of an open email, to the Inbox of your Deedbox household.',
  screenshot: 'Screenshot',
  takeScreenshot: 'Screenshot this tab',
  takeAttachments: 'Attachments from this email',
  uploadFiles: 'Upload files',
  working: 'Working…',
  added: { one: '{n} item added', other: '{n} items added' },
  addedNone: 'These attachments are in the list already.',
  noScreenshot:
    'This page cannot be captured. The browser protects its own pages and the Chrome Web Store.',
  notGmail: 'Open an email in Gmail first, then try again.',
  noneFound:
    'No attachments found. Open the email itself. If it has attachments, download them and choose Upload files.',
  blocked:
    'Gmail keeps these attachments at another address of Google. Deedbox needs your permission to fetch them from there.',
  allow: 'Allow and try again',
  notAllowed: 'Not allowed. Download the attachments and choose Upload files.',
  missed: 'Could not fetch {names}. Download from Gmail and choose Upload files.',
  noAttachments: 'Could not read this email. Reload the page of Gmail and try again.',
  waiting: 'Waiting for Deedbox',
  nothingWaiting: 'Nothing is waiting. What you capture is listed here first.',
  remove: 'Remove {name}',
  send: { one: 'Send {n} item to Deedbox', other: 'Send {n} items to Deedbox' },
} as const;
