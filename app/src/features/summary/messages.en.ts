import type { Messages } from '../../i18n/messages.ts';

export default {
  title: 'Family summary',
  intro:
    'One PDF with everything your household has in Deedbox: people, records, contacts, reminders and a list of the documents. Print it, or keep it where your family finds it.',
  saved: 'Saved summary',
  none: 'You have not saved a summary yet. Once saved, it is in the folder of your household in Google Drive, for everyone who can open that folder.',
  savedOn: 'Last saved on {date}',
  current: 'Up to date',
  outdated: 'Out of date',
  outdatedHelp:
    'Your household has changed since then. Save the summary again to replace it. It stays the same file, so links to it still work.',
  open: 'Open the summary',
  make: 'Make a new summary',
  sensitive: 'Include sensitive details',
  sensitiveHelp:
    'These are account numbers, passport numbers, codes and passwords. Whoever has the PDF can read them. If you leave them out, Deedbox also removes them from notes and names where it recognises them.',
  lockedSave:
    'Sensitive details are locked in your household. The saved summary shows them as “Locked”, so that nobody can read them in Google Drive.',
  lockedDownload: 'In a download they are locked too, until you unlock them.',
  openDownload: 'A download shows them, because they are unlocked on this device.',
  unlock: 'Unlock',
  readOnly: 'You cannot save it while your household can only be read.',
  save: 'Save to the vault',
  download: 'Download',
  preparing: 'Putting the summary together…',
  writing: 'Writing the pages…',
  uploading: 'Saving the summary…',
  stay: 'Stay on this screen until it is done.',
  cancel: 'Cancel',
  didSave: 'The summary is saved.',
  failed: 'The summary could not be made. Try again.',
  saveFailed: 'The summary was not saved. Try again.',
  eventSaved: 'saved the Family summary',
} as const satisfies Messages;
