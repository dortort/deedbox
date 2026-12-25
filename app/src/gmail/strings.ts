import { messages } from '../i18n/messages.ts';
import en from './messages.en.ts';

/**
 * Shared with `features/gmail`, because a namespace is the name of one folder. Marked as pure, or a
 * build without Gmail would keep all of these words.
 */
export const t = /* @__PURE__ */ messages('gmail', en);
