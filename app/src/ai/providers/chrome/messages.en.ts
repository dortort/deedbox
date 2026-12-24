import type { Messages } from '../../../i18n/messages.ts';

export default {
  label: 'Model built into Chrome',
  unavailable:
    'This browser has no model of its own, or this computer cannot run it. It needs Chrome on a computer with enough memory and 22 GB of free space.',
} as const satisfies Messages;
