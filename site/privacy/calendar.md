---
title: Google Calendar
order: 300
when: calendar
changes: [{ "date": "2026-12-24", "text": "You can have Deedbox put your reminders into a calendar in your Google Calendar, so that Google emails you when one is due. This is off until you turn it on." }]
---

Deedbox can put your reminders in a calendar of its own in your Google Calendar. It asks for this permission only when you turn Calendar reminders on, or when you run a platform check for them. Such a check makes a calendar for the test and deletes it when you clean up or have answered.

| Permission | Why |
|---|---|
| `https://www.googleapis.com/auth/calendar.app.created` | To create that one calendar and manage the events in it. It gives no access to your other calendars. |

When it is on, Google Calendar receives for each open reminder:

- its title, date, repetition and notes
- the name of the record it belongs to, and a link that opens the record in Deedbox, with the ID of the record in it
- when to send you an email about it

The calendar has the name of your household. Deedbox covers the values that it hides on the screen, such as passport numbers and account numbers, also where they are repeated in a title or a note, or in another record. When a record has locked fields, Google receives none of the texts that somebody has typed into it, only its kind, such as “Family member”. Copies of locked values in other records cannot be told from other numbers, so longer numbers and codes are covered there too. For a reminder in the category Passwords, Google learns its date and repetition, and that there is one.

The calendar belongs to your Google account, and Google sends its emails to you. Reminders that others in your household have made are in it too. They turn this on for themselves, for a calendar in their own account.

**Turn off** in **Settings** deletes the calendar with all its events. **Disconnect** deletes it as well, before the access to your account ends, and tells you if that did not work. **Delete household** deletes your calendar for that household before the folder goes to the trash. You can also delete the calendar in Google Calendar at any time. If your access to a household ends, Google goes on sending emails until you open Deedbox and delete the calendar, or delete it in Google Calendar.
