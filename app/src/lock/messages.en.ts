import type { Messages } from '../i18n/messages.ts';

export default {
  title: 'App lock',

  lockedTitle: 'Deedbox is locked',
  locked: 'Your passkey opens what Deedbox keeps on this device.',
  lockedScreen: 'Your passkey opens it again.',
  lockedAgain: 'Unlock to see your household again.',
  held: 'Something is still being saved, sent or exported. When that is done, Deedbox closes everything it has open here.',
  heldTyped:
    'You typed something that is not saved yet. It is out of sight, and still there when you unlock.',
  waiting: {
    one: '{n} shared file is waiting. You can add it after you unlock.',
    other: '{n} shared files are waiting. You can add them after you unlock.',
  },
  closing: 'Locking…',
  unlock: 'Unlock',
  unlocking: 'Waiting for your passkey…',
  unlockFailed: 'That did not unlock Deedbox. Try again.',

  lost: 'I cannot unlock it',
  lostTitle: 'Start again on this device?',
  lostBody:
    'Deedbox deletes everything that it keeps on this device, and this lock with it. Then you sign in with Google, and your household comes back from your Google Drive.',
  lostUnsaved: 'Changes that have not reached Google Drive yet are lost.',
  lostWaiting: {
    one: 'The shared file that is waiting here is lost too.',
    other: 'The {n} shared files that are waiting here are lost too.',
  },
  lostConfirm: 'Delete and sign in',

  offIntro:
    'Lock Deedbox with the fingerprint, face or PIN of this device. Good for a device that others use too.',
  offNow:
    'The copy that Deedbox keeps here is encrypted, but whoever can use this browser can open Deedbox. Only the lock of the device itself protects it.',
  unavailable:
    'This browser cannot check who you are. That needs a device with a fingerprint reader, face recognition or a PIN, and a browser that supports passkeys. Until then, only the lock of the device itself protects Deedbox.',
  turnOn: 'Turn on App lock',
  on: 'App lock is on.',
  onKey:
    'The copy that Deedbox keeps on this device is encrypted, and only your passkey opens it. Nobody can read it while Deedbox is locked.',
  onScreen:
    'On this browser it is a screen lock and not encryption. It keeps others from opening Deedbox, but somebody who knows how to read the data of a browser can still get at the copy on this device.',
  minutes: 'Lock when I have not used Deedbox for',
  minutesOption: { one: '{n} minute', other: '{n} minutes' },
  away: 'Also lock a minute after I leave Deedbox',
  awayHelp:
    'That is when no tab or window with Deedbox can be seen. If signing in with Google or taking a picture takes you longer, you have to start that again.',
  lockNow: 'Lock now',
  turnOff: 'Turn off',
  turnOffFailed: 'App lock is still on, because your passkey did not confirm it.',
  turnedOff: 'App lock is off.',

  createIntro:
    'Your device makes a passkey for Deedbox and asks you to confirm it, once to make it and once to try it out.',
  createWhere:
    'The passkey is kept where your device keeps passkeys, with your email address as its name. It is only for this device’s copy of Deedbox and does not replace signing in with Google.',
  create: 'Create the passkey',
  createFailed:
    'No passkey was made. Try again, and confirm with your fingerprint, face or PIN when your device asks.',
  checkIntro: 'The passkey is there. Confirm once more to show that it opens Deedbox.',
  check: 'Try the passkey',
  checkFailed: 'The passkey was not confirmed, so App lock is not on yet. Try again.',
  screenTitle: 'Only a screen lock is possible here',
  screenIntro:
    'The passkey works, but this browser cannot use it to encrypt. Deedbox can still ask for it before it shows anything.',
  screenWarning:
    'That is not encryption. Somebody who knows how to read the data of a browser can still get at the copy on this device.',
  screenUse: 'Use the screen lock',

  lockAction: 'Lock',
  lockCommand: 'Lock Deedbox',
  lockWords: 'app lock close hide passkey',
} as const satisfies Messages;
