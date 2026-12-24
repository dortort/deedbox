import type { Messages } from '../../i18n/messages.ts';

export default {
  close: 'Close',
  hintTitle: 'Keep Deedbox on your Home Screen',
  hintWhy:
    'Safari deletes what a website has stored after seven days without a visit. On the Home Screen, Deedbox keeps your important documents ready.',
  install: 'Install Deedbox',
  installWhy:
    'It opens in its own window, and the browser is less likely to delete the documents it keeps for you.',
  notNow: 'Not now',
  offline:
    'You are offline. You can read what is on this device, and make changes again once you are connected.',
  showMe: 'Show me how',
  stepAdd: 'Choose “Add to Home Screen”, then “Add”.',
  stepOpen:
    'Open Deedbox from the Home Screen and sign in once more. It does not share a sign-in with Safari.',
  stepShare:
    'Tap the Share button of your browser. You may find it behind a button with three dots.',
} as const satisfies Messages;
