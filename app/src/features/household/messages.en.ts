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
  createAnother: 'Create a new household',
  current: 'Open now',
  delete: 'Delete household',
  deleteAccess:
    'Before that, every share link ends and nobody else can open the household any more.',
  deleteCalendar:
    'Your calendar with the reminders of this household is deleted too, so that Google sends you no more emails.',
  deleteCalendarFailed:
    'Your reminder calendar could not be deleted, so the household is still there. Check your connection, allow access to the calendar when Google asks, and try again.',
  deleteCalendars:
    'If somebody else has turned on Calendar reminders, Google Calendar goes on sending them emails until they next open Deedbox. It then offers to delete their calendar.',
  deleted: 'Household deleted. Its folder is in the trash of Google Drive for 30 days.',
  deleteFailed:
    'The household could not be deleted completely. Check your connection and try again to do the rest.',
  deleteLinks: {
    one: '{n} share link goes on working, because Deedbox cannot open its copy. Give access to it, or ask whoever made it to end it first.',
    other:
      '{n} share links go on working, because Deedbox cannot open their copies. Give access to them, or ask whoever made them to end them first.',
  },
  deleteMissing: {
    one: '{n} item from somebody else is not here yet, and nothing leads to it once the household is deleted. Give access first if you want to look at it.',
    other:
      '{n} items from somebody else are not here yet, and nothing leads to them once the household is deleted. Give access first if you want to look at them.',
  },
  deleteOthers:
    'Files that other people own stay in their Google Drive. Google only lets an owner delete a file.',
  deleteOwned: '{name}, owned by {owner}',
  deleteOwnedMore: { one: 'and {n} more', other: 'and {n} more' },
  deleteStays: 'Your other households and your sign-in stay as they are.',
  deleteTitle: 'Delete “{name}”?',
  deleteTrash:
    'The folder with every document and record goes to the trash of Google Drive. Google deletes it for good after 30 days. Until then you can restore it there.',
  deleteWhy:
    'Moves the folder to the trash of Google Drive and removes the household from this device.',
  forgetFailed:
    'The folder is in the trash of Google Drive, but this device could not be cleaned up. Reload the page.',
  gone: 'The folder of this household is no longer in your Google Drive. If you moved it to the trash by mistake, restore it there and reload.',
  leave: 'Leave household',
  leaveAccess:
    'Google Drive still lets you open the folder until the owner removes you. Tell them that you have left.',
  leaveCalendar:
    'Your calendar with the reminders of this household is deleted first, so that Google sends you no more emails.',
  leaveCalendarFailed:
    'Your reminder calendar could not be deleted, so you have not left. Check your connection, allow access to the calendar when Google asks, and try again.',
  leaveDevice: 'The household disappears from your list and from your devices.',
  leaveFailed: 'You could not leave the household. Check your connection and try again.',
  leaveLoses: {
    one: '{n} change has not reached Google Drive yet and will be lost.',
    other: '{n} changes have not reached Google Drive yet and will be lost.',
  },
  leaveOthers: 'Everybody else keeps all records and documents, and also what you have added.',
  leaveReturn: 'To come back, open the link in your invitation again.',
  leaveTitle: 'Leave “{name}”?',
  leaveWhy:
    'Removes the household from your list and from this device. The others keep it as it is.',
  leaving: 'Leaving the household',
  left: 'You have left the household.',
  roleFull: 'Full access',
  roleOwner: 'Owner',
  rolePartial: 'Partial access',
  stepCalendar: 'Deleting your reminder calendar',
  stepForget: 'Removing it from this device',
  stepLinks: 'Ending the share links',
  stepPeople: 'Ending the access of everybody else',
  stepTrash: 'Moving the folder to the trash of Google Drive',
  switch: 'Switch household',
  switchFailed:
    'Deedbox could not ask Google Drive, so this list has only the households on this device.',
  switchLooking: 'Looking for your households',
  switchOpened: '{role}, last opened {when}',
  typeName: 'Type “{name}” to confirm',
} as const satisfies Messages;
