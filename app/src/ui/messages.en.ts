import type { Messages } from '../i18n/messages.ts';

export default {
  cancel: 'Cancel',
  close: 'Close',
  chooseOption: 'Choose…',
  copied: 'Copied',
  copy: 'Copy {label}',
  copyFailed: 'Could not copy',
  dateIncomplete: 'Enter a full date.',
  dismiss: 'Dismiss',
  hidden: 'Hidden',
  hide: 'Hide {label}',
  loading: 'Loading',
  logo: 'Deedbox',
  moveDown: 'Move {item} down',
  moveUp: 'Move {item} up',
  moved: '{item} is now {n} of {total}',
  noMatches: 'No matches',
  optional: 'optional',
  reveal: 'Show {label}',
} as const satisfies Messages;
