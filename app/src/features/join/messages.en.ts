import type { Messages } from '../../i18n/messages.ts';

export default {
  allow: 'Choose the documents',
  allowHelp: {
    one: 'Google shows {n} item. Tick it and choose “Select”.',
    other:
      'Google shows a list of {n} items. Tick them all: on a computer, tick the first one, hold Shift and tick the last one. Then choose “Select”.',
  },
  allowMany: 'Google shows up to 100 at a time, so its window opens more than once.',
  allowRest: 'Choose the rest',
  allowTitle: 'Give access to the documents',
  choose: 'Choose the invitation',
  chooseHelp:
    'Google shows one file, the list of what is shared with you. Tick it and choose “Select”.',
  chooseTitle: 'Pick the invitation',
  continueAs: 'Continue as {email}',
  done: 'done',
  failed: 'That did not work. Check your connection and try again.',
  goHome: 'Go to Home',
  help: 'Google’s window does not help?',
  intro:
    'Somebody has shared their household records with you. They are in Google Drive, and Google lets Deedbox open only what you pick. So there are two short steps, just this once.',
  joinNamed: 'Join {name}',
  later:
    'You can stop here and open this link again later. Deedbox goes on from where you were, on any device.',
  loading: 'Looking for your invitation',
  noInvitation: 'This link does not lead to an invitation',
  noInvitationHelp:
    'It may have been withdrawn, or part of the link got lost. Ask whoever invited you for a new one.',
  nothingChosen: 'Nothing was chosen in Google’s window.',
  nothingShown:
    'Was the window empty? Then the invitation was sent to another address, or it has ended. You are signed in as {email}.',
  openNow: 'Open the household now',
  opening: 'Opening the household',
  otherAddress: 'This invitation is for {email}',
  otherAddressHelp:
    'You are signed in as {email}. Documents are shared with one Google account, so sign in with the one that was invited.',
  otherPerson: 'This invitation is for somebody else',
  outOfReach: 'Deedbox cannot open this invitation',
  outOfReachHelp:
    'It was sent to another address, or it has ended. You are signed in as {email}. If you were invited with another address, sign in with that one.',
  progress: '{have} of {all} items',
  signInIntro:
    'Somebody has shared their household records with you. Sign in with the Google account that was invited.',
  signInIntroFor:
    'Somebody has shared their household records with you. Sign in as {email}, the address that was invited.',
  stepOf: 'Step {n}',
  title: 'Join a household',
  tryAgain: 'Try again',
} as const satisfies Messages;
