import { beforeEach, expect, it } from 'vitest';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { App } from '../app.ts';
import { createCalendar } from './calendar.ts';
import type { Calendar, CalendarEvent, EventInput } from './calendar.ts';

let w: World;
let app: App;
let calendar: Calendar;
let ann: ReturnType<World['person']>;

beforeEach(async () => {
  w = world();
  ann = w.person('ann');
  app = await w.app(ann);
  await app.auth.requestScope('calendar');
  calendar = createCalendar(app);
});

const event = (o: Partial<EventInput> = {}): EventInput => ({
  summary: 'Renew the passport',
  start: { date: '2027-01-31' },
  end: { date: '2027-02-01' },
  reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 0 }] },
  ...o,
});

async function all(events: AsyncIterable<CalendarEvent>): Promise<CalendarEvent[]> {
  const found: CalendarEvent[] = [];
  for await (const item of events) found.push(item);
  return found;
}

const make = () => calendar.calendars.insert({ summary: 'Reminders', timeZone: 'Europe/London' });

it('makes, reads, renames and deletes a calendar', async () => {
  const { id } = await make();
  expect(await calendar.calendars.get(id)).toMatchObject({
    summary: 'Reminders',
    timeZone: 'Europe/London',
  });
  await calendar.calendars.patch(id, { summary: 'Hill reminders' });
  expect(await calendar.calendars.get(id)).toMatchObject({
    summary: 'Hill reminders',
    timeZone: 'Europe/London',
  });
  await calendar.calendars.delete(id);
  expect(w.google.calendars(ann)).toEqual([]);
  await expect(calendar.calendars.get(id)).rejects.toMatchObject({ status: 404 });
});

it('inserts, patches, lists and deletes events', async () => {
  const { id } = await make();
  const made = await calendar.events.insert(id, event({ id: 'db0123' }));
  expect(made).toMatchObject({ id: 'db0123', status: 'confirmed' });
  await expect(calendar.events.insert(id, event({ id: 'db0123' }))).rejects.toMatchObject({
    kind: 'conflict',
  });
  await calendar.events.patch(id, 'db0123', { summary: 'Passport' });
  await calendar.events.insert(
    id,
    event({ start: { date: '2027-06-01' }, end: { date: '2027-06-02' } }),
  );

  expect((await all(calendar.events.list(id))).map(({ summary }) => summary)).toEqual([
    'Passport',
    'Renew the passport',
  ]);
  const early = await all(calendar.events.list(id, { timeMax: '2027-03-01T00:00:00Z' }));
  expect(early.map((found) => found.id)).toEqual(['db0123']);

  await calendar.events.delete(id, 'db0123');
  expect(await all(calendar.events.list(id))).toHaveLength(1);
});

it('makes a single event of a series', async () => {
  const { id } = await make();
  await calendar.events.insert(id, event({ id: 'da1l1', recurrence: ['RRULE:FREQ=DAILY'] }));
  await calendar.events.patch(id, 'da1l1', { recurrence: null });
  const [found] = await all(calendar.events.list(id));
  expect(found).toMatchObject({ id: 'da1l1', start: { date: '2027-01-31' } });
  expect(found).not.toHaveProperty('recurrence');
});

it('reads every page of a long list', async () => {
  const { id } = await make();
  await calendar.events.insert(id, event({ id: 'da1l1', recurrence: ['RRULE:FREQ=DAILY'] }));
  const found = await all(
    calendar.events.instances(id, 'da1l1', { timeMax: '2034-01-31T00:00:00Z' }),
  );
  expect(found).toHaveLength(2557);
  expect(found.at(-1)?.start).toEqual({ date: '2034-01-30' });
});

it('sends one write at a time', async () => {
  let open = 0;
  let most = 0;
  const slow = await w.app(w.person('bob'), {
    async before(r) {
      if (!r.url.includes('/events')) return;
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      open -= 1;
    },
  });
  await slow.auth.requestScope('calendar');
  const theirs = createCalendar(slow);
  const { id } = await theirs.calendars.insert({ summary: 'Reminders', timeZone: 'UTC' });
  await Promise.all([1, 2, 3].map(() => theirs.events.insert(id, event())));
  expect(most).toBe(1);
  expect(w.google.calendars(w.person('bob'))[0]?.events).toHaveLength(3);
});

it('never repeats the creation of a calendar', async () => {
  w.google.fail(
    (r) => r.method === 'POST' && r.url.includes('/calendars'),
    new Response('', { status: 503 }),
    2,
  );
  await expect(make()).rejects.toMatchObject({ kind: 'server' });
  const tries = w.google.requests.filter(
    ({ method, url }) => method === 'POST' && url.includes('/calendars'),
  );
  expect(tries).toHaveLength(1);
});
