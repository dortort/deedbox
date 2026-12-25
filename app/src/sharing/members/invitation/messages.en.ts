import type { Messages } from '../../../i18n/messages.ts';

export default {
  mail: '{inviter} invites you to the household “{household}” in Deedbox, where it keeps its records and documents.\n\nTo join:\n1. Open this link: {link}\n2. Sign in with Google as {email}.\n3. Choose what was shared with you, so that Deedbox can show it.\n\nThe folder in this email opens in Google Drive too, but Deedbox shows it as records with their details.',
} as const satisfies Messages;
