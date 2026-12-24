import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { JsonObject } from '../schema.ts';
import { CALENDAR, send, type Target } from './client.ts';

const id = () => `db${crypto.randomUUID().replaceAll('-', '')}`;

const event = (extra: JsonObject = {}): JsonObject => ({
  id: id(),
  summary: 'Passport expires',
  start: { date: '2027-01-31' },
  end: { date: '2027-02-01' },
  reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 10_080 }] },
  ...extra,
});

/** What the app does with a calendar it made, under calendar.app.created. */
export function calendarContract(target: () => Target): void {
  const me = () => target().me;
  let calendar = '';
  const url = (path = '') => `${CALENDAR}/calendars/${encodeURIComponent(calendar)}${path}`;
  const insert = (json: JsonObject) => send(me(), 'POST', url('/events'), { json });

  const instances = async (start: string, end: string, rule: string, count: number) => {
    const sent = event({ start: { date: start }, end: { date: end }, recurrence: [rule] });
    const { body } = await insert(sent);
    expect(body.recurrence).toEqual([rule]);
    const path = url(`/events/${sent['id'] as string}/instances`);
    const { items } = (await send(me(), 'GET', path, { query: { maxResults: count } })).body;
    return items.map((e: { start: { date: string } }) => e.start.date);
  };

  beforeAll(async () => {
    const json = { summary: 'Deedbox contract', timeZone: 'Europe/Berlin' };
    calendar = (await send(me(), 'POST', `${CALENDAR}/calendars`, { json })).body.id;
  });
  afterAll(async () => {
    await send(me(), 'DELETE', url());
  });

  describe('calendar', () => {
    it('can be read back, but calendars cannot be listed', async () => {
      expect((await send(me(), 'GET', url())).body).toMatchObject({
        id: calendar,
        summary: 'Deedbox contract',
        timeZone: 'Europe/Berlin',
      });
      const list = await send(me(), 'GET', `${CALENDAR}/users/me/calendarList`);
      expect(list.status).toBe(403);
    });

    it('takes a new name and keeps the rest', async () => {
      const json = { summary: 'Deedbox contract, renamed' };
      const { body } = await send(me(), 'PATCH', url(), { json });
      expect(body).toMatchObject({ ...json, id: calendar, timeZone: 'Europe/Berlin' });
    });

    it('answers 404 once deleted', async () => {
      const json = { summary: 'Short lived' };
      const { body } = await send(me(), 'POST', `${CALENDAR}/calendars`, { json });
      const gone = `${CALENDAR}/calendars/${encodeURIComponent(body.id)}`;
      expect((await send(me(), 'DELETE', gone)).status).toBe(204);
      expect((await send(me(), 'GET', gone)).status).toBe(404);
    });
  });

  describe('events', () => {
    it('keeps an event as sent, with its reminder and private properties', async () => {
      const sent = event({ extendedProperties: { private: { vfHash: 'abc' } } });
      expect((await insert(sent)).body).toMatchObject({ ...sent, status: 'confirmed' });
      const query = { privateExtendedProperty: 'vfHash=abc' };
      const { items } = (await send(me(), 'GET', url('/events'), { query })).body;
      expect(items.map((e: { id: string }) => e.id)).toEqual([sent['id']]);
    });

    it('takes an ID of 5 or more characters from a-v and 0-9 only', async () => {
      expect((await insert(event({ id: 'dbx1' }))).status).toBe(400);
      expect((await insert(event({ id: 'DB12345' }))).status).toBe(400);
      expect((await insert(event({ id: 'dbxyz12' }))).status).toBe(400);
    });

    it('refuses more than four weeks of notice and an end that is not after the start', async () => {
      const overrides = [{ method: 'email', minutes: 40_321 }];
      expect((await insert(event({ reminders: { useDefault: false, overrides } }))).status).toBe(
        400,
      );
      const empty = await insert(event({ end: { date: '2027-01-31' } }));
      expect(empty.reason).toBe('timeRangeEmpty');
    });

    it('answers 409 for a used ID, even after a delete, and patch brings it back', async () => {
      const sent = event();
      const path = url(`/events/${sent['id'] as string}`);
      await insert(sent);
      expect((await insert(sent)).reason).toBe('duplicate');
      expect((await send(me(), 'DELETE', path)).status).toBe(204);
      expect((await send(me(), 'DELETE', path)).status).toBe(410);
      expect((await insert(sent)).status).toBe(409);
      const json = { status: 'confirmed', summary: 'Back' };
      const { body } = await send(me(), 'PATCH', path, { json });
      expect(body).toMatchObject({ status: 'confirmed', summary: 'Back', start: sent['start']! });
      expect((await send(me(), 'DELETE', url('/events/dbmissing'))).status).toBe(404);
    });

    it('pages the list', async () => {
      await insert(event());
      await insert(event());
      const query = { maxResults: 1 };
      const first = (await send(me(), 'GET', url('/events'), { query })).body;
      expect(first.items).toHaveLength(1);
      const next = { ...query, pageToken: first.nextPageToken };
      const second = (await send(me(), 'GET', url('/events'), { query: next })).body;
      expect(second.items[0].id).not.toBe(first.items[0].id);
    });

    it('expands a month end that is clamped with BYSETPOS', async () => {
      const rule = 'RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30,31;BYSETPOS=-1';
      expect(await instances('2027-01-31', '2027-02-01', rule, 4)).toEqual([
        '2027-01-31',
        '2027-02-28',
        '2027-03-31',
        '2027-04-30',
      ]);
    });

    it('expands 29 February clamped with BYSETPOS', async () => {
      const rule = 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1';
      expect(await instances('2028-02-29', '2028-03-01', rule, 5)).toEqual([
        '2028-02-29',
        '2029-02-28',
        '2030-02-28',
        '2031-02-28',
        '2032-02-29',
      ]);
    });

    it('skips months without the day when the rule is not clamped', async () => {
      const dates = await instances('2027-01-31', '2027-02-01', 'RRULE:FREQ=MONTHLY', 3);
      expect(dates).toEqual(['2027-01-31', '2027-03-31', '2027-05-31']);
    });

    it('refuses DTSTART in the recurrence', async () => {
      const recurrence = ['DTSTART;VALUE=DATE:20270131', 'RRULE:FREQ=DAILY'];
      expect((await insert(event({ recurrence }))).status).toBe(400);
    });
  });
}
