import type { Messages } from '../../i18n/messages.ts';

export default {
  add: { one: 'Add {n} file', other: 'Add {n} files' },
  added: { one: 'Added {n} file to {place}', other: 'Added {n} files to {place}' },
  addOther: 'Add files another way',
  alreadyThere: 'The same file is already in your household.',
  cannotAdd:
    'The household has not shared a record with you that you can add files to. Its owner can change that.',
  chooseFromDrive: 'Choose files in Google Drive',
  chooseRecord: 'Choose a record',
  copied: 'Copied',
  copyAgain: 'Copy {name} again',
  copying: 'Copying…',
  discard: 'Do not add them',
  driveKept: {
    one: '{n} file copied from Google Drive.',
    other: '{n} files copied from Google Drive.',
  },
  driveKnown: {
    one: '{n} file is already in your household.',
    other: '{n} files are already in your household.',
  },
  driveLeft: { one: '{n} file was not copied.', other: '{n} files were not copied.' },
  driveText:
    'Choose PDFs and photos that are in your Google Drive already, such as those a scanner has saved there. Deedbox copies them and leaves the originals as they are.',
  driveTitle: 'Import from Google Drive',
  failed: 'Deedbox could not keep the files',
  failedHelp:
    'Your browser had no room for them, or it does not let Deedbox store anything. Open Deedbox and add them there.',
  failedCopy: 'Google Drive did not copy it.',
  failedNoAccess: 'Google Drive does not let you copy it.',
  failedOffline: 'The connection was lost.',
  inboxPlace: 'the Inbox',
  notOpened: 'The files could not be opened',
  notOpenedHelp: 'Reload Deedbox. If that does not help, share them again.',
  nothing: 'There are no files here any more',
  nothingHelp:
    'Files from another app wait for a day until you add them. They are also gone once you sign out. To add them now, share them again.',
  offline: 'You need a connection to Google to add files. They wait here for a day.',
  refusedSize: 'Not added, because it is larger than {size}.',
  refusedType: 'Not added, because Deedbox does not take this kind of file.',
  review: 'Review',
  shared: 'Files from another app',
  sharedInbox: 'They go to the Inbox, where you can file them.',
  sharedText:
    'These files are only on this device until you add them. If you have not shared them yourself, do not add them.',
  tooLarge: 'That is too much to share at once',
  tooLargeHelp:
    'Up to 100 MB can be shared with Deedbox at once. Open Deedbox and add the files there.',
  tryAgain: 'Try to copy {name} again',
  underway: 'These files are being added.',
  unnamed: 'Shared file',
  unknownFile: 'A file in Google Drive',
  waiting: {
    one: '{n} file from another app waits to be added.',
    other: '{n} files from another app wait to be added.',
  },
} as const satisfies Messages;
