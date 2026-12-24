import type { Messages } from '../i18n/messages.ts';

export default {
  askToKeep: 'Ask the browser to keep it',
  available: 'Available offline',
  copies: {
    one: '{n} document is kept on this device, {size}.',
    other: '{n} documents are kept on this device, {size} in total.',
  },
  copiesHelp:
    'Deedbox keeps passports, policies and other documents you may need in a hurry by itself. Others stay after you have opened them.',
  mayBeDeleted: 'Your browser may delete this data when the device runs out of space.',
  noCopies: 'No documents are kept on this device yet.',
  onThisDevice: 'On this device',
  persisted: 'Your browser has agreed not to delete this data by itself.',
  refused: 'The browser did not agree. It usually does once Deedbox is installed.',
  usage: 'Deedbox uses {used} here, together with the app itself.',
} as const satisfies Messages;
