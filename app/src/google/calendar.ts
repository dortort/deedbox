import type { App } from '../app.ts';
import { createLimit } from '../core/limit.ts';
import type { GoogleRequest } from './http.ts';

export interface CalendarInfo {
  id: string;
  summary: string;
  timeZone: string;
}

/** A day, or a moment with its offset. */
export type EventTime = { date: string } | { dateTime: string };

export interface EventInput {
  id?: string;
  status?: 'confirmed';
  summary: string;
  description?: string;
  start: EventTime;
  /** Exclusive: an event of one day ends on the next. */
  end: EventTime;
  transparency?: 'transparent';
  /** Null in a patch ends a series. */
  recurrence?: string[] | null;
  reminders?: { useDefault: false; overrides: { method: 'email'; minutes: number }[] };
  extendedProperties?: { private: Record<string, string> };
  source?: { title: string; url: string };
}

export interface CalendarEvent extends Omit<EventInput, 'status'> {
  id: string;
  status: string;
}

export interface EventWindow {
  timeMin?: string;
  timeMax?: string;
}

/** Calendars this app has made. The permission reaches no others. */
export interface Calendar {
  calendars: {
    insert(c: Omit<CalendarInfo, 'id'>): Promise<CalendarInfo>;
    get(id: string): Promise<CalendarInfo>;
    patch(id: string, change: Partial<Omit<CalendarInfo, 'id'>>): Promise<CalendarInfo>;
    delete(id: string): Promise<void>;
  };
  events: {
    list(calendarId: string, o?: EventWindow): AsyncIterable<CalendarEvent>;
    insert(calendarId: string, event: EventInput): Promise<CalendarEvent>;
    patch(calendarId: string, id: string, event: Partial<EventInput>): Promise<CalendarEvent>;
    delete(calendarId: string, id: string): Promise<void>;
    instances(calendarId: string, id: string, o?: EventWindow): AsyncIterable<CalendarEvent>;
  };
}

const API = 'https://www.googleapis.com/calendar/v3/calendars';
const WRITE_MS = 30_000;

const calendarUrl = (id: string) => `${API}/${encodeURIComponent(id)}`;
const eventsUrl = (calendarId: string, id?: string) =>
  `${calendarUrl(calendarId)}/events${id === undefined ? '' : `/${encodeURIComponent(id)}`}`;

export function createCalendar({ http, clock }: Pick<App, 'http' | 'clock'>): Calendar {
  // Google refuses quick successive writes to one calendar.
  const inTurn = createLimit(1);
  const write = <T>(r: () => GoogleRequest) => inTurn(() => http.json<T>(r()));

  async function* pages(url: string, window: EventWindow): AsyncIterable<CalendarEvent> {
    let pageToken: string | undefined;
    do {
      const page: { items?: CalendarEvent[]; nextPageToken?: string } = await http.json({
        url,
        query: { ...window, maxResults: 2500, pageToken },
      });
      yield* page.items ?? [];
      pageToken = page.nextPageToken;
    } while (pageToken);
  }

  return {
    calendars: {
      insert: (json) =>
        // Sent once: nobody could find the calendar of a try whose answer was lost.
        write(() => ({ method: 'POST', url: API, json, deadline: clock.now() + WRITE_MS })),
      get: (id) => http.json({ url: calendarUrl(id) }),
      patch: (id, json) => write(() => ({ method: 'PATCH', url: calendarUrl(id), json })),
      delete: (id) => write(() => ({ method: 'DELETE', url: calendarUrl(id) })),
    },
    events: {
      list: (calendarId, o = {}) => pages(eventsUrl(calendarId), o),
      insert: (calendarId, json) =>
        write(() => ({ method: 'POST', url: eventsUrl(calendarId), json })),
      patch: (calendarId, id, json) =>
        write(() => ({ method: 'PATCH', url: eventsUrl(calendarId, id), json })),
      delete: (calendarId, id) =>
        write(() => ({ method: 'DELETE', url: eventsUrl(calendarId, id) })),
      instances: (calendarId, id, o = {}) => pages(`${eventsUrl(calendarId, id)}/instances`, o),
    },
  };
}
