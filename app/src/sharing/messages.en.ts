import type { Messages } from '../i18n/messages.ts';

export default {
  emailNeeded: 'Enter an email address, such as name@example.com.',
  fromAround:
    'They have this access from a folder around the household, so Deedbox cannot end it. Take it away there in Google Drive, or move the household out of that folder. Then try again.',
  giveAccess: 'Give access',
  giveFailed: 'Deedbox could not get access. Check your connection and try again.',
  given: {
    one: 'Deedbox can open {n} more item now.',
    other: 'Deedbox can open {n} more items now.',
  },
  helpBrowse: 'Look through the folder instead',
  helpBrowseWhy:
    'Google’s window can also show the shared folder itself. Open a record in it, tick its documents and choose Select.',
  helpFile: 'Shared file {n}',
  helpFolder: 'Shared folder {n}',
  helpFolderFirst: 'Start from the folder',
  helpHousehold: 'Folder of the household',
  helpIntro:
    'Google asks you to pick each document once before Deedbox can show it. If its window stays empty or does not open, there are other ways.',
  helpLinks: 'Only have a look',
  helpLinksWhy: 'These links open in Google Drive. They work without giving Deedbox access.',
  helpOpenWith: 'Give access from Google Drive',
  helpOpenWith1: 'Open a folder with one of the links below, on a computer.',
  helpOpenWith2: 'Select the documents. Ctrl+A, or ⌘A on a Mac, selects them all.',
  helpOpenWith3: 'Right-click them, choose “Open with”, then “Deedbox”.',
  helpTitle: 'Give access another way',
  nothingChosen: 'Nothing was chosen in Google’s window.',
  openAround: 'Open that folder',
  refusedLimit: 'Google allows only so much sharing in a day. Try again tomorrow.',
  refusedPolicy:
    'Google did not allow this. The rules of an organisation or of a shared drive may forbid sharing with this address, or it may not belong to a Google Account.',
  refusedRights: 'You are not allowed to share this. Ask whoever owns it in Google Drive.',
  signInOther: 'Sign in with another account',
  signInAs: 'Sign in as {email}',
  switchLoses: {
    one: '{n} change on this device has not reached Google Drive yet. Signing in with another account discards it.',
    other:
      '{n} changes on this device have not reached Google Drive yet. Signing in with another account discards them.',
  },
} as const satisfies Messages;
