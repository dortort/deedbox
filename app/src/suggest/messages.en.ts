import type { Messages } from '../i18n/messages.ts';

export default {
  titleOf: '{type}, {who}',
  titleOfYear: '{type}, {who}, {year}',
  titleYear: '{type}, {year}',
} as const satisfies Messages;
