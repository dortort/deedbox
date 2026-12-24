import type { Messages } from '../../i18n/messages.ts';

export default {
  cancel: 'Cancel',
  close: 'Close household',
  closeAnyway: 'Close and lose them',
  closeLoses: {
    one: '{n} change has not reached Google Drive and will be lost. To keep it, restore the folder from the trash of Google Drive and reload.',
    other:
      '{n} changes have not reached Google Drive and will be lost. To keep them, restore the folder from the trash of Google Drive and reload.',
  },
  closeTitle: 'Close the household with unsaved changes?',
  delete: 'Delete household',
  deleteCalendars:
    'If somebody has turned on Calendar reminders, Google Calendar goes on sending them emails. Each person, you too, has to open Deedbox and delete their own calendar when Deedbox offers it.',
  deleteFailed: 'The household could not be deleted. Check your connection and try again.',
  deleteOthers:
    'Files that other people own stay in their Google Drive. Google only lets an owner delete a file.',
  deleteStays: 'Your other households and your sign-in stay as they are.',
  deleteTitle: 'Delete “{name}”?',
  deleteTrash:
    'The folder with every document and record goes to the trash of Google Drive. Google deletes it for good after 30 days. Until then you can restore it there.',
  deleteWhy:
    'Moves the folder to the trash of Google Drive and removes the household from this device.',
  deleted: 'Household deleted. Its folder is in the trash of Google Drive for 30 days.',
  forgetFailed:
    'The folder is in the trash of Google Drive, but this device could not be cleaned up. Reload the page.',
  gone: 'The folder of this household is no longer in your Google Drive. If you moved it to the trash by mistake, restore it there and reload.',
  stepForget: 'Removing it from this device',
  stepTrash: 'Moving the folder to the trash of Google Drive',
  typeName: 'Type “{name}” to confirm',
} as const satisfies Messages;
