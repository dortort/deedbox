import type { Messages } from '../../i18n/messages.ts';

export default {
  allow: 'Allow and continue',
  allowNeeded:
    'Google needs your permission again before Deedbox can update this calendar from this device.',
  calendarName: '{name} reminders',
  cancel: 'Cancel',
  delete: 'Delete calendar',
  deleteFailed:
    'The calendar could not be deleted. Check your connection and try again. Until then Google keeps sending its emails.',
  deleteHelp:
    'Google then stops sending emails about these reminders. The reminders themselves stay in Deedbox.',
  deleteNotAllowed: 'Google did not give the permission, so the calendar is still there.',
  deleteOne: 'Delete the calendar “{calendar}”?',
  deleteOther: 'Delete the calendar?',
  deleteOwn:
    'Anything that you have added to this calendar yourself in Google Calendar is deleted too.',
  deleted: 'The calendar has been deleted.',
  disclosureData:
    'Google receives the title, the date and the notes of each reminder, and the name of its record. Deedbox leaves out values it hides on the screen. For a record with locked fields, Google only learns what kind of record it is, and for one in Passwords only that there is a reminder.',
  disclosureMail:
    'The emails come from Google at the start of the day, also while Deedbox is closed. Others in your household turn this on for themselves.',
  disclosurePermission:
    'Google asks you to let Deedbox make a calendar of its own. It cannot see your other calendars.',
  eventHidden: '(hidden)',
  eventLink: 'Open in Deedbox: {url}',
  eventLocked: 'a record with locked fields',
  eventRecord: 'Record: {title}',
  eventReminder: 'Reminder: {type}',
  eventSecret: 'Reminder in Passwords',
  eventSecretHelp: 'Open Deedbox to see what it is about.',
  failed: 'The last update did not work. Deedbox tries again when something changes.',
  gone: 'The calendar with your reminders is no longer in Google Calendar, so no more emails arrive. Do you want a new one?',
  intro:
    'Get an email when a reminder is due. Deedbox puts the reminders of this household into a calendar of its own in your Google Calendar.',
  lastRun: 'Last updated {time}.',
  leftNamed:
    'Google Calendar still emails you the reminders of “{name}”. That household was deleted, or you no longer have full access to it.',
  leftUnnamed:
    'Google Calendar still emails you the reminders of a household that was deleted, or that you no longer have full access to.',
  notNow: 'Not now',
  notWanted: 'Google did not give the permission, so nothing was turned on.',
  on: 'Reminders of this household are in the calendar “{calendar}” in your Google Calendar.',
  onHelp:
    'Changes that you make reach the calendar within seconds. Those of others in your household arrive when you open Deedbox.',
  openCalendar: 'Open Google Calendar',
  title: 'Calendar reminders',
  turnOff: 'Turn off…',
  turnOn: 'Turn on',
  turnOnFailed: 'Calendar reminders could not be turned on. Try again.',
  turnedOff: 'Calendar reminders are off. The calendar has been deleted.',
  turnedOn: 'Calendar reminders are on',
  updating: 'Updating the calendar…',
} as const satisfies Messages;
