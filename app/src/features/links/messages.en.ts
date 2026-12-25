import type { Messages } from '../../i18n/messages.ts';

export default {
  action: 'Share link',
  active: 'Active',
  aFile: 'a file',
  allFailed: 'Deedbox could not make the link. Try again.',
  anyone: 'Anyone with the link',
  anyoneHelp: 'No Google Account needed. Whoever gets hold of the link can open the document.',
  body: 'I am sharing a document with you.',
  bodyLocked:
    'It is locked with a passphrase, which I will give you in another way. Download the file and open it on this page:',
  bodyUntil: 'It can be opened until {date}.',
  bodyUrl: 'Open it here:',
  bodyWho: 'Sign in to Google as {email}.',
  cannotLock:
    'A passphrase works for files of up to {size}. Documents of Google Docs cannot have one either.',
  close: 'Close',
  closeBody:
    'Without the passphrase nobody can open the document, and Deedbox cannot show it again.',
  closeTitle: 'Close without copying the passphrase?',
  command: 'Go to Share links',
  commandWords: 'share send guest link revoke',
  copyLink: 'Copy link',
  copyPassphrase: 'Copy passphrase',
  createdBy: 'Made by {name} {when}',
  createdByYou: 'Made by you {when}',
  day: '1 day',
  document: 'A document',
  done: 'Done',
  email: 'Their email address',
  emailFailed:
    'Google could not send its email to {email}. Send the link yourself. If they have no Google Account, make a link for anyone instead.',
  emailHelp: 'They need a Google Account with this address. Google sends them an email.',
  emailLink: 'Write an email',
  empty: 'No active links',
  emptyText:
    'Choose Share link in the menu of a document to send a copy to somebody outside the household.',
  end: 'End now',
  endBody:
    'The link stops working at once, and the copy is deleted. The document in your household stays. What somebody has downloaded already remains with them.',
  ended: 'The link has ended.',
  endFailed: 'Deedbox could not end the link. Try again.',
  endLinkOf: 'End now: {name}',
  endTitle: 'End this link?',
  ends: 'Ends {date}',
  endsApp:
    'Google cannot end this link by itself. It ends when a full member next opens Deedbox after this time.',
  endsDrive: 'Google ends the access at this time.',
  eventCreated: 'made a link to {file}',
  eventEnded: 'ended the link to {file}',
  eventExpired: 'ended the link to {file} after its time was over',
  hasAccess:
    '{email} can open this document already. Ending a link would not change that, so Deedbox makes none.',
  hour: '1 hour',
  intro:
    'Copies of documents that people outside the household can open for a while. Your own documents are never shared by a link.',
  interrupted: 'Interrupted',
  interruptedHelp: 'This link was not finished. End it to delete the copy.',
  lasts: 'How long',
  leftover: 'Ended, copy remains',
  leftoverHelp:
    'Nobody can open the link any more. Deedbox deletes the copy when {name} next opens the household.',
  leftoverHelpYou: 'Nobody can open the link any more. Deedbox deletes the copy the next time.',
  linkFor: 'Link',
  locked: 'Passphrase',
  lockedForced:
    'This document needs a passphrase, because it is from Passwords or has the sensitive details of your household.',
  lockedHelp:
    'Deedbox locks the copy, name included. The other person opens it on a page of Deedbox. Use it for a link that anyone can open.',
  lockedLabel: 'Lock with a passphrase',
  making: 'Being made',
  makingHelp: 'Nobody can open it yet.',
  month: '30 days',
  noName: 'a former member',
  onePerson: 'One person',
  onePersonHelp: 'Only they can open it, signed in with their Google Account.',
  outOfReach:
    'Deedbox has no access to this copy, so it cannot end the link. Give it access with the message at the top, or ask {name}.',
  overdue: 'Overdue',
  overdueApp: 'It was to end {date}, but can still be opened. End it now.',
  overdueDrive:
    'Google ended the access {date}. The copy is still there. End the link to delete it.',
  passphrase: 'Passphrase',
  passphraseOnce:
    'Deedbox shows this only now and keeps it nowhere. Give it to them in another way than the link, such as by phone.',
  readyAnyone: 'Anyone who has this link can open the document until {date}.',
  readyLocked: 'Anyone who has this link and the passphrase can open the document until {date}.',
  readyPerson: '{email} can open the document until {date}.',
  readyTitle: 'Your link is ready',
  refusedPublic:
    'Google did not allow a link that anyone can open. The rules of your organisation or shared drive forbid it. Share with one person instead.',
  stepCopy: 'Making a copy',
  stepLock: 'Locking the copy',
  stepShare: 'Sharing the copy',
  stepUpload: 'Saving the locked copy',
  subject: 'A document for you',
  submit: 'Make link',
  title: 'Share links',
  untilHelp: 'You can end it earlier in Share links.',
  week: '1 week',
  who: 'Who can open it',
} as const satisfies Messages;
