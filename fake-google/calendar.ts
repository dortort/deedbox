import { randomBytes } from 'node:crypto';
import type { FakeCalendar } from './index.ts';
import {
  Pager,
  flag,
  hasScope,
  signedIn,
  unmodelled,
  type Answer,
  type Call,
  type User,
} from './call.ts';
import { ApiError, invalid } from './errors.ts';
import { occurrences, parseRule } from './recurrence.ts';
import { isObject, type Json, type JsonObject } from './schema.ts';

const FOUR_WEEKS = 40_320;

interface Event {
  id: string;
  /** What the client sent, with later patches merged in. */
  body: JsonObject;
  status: string;
  created: number;
  updated: number;
  sequence: number;
}

interface Calendar {
  id: string;
  owner: string;
  /** Null for the primary calendar, which no app created. */
  app: string | null;
  body: JsonObject;
  events: Map<string, Event>;
}

const notFound = () => new ApiError(404, 'notFound', 'Not Found');
const iso = (ms: number) => new Date(ms).toISOString();

/** Fields a client may send back but that the server decides. */
const SERVER_FIELDS = ['kind', 'htmlLink', 'created', 'updated', 'iCalUID', 'sequence', 'id'];

const without = (o: JsonObject, names: string[]): JsonObject =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !names.includes(k)));

function merge(old: JsonObject, change: JsonObject): JsonObject {
  const next = { ...old };
  for (const [k, v] of Object.entries(change)) {
    const before = next[k];
    if (v === null) delete next[k];
    else next[k] = isObject(v) && isObject(before) ? merge(before, v) : v;
  }
  return next;
}

const day = (time: Json | undefined) => {
  if (!isObject(time)) return null;
  const { date, dateTime } = time;
  return typeof date === 'string' ? date : typeof dateTime === 'string' ? dateTime : null;
};
const at = (time: Json | undefined) => Date.parse(day(time) ?? '');

/** Moves a start or end by whole days and keeps its time of day. */
function shift(time: JsonObject, days: number): JsonObject {
  const text = day(time)!;
  const moved = new Date(Date.parse(text.slice(0, 10)) + days * 86_400_000);
  const date = moved.toISOString().slice(0, 10);
  return 'date' in time ? { ...time, date } : { ...time, dateTime: date + text.slice(10) };
}

export class Calendars {
  now: () => number;
  #calendars = new Map<string, Calendar>();
  #pager = new Pager();

  constructor(now: () => number) {
    this.now = now;
  }

  addPrimary(user: User): void {
    this.#calendars.set(user.email, {
      id: user.email,
      owner: user.permissionId,
      app: null,
      body: { summary: user.email, timeZone: 'UTC' },
      events: new Map(),
    });
  }

  /** The calendars apps made for this person, without cancelled events. */
  inspect(user: User): FakeCalendar[] {
    return [...this.#calendars.values()]
      .filter((c) => c.owner === user.permissionId && c.app !== null)
      .map((c) => ({
        id: c.id,
        summary: c.body['summary'] as string,
        timeZone: c.body['timeZone'] as string,
        events: [...c.events.values()]
          .filter((e) => e.status !== 'cancelled')
          .map((e) => ({ id: e.id, body: structuredClone(e.body) })),
      }));
  }

  call(id: string, call: Call): Answer {
    switch (id) {
      case 'calendarList.list':
        return this.#list(call);
      case 'calendars.insert':
        return this.#insert(call);
      case 'calendars.get':
        return this.#resource(this.#calendar(call));
      case 'calendars.patch': {
        const calendar = this.#calendar(call);
        calendar.body = this.#calendarBody(merge(calendar.body, call.body));
        return this.#resource(calendar);
      }
      case 'calendars.delete': {
        const calendar = this.#calendar(call);
        if (calendar.app === null) {
          throw new ApiError(400, 'cannotDeletePrimaryCalendar', 'Cannot delete primary calendar.');
        }
        this.#calendars.delete(calendar.id);
        return null;
      }
      case 'events.insert':
        return this.#insertEvent(call);
      case 'events.get':
        return this.#eventResource(this.#calendar(call), this.#event(call));
      case 'events.patch':
      case 'events.update':
        return this.#change(call, id === 'events.patch');
      case 'events.delete':
        return this.#cancel(call);
      case 'events.list':
        return this.#listEvents(call);
      case 'events.instances':
        return this.#instances(call);
      default:
        return unmodelled(`calendar.${id}`);
    }
  }

  // Calendars

  #calendar(call: Call): Calendar {
    const user = signedIn(call.caller);
    const id = call.path['calendarId']!;
    const calendar = this.#calendars.get(id === 'primary' ? user.email : id);
    if (!calendar || calendar.owner !== user.permissionId) throw notFound();
    const all = ['calendar', 'calendar.events', 'calendar.readonly', 'calendar.calendars'];
    if (calendar.app !== call.caller.app && !all.some((s) => hasScope(call.caller, s))) {
      throw notFound();
    }
    return calendar;
  }

  #calendarBody(body: JsonObject): JsonObject {
    const { summary, timeZone = 'UTC' } = body;
    if (typeof summary !== 'string') throw new ApiError(400, 'required', 'Missing summary.');
    try {
      Intl.DateTimeFormat('en', { timeZone: timeZone as string });
    } catch {
      throw invalid('Invalid time zone.');
    }
    return { ...without(body, ['kind', 'id']), timeZone };
  }

  #resource(c: Calendar): JsonObject {
    return { kind: 'calendar#calendar', id: c.id, ...c.body };
  }

  #insert(call: Call): JsonObject {
    const user = signedIn(call.caller);
    const calendar: Calendar = {
      id: `c_${randomBytes(32).toString('hex')}@group.calendar.google.com`,
      owner: user.permissionId,
      app: call.caller.app,
      body: this.#calendarBody(call.body),
      events: new Map(),
    };
    this.#calendars.set(calendar.id, calendar);
    return this.#resource(calendar);
  }

  #list(call: Call): JsonObject {
    const user = signedIn(call.caller);
    return {
      kind: 'calendar#calendarList',
      items: [...this.#calendars.values()]
        .filter((c) => c.owner === user.permissionId)
        .map((c) => ({
          kind: 'calendar#calendarListEntry',
          id: c.id,
          accessRole: 'owner',
          ...c.body,
          ...(c.app === null && { primary: true }),
        })),
    };
  }

  // Events

  #event(call: Call): Event {
    const event = this.#calendar(call).events.get(call.path['eventId']!);
    if (!event) throw notFound();
    return event;
  }

  #eventResource(c: Calendar, e: Event): JsonObject {
    return {
      kind: 'calendar#event',
      id: e.id,
      htmlLink: `https://www.google.com/calendar/event?eid=${e.id}`,
      created: iso(e.created),
      updated: iso(e.updated),
      iCalUID: `${e.id}@google.com`,
      sequence: e.sequence,
      reminders: { useDefault: true },
      ...e.body,
      status: e.status,
    };
  }

  #check(body: JsonObject): JsonObject {
    const { start, end, reminders, recurrence } = body;
    for (const [name, time] of Object.entries({ start, end })) {
      if (day(time) === null) throw new ApiError(400, 'required', `Missing ${name} time.`);
      if (Number.isNaN(at(time))) throw invalid(`Invalid ${name} time.`);
    }
    if (isObject(start) && isObject(end) && 'date' in start !== 'date' in end) {
      throw invalid('Start and end times must either both be date or both be dateTime.');
    }
    if (at(end) <= at(start)) {
      throw new ApiError(400, 'timeRangeEmpty', 'The specified time range is empty.');
    }
    if (isObject(reminders)) {
      const overrides = (reminders['overrides'] ?? []) as JsonObject[];
      if (reminders['useDefault'] === true && overrides.length > 0) {
        throw new ApiError(
          400,
          'cannotUseDefaultRemindersAndSpecifyOverride',
          'Cannot specify both default reminders and overrides at the same time.',
        );
      }
      if (overrides.length > 5) throw invalid('An event has at most 5 reminder overrides.');
      for (const { method, minutes } of overrides) {
        if (method !== 'email' && method !== 'popup') throw invalid('Invalid reminder method.');
        if (typeof minutes !== 'number' || minutes < 0 || minutes > FOUR_WEEKS) {
          throw invalid('Reminder minutes must be between 0 and 40320.');
        }
      }
    }
    if (Array.isArray(recurrence)) {
      for (const line of recurrence as string[]) {
        if (/^DT(START|END)/.test(line)) throw invalid('Invalid recurrence rule.');
        parseRule(line);
      }
    }
    return body;
  }

  #insertEvent(call: Call): JsonObject {
    const calendar = this.#calendar(call);
    const id = (call.body['id'] as string | undefined) ?? randomBytes(13).toString('hex');
    if (!/^[a-v0-9]{5,1024}$/.test(id)) throw invalid('Invalid resource id value.');
    if (calendar.events.has(id)) {
      throw new ApiError(409, 'duplicate', 'The requested identifier already exists.');
    }
    const now = this.now();
    const event: Event = {
      id,
      body: this.#check(without(call.body, SERVER_FIELDS)),
      status: (call.body['status'] as string | undefined) ?? 'confirmed',
      created: now,
      updated: now,
      sequence: 0,
    };
    calendar.events.set(id, event);
    return this.#eventResource(calendar, event);
  }

  #change(call: Call, patch: boolean): JsonObject {
    const event = this.#event(call);
    const sent = without(call.body, SERVER_FIELDS);
    event.body = this.#check(patch ? merge(event.body, sent) : sent);
    event.status = (sent['status'] as string | undefined) ?? (patch ? event.status : 'confirmed');
    event.updated = this.now();
    event.sequence += 1;
    return this.#eventResource(this.#calendar(call), event);
  }

  #cancel(call: Call): null {
    const event = this.#event(call);
    if (event.status === 'cancelled') {
      throw new ApiError(410, 'deleted', 'Resource has been deleted');
    }
    event.status = 'cancelled';
    event.updated = this.now();
    return null;
  }

  #window(call: Call): (e: JsonObject) => boolean {
    const bound = (name: string) => {
      const value = call.query.get(name);
      if (value === null) return null;
      // Calendar refuses a time without an offset.
      if (!/T.*(Z|[+-]\d\d:\d\d)$/.test(value) || Number.isNaN(Date.parse(value))) {
        throw new ApiError(400, 'badRequest', 'Bad Request');
      }
      return Date.parse(value);
    };
    const [min, max] = [bound('timeMin'), bound('timeMax')];
    return (e) => (min === null || at(e['end']) > min) && (max === null || at(e['start']) < max);
  }

  *#expand(resource: JsonObject): Generator<JsonObject> {
    const { start, end, recurrence } = resource;
    const [line] = (recurrence ?? []) as string[];
    if (line === undefined || !isObject(start) || !isObject(end)) return;
    const first = day(start)!.slice(0, 10);
    for (const date of occurrences(first, line)) {
      const days = (Date.parse(date) - Date.parse(first)) / 86_400_000;
      const begin = shift(start, days);
      const moment = 'date' in begin ? date : new Date(at(begin)).toISOString();
      yield {
        ...without(resource, ['recurrence']),
        id: `${resource['id'] as string}_${moment.replace(/[-:]|\.\d+/g, '')}`,
        recurringEventId: resource['id']!,
        originalStartTime: begin,
        start: begin,
        end: shift(end, days),
      };
    }
  }

  #page(call: Call, calendar: Calendar, events: () => JsonObject[]): JsonObject {
    const limits = { standard: 250, max: 2500, param: 'maxResults' };
    const { ids, next } = this.#pager.page(call, limits, () =>
      events().map((e) => JSON.stringify(e)),
    );
    return {
      kind: 'calendar#events',
      summary: calendar.body['summary']!,
      timeZone: calendar.body['timeZone']!,
      updated: iso(this.now()),
      accessRole: 'owner',
      items: ids.map((e) => JSON.parse(e) as JsonObject),
      ...(next !== null && { nextPageToken: next }),
    };
  }

  #instances(call: Call): JsonObject {
    const calendar = this.#calendar(call);
    const event = this.#event(call);
    const inWindow = this.#window(call);
    return this.#page(call, calendar, () =>
      [...this.#expand(this.#eventResource(calendar, event))].filter(inWindow),
    );
  }

  #listEvents(call: Call): JsonObject {
    const { query } = call;
    const calendar = this.#calendar(call);
    const inWindow = this.#window(call);
    const single = flag(call, 'singleEvents');
    const orderBy = query.get('orderBy');
    if (orderBy === 'startTime' && !single) {
      throw new ApiError(
        400,
        'badRequest',
        'The requested ordering is not available for the particular query.',
      );
    }
    const updatedMin = Date.parse(query.get('updatedMin') ?? iso(0));
    const wanted = query.getAll('privateExtendedProperty').map((pair) => {
      const cut = pair.indexOf('=');
      if (cut < 1) throw invalid('Invalid Value', 'privateExtendedProperty');
      return [pair.slice(0, cut), pair.slice(cut + 1)] as const;
    });
    const tagged = (e: Event) => {
      const extended = e.body['extendedProperties'];
      const own = isObject(extended) && isObject(extended['private']) ? extended['private'] : {};
      return wanted.every(([k, v]) => own[k] === v);
    };
    return this.#page(call, calendar, () => {
      const events = [...calendar.events.values()]
        .filter((e) => e.status !== 'cancelled' || flag(call, 'showDeleted'))
        .filter((e) => e.updated >= updatedMin && tagged(e))
        .toSorted((a, b) => a.updated - b.updated)
        .map((e) => this.#eventResource(calendar, e));
      if (!single) {
        // A series is in the window when any of its instances is.
        return events.filter((e) =>
          e['recurrence'] ? [...this.#expand(e)].some(inWindow) : inWindow(e),
        );
      }
      const flat = events
        .flatMap((e) => (e['recurrence'] ? [...this.#expand(e)] : [e]))
        .filter(inWindow);
      return orderBy === 'startTime'
        ? flat.toSorted((a, b) => at(a['start']) - at(b['start']))
        : flat;
    });
  }
}
