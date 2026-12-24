import type { Messages } from '../i18n/messages.ts';

export default {
  title: 'Export',
  intro:
    'Get everything in this household as one ZIP file: the documents in folders by category and record, the Family summary as a PDF, your records as JSON and your contacts as a vCard file.',
  introPartial:
    'Get everything you can see in this household as one ZIP file: the documents in folders by category and record, the records as JSON and the contacts as a vCard file.',
  size: { one: '{n} document, {size}', other: '{n} documents, {size}' },
  sensitive: 'Include sensitive details',
  sensitiveHelp:
    'These are account numbers, passport numbers, codes and passwords. If you leave them out, the documents under Passwords stay out too. All other documents are in the ZIP as they are, and they can show such details.',
  locked:
    'Sensitive details are locked in your household. They are locked in the ZIP too, until you unlock them.',
  unlock: 'Unlock',
  inMemory:
    'This browser has to hold the whole ZIP in memory, and {size} may be too much for it. If it fails, export with Chrome or Edge on a computer.',
  start: 'Export as ZIP',
  command: 'Export the household as a ZIP file',
  commandWords: 'download backup copy archive all documents',
  preparing: 'Putting the export together…',
  summary: 'Making the Family summary…',
  files: {
    one: 'Documents: {done} of {n}, {got} of {size}',
    other: 'Documents: {done} of {n}, {got} of {size}',
  },
  finishing: 'Finishing the ZIP…',
  waiting: 'Waiting for your connection. The export goes on where it stopped.',
  stay: 'You can go on using Deedbox. Keep this tab open until the export is done.',
  cancel: 'Cancel',
  done: 'The export is done. Look for {name} where this browser puts your downloads.',
  donePicked: 'The export is done. It is saved as {name}.',
  doneSome: {
    one: 'The export is done, but {n} item could not be included. {name} has all the others.',
    other: 'The export is done, but {n} items could not be included. {name} has all the others.',
  },
  missing: 'Not in the ZIP',
  more: {
    one: 'and {n} more, listed in the ZIP',
    other: 'and {n} more, listed in the ZIP',
  },
  toastDone: 'The export is done.',
  toastSome: 'The export is done, but not complete.',
  show: 'Show',
  failed: 'The export did not work. Nothing was saved. Try again.',
  noRoom: 'There is not enough room for the ZIP on this device. Nothing was saved.',
  eventExported: 'downloaded a copy of the household',

  zipType: 'ZIP file',
  unnamed: 'Unnamed',
  household: 'Deedbox',
  summaryFile: 'Family summary',
  recordsFile: 'Records',
  contactsFile: 'Contacts',
  listFile: 'Not included',
  inboxFolder: 'Inbox',
  otherFolder: 'Other documents',
  listIntro: 'This export from Deedbox does not include the following.',
  gone: 'You no longer have access to it in Google Drive, or it was deleted.',
  google: 'It is a document of Google Docs, Sheets or Slides. Download it in Google Drive.',
  broken: 'It could not be downloaded.',
  unmade: 'It could not be made.',
  unreadable:
    'The file with the details of this record is damaged. Its documents are in the ZIP. Look at earlier versions of the file in Google Drive.',
  secret: 'You chose to leave out sensitive details.',
} as const satisfies Messages;
