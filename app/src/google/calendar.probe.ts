import type { Probe, ProbeContext } from '../checks/probe.ts';
import { t } from '../checks/strings.ts';
import { addDays, today } from '../core/dates.ts';
import { createCalendar } from './calendar.ts';
import type { EventInput } from './calendar.ts';
import { GoogleError } from './http.ts';

const MINUTE = 60_000;

/** A type and not an interface, so that it counts as JSON. */
type Kept = { calendarId: string };

const mail = (minutes: number): Pick<EventInput, 'reminders'> => ({
  reminders: { useDefault: false, overrides: [{ method: 'email', minutes }] },
});

async function removeCalendar({ app, state, keep }: ProbeContext): Promise<void> {
  if (state === null) return;
  try {
    await createCalendar(app).calendars.delete((state as Kept).calendarId);
  } catch (error) {
    if (!(error instanceof GoogleError) || ![404, 410].includes(error.status)) throw error;
  }
  await keep(null);
}

const calendarMail: Probe = {
  id: 'calendar-mail',
  decision: '0004',
  title: () => t('mailTitle'),
  about: () => t('mailAbout'),
  needs: { calendar: true },
  questions: [
    { id: 'timed', text: () => t('mailTimed') },
    { id: 'day', text: () => t('mailDay'), hour: () => t('mailHour') },
  ],
  async run(c) {
    const { app, keep } = c;
    // An earlier run that failed halfway has left one.
    await removeCalendar(c);
    const calendar = createCalendar(app);
    const { timeZone } = new Intl.DateTimeFormat().resolvedOptions();
    const { id: calendarId } = await calendar.calendars.insert({
      summary: 'Deedbox checks',
      timeZone,
    });
    await keep({ calendarId } satisfies Kept);
    const now = app.clock.now();
    const at = (minutes: number) => ({ dateTime: new Date(now + minutes * MINUTE).toISOString() });
    const date = addDays(today(now), 1);
    await calendar.events.insert(calendarId, {
      summary: t('mailTimedEvent'),
      start: at(6),
      end: at(21),
      ...mail(5),
    });
    await calendar.events.insert(calendarId, {
      summary: t('mailDayEvent'),
      start: { date },
      end: { date: addDays(date, 1) },
      ...mail(0),
    });
    return {
      outcome: 'waiting',
      detail: t('mailWaiting'),
      data: { timeZone, timed: at(6), day: date },
    };
  },
  cleanup: removeCalendar,
};

export default [calendarMail];
