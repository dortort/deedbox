import type { Messages } from '../../i18n/messages.ts';

export default {
  allow: 'Give access',
  banner: 'Items that need access',
  failed: 'Deedbox could not get access. Check your connection and try again.',
  given: {
    one: 'Deedbox can open {n} more item now.',
    other: 'Deedbox can open {n} more items now.',
  },
  goHome: 'Go to Home',
  help: 'Other ways',
  need: { one: '{n} item needs access.', other: '{n} items need access.' },
  needWhy: 'Google lets Deedbox open what somebody else has added only after you pick it once.',
  nothingToOpen: 'Nothing to open',
  nothingToOpenHelp:
    'In Google Drive, select documents of your household, right-click them and choose “Open with”, then “Deedbox”.',
  notJoined: 'You have not joined this household yet',
  notJoinedHelp:
    'Open the link in your invitation first. Deedbox then knows which household these documents belong to.',
  notOurs: 'These files do not belong to a household',
  notOursHelp:
    'Deedbox opens files that are in one of your households. To add these, download them from Google Drive and add them to the Inbox.',
  openFailed: 'The files could not be opened',
  openFailedHelp: 'Check your connection and try again.',
  opening: 'Opening your files',
  outOfReach: 'Deedbox cannot open these files',
  outOfReachHelp:
    'You are signed in to Deedbox as {email}. If you use another account in Google Drive, sign in with that one.',
  someMissing: {
    one: '{n} of the files could not be opened.',
    other: '{n} of the files could not be opened.',
  },
  title: 'Open from Google Drive',
  tryAgain: 'Try again',
} as const satisfies Messages;
