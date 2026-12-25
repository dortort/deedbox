import type { Messages } from '../../i18n/messages.ts';

export default {
  adviceNames:
    'It has a name of your household in it. Somebody who knows you could guess that. Add words that have nothing to do with you.',
  adviceRepeats: 'It repeats itself, which makes it easy to guess. Use different words.',
  adviceShort: {
    one: 'It needs at least {n} more character.',
    other: 'It needs at least {n} more characters.',
  },
  again: 'Turn on again',
  back: 'Back',
  changePassphrase: 'Change passphrase',
  changedMeanwhile:
    'Somebody else in your household has just changed the locked fields. Close this and look at them again.',
  checkBody:
    'Take the sheet you have just printed or downloaded. This makes sure that you can read it.',
  checkGroup: 'Group {n} of the recovery code',
  checkWrong: 'This is not group {n} on the sheet.',
  code: 'Recovery code',
  codeHelp: 'The nine groups on the recovery sheet. Spaces and small letters do not matter.',
  codeLength:
    'The recovery code has 9 groups of 4 characters. Some are missing, or there are more.',
  codeMistyped: 'There is a typing mistake in the code. Compare it with the sheet, group by group.',
  codeWrong: 'This code is from another sheet. Maybe a new key was made since it was printed.',
  confirming: 'Checking with Google Drive that nobody else is setting this up',
  continue: 'Continue',
  current: 'Passphrase of now',
  currentHelp: 'If you have forgotten it, unlock with the recovery sheet first.',
  damaged:
    'The key in Google Drive is damaged. An older version of the household’s file may still have it.',
  didKey: 'made a new key for the locked fields',
  didOff: 'turned locked fields off',
  didOn: 'turned locked fields on',
  didPassphrase: 'changed the passphrase of the locked fields',
  download: 'Download the sheet',
  failed: 'That did not work. Check your connection and try again.',
  intro:
    'Encrypt sensitive details, such as account numbers and passwords, with a passphrase of your household. Whoever opens your records in Google Drive then sees nothing of them.',
  isLocked: 'Locked on this device',
  isOff: 'Locked fields are turned off. Your passphrase and your recovery sheet still work.',
  isOpen: 'Unlocked in this tab. They lock again after {n} minutes without use.',
  keyBody:
    'When somebody who knows the passphrase leaves your household, make a new key. It comes with a new passphrase and a new recovery sheet. The old sheet stops working.',
  keyFailed: 'The new key could not be made. Check your connection and try again.',
  keyTitle: 'Make a new key',
  lock: 'Lock now',
  locking: 'Locking what is stored',
  newPassphrase: 'New passphrase',
  noSheet: 'Print or download the sheet first.',
  notNow: 'Not now',
  offerBody:
    'Whoever can open your folder in Google Drive can read the passwords and codes in it. You can encrypt them with a passphrase.',
  offerTitle: 'Lock your passwords',
  offBody:
    'Passwords, account numbers and other sensitive details are then stored readable in Google Drive again, for everybody who can open the record.',
  offTitle: 'Turn locked fields off?',
  oldBody:
    'A record in the trash, or a device that was offline, may still have details that were locked before. To keep them readable, Deedbox needs the old passphrase or the old recovery sheet.',
  oldCode: 'Old recovery code',
  oldLost: 'I have neither the old passphrase nor the old sheet',
  oldLostBody:
    'Then such details stay locked for good. When you restore a record from the trash, or when a device that was offline sends its changes, nobody can open the details that were locked before.',
  oldPassphrase: 'Old passphrase',
  outside:
    'Somebody who could unlock your sensitive details is no longer a full member. Make a new key, so that they cannot read what you add from now on.',
  overtaken:
    'Somebody else in your household has changed the locked fields at the same time, and their change counts. Your passphrase and your recovery sheet do not work. Ask for theirs.',
  overtakenPassphrase:
    'Somebody else in your household has changed the locked fields at the same time, and their change counts. The passphrase you have just chosen does not work. Ask for the one that does.',
  paperBody:
    'This sheet opens the locked fields of the household “{household}” in Deedbox without the passphrase. Whoever has it and can open the household in Google Drive can read all passwords and account numbers in it.',
  paperCode: 'Recovery code',
  paperKeep:
    'Keep it where you keep important papers, for example with your will. Do not take a photo of it, and do not store it in the household.',
  paperMade:
    'Made on {date}. Destroy sheets that were made before it, because they do not work any more.',
  paperQr: 'The same code, to scan instead of typing',
  paperStepCode: 'Type the code from this sheet, or scan it and paste it.',
  paperStepOpen: 'Open Deedbox at {address} and sign in with an account that has full access.',
  paperStepUnlock:
    'Go to Settings, Locked fields, and choose Unlock, then “Use the recovery sheet”.',
  paperTitle: 'Recovery sheet',
  paperUse: 'How to use it',
  passphrase: 'Passphrase',
  passphraseAgain: 'Passphrase again',
  passphraseChanged: 'Passphrase changed. The recovery sheet still works.',
  passphraseDiffers: 'The two are not the same.',
  passphraseHelp:
    'At least {n} characters. Four or more words that do not belong together are easy to remember and hard to guess.',
  passphraseLead:
    'Everybody who should read the locked details needs this passphrase. Tell it to them in person.',
  passphraseWrong: 'This is not the passphrase.',
  print: 'Print the sheet',
  recoveredBody:
    'Your sensitive details are unlocked. If you have forgotten the passphrase, choose a new one now. The recovery sheet stays the same.',
  recoveredTitle: 'Choose a new passphrase?',
  restoring: 'Storing the details without encryption',
  save: 'Save',
  setUp: 'Set up',
  setUpAnew: 'Set up from the start',
  setUpFailed: 'Locked fields could not be turned on. Check your connection and try again.',
  setUpTitle: 'Set up locked fields',
  sheetBody:
    'The recovery sheet has a code that opens the locked fields without the passphrase. Print it or download it now, because it is not shown again. Keep it where you keep important papers, not in this household.',
  sheetFailed: 'The sheet could not be made. Try again.',
  sheetFile: 'Deedbox recovery sheet.pdf',
  show: 'Show what I type',
  stillOpen: {
    one: '{n} document has sensitive details that are not locked yet. Unlock to have them locked.',
    other:
      '{n} documents have sensitive details that are not locked yet. Unlock to have them locked.',
  },
  stillSealed: {
    one: '{n} document still has locked details. Unlock to have them stored readable again.',
    other: '{n} documents still have locked details. Unlock to have them stored readable again.',
  },
  title: 'Locked fields',
  turnOff: 'Turn off',
  turnOn: 'Turn on',
  turnedOff: 'Locked fields are turned off.',
  unlock: 'Unlock',
  unlockTitle: 'Unlock sensitive details',
  usePassphrase: 'Use the passphrase',
  useSheet: 'Use the recovery sheet',
  whatBody:
    'You choose a passphrase and print a recovery sheet. Deedbox then encrypts passwords, account numbers and other sensitive details in Google Drive.',
  whatDocuments:
    'Documents, notes and names of records are not encrypted. Google can still read them.',
  whatDownloads: 'ZIP files and PDFs that somebody has already downloaded still have the details.',
  whatLoss:
    'If you lose both the passphrase and the sheet, nobody can open the details again, and neither can we.',
  whatMembers:
    'People who only see some of your records see “Locked” and cannot change sensitive details.',
  whatVersions:
    'The earlier versions of your records are deleted, because they have the details in them. A saved Family summary is made again without them.',
  wide: 'You can go on working. If you close Deedbox, this goes on when you next unlock.',
} as const satisfies Messages;
