import type { Probe, ProbeContext } from '../checks/probe.ts';
import { t } from '../checks/strings.ts';
import { addDays, addMonths, diffDays, nextOccurrence, today } from '../core/dates.ts';
import { createCalendar } from '../google/calendar.ts';
import { recurrenceOf } from './calendar/events.ts';
import { deleteCalendar } from './calendar.ts';

const COUNT = 8;

/** A type and not an interface, so that it counts as JSON. */
type Kept = { calendarId: string };

const SERIES = [
  { repeat: 'MONTHLY', startsOn: '-01-31' },
  { repeat: 'MONTHLY', startsOn: '-01-30' },
  { repeat: 'YEARLY', startsOn: '-02-29' },
] as const;

const isLeap = (year: number) => diffDays(`${year}-02-01`, `${year}-03-01`) === 29;

/** What the app itself shows for a reminder. */
function datesInApp(due: string, repeat: 'MONTHLY' | 'YEARLY'): string[] {
  const dates = [due];
  while (dates.length < COUNT) dates.push(nextOccurrence(due, repeat, dates.at(-1) ?? due) ?? due);
  return dates;
}

async function removeCalendar({ app, state, keep }: ProbeContext): Promise<void> {
  if (state === null) return;
  await deleteCalendar(app, (state as Kept).calendarId);
  await keep(null);
}

const calendarRecurrence: Probe = {
  id: 'calendar-recurrence',
  decision: '0004',
  title: () => t('recurrenceTitle'),
  about: () => t('recurrenceAbout'),
  needs: { calendar: true },
  async run(c) {
    const { app, keep } = c;
    // An earlier run that failed halfway has left one.
    await removeCalendar(c);
    const { calendars, events } = createCalendar(app);
    const { id: calendarId } = await calendars.insert({
      summary: 'Deedbox checks',
      timeZone: 'UTC',
    });
    await keep({ calendarId } satisfies Kept);
    let year = Number(today(app.clock.now()).slice(0, 4)) + 1;
    while (!isLeap(year)) year += 1;
    const series: { rule: string; app: string[]; google: string[] }[] = [];
    for (const { repeat, startsOn } of SERIES) {
      const due = `${year}${startsOn}`;
      const recurrence = recurrenceOf(due, repeat);
      const event = { summary: t('recurrenceEvent'), start: { date: due }, recurrence };
      const { id } = await events.insert(calendarId, { ...event, end: { date: addDays(due, 1) } });
      const inApp = datesInApp(due, repeat);
      const window = {
        timeMin: `${due}T00:00:00Z`,
        timeMax: `${addMonths(inApp.at(-1) ?? due, 1)}T00:00:00Z`,
      };
      const google: string[] = [];
      for await (const { start } of events.instances(calendarId, id, window)) {
        if (start && 'date' in start) google.push(start.date);
      }
      const rule = recurrence?.join() ?? '';
      series.push({ rule, app: inApp, google: google.toSorted().slice(0, COUNT) });
    }
    const isSame = series.every((one) => one.app.join() === one.google.join());
    return {
      outcome: isSame ? 'confirmed' : 'refused',
      detail: isSame ? t('recurrenceSame') : t('recurrenceDiffers'),
      data: series,
    };
  },
  cleanup: removeCalendar,
};

export default [calendarRecurrence];
