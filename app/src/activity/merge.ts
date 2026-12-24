import type { ActivityEvent } from '../vault/formats.ts';

/** What Drive says about the last change of a record or a file. */
export interface Trace {
  /** Its Drive ID. */
  id: string;
  kind: 'record' | 'file';
  page: string | null;
  createdAt: string;
  modifiedAt: string;
  by: string;
  /** For a record, the files it says or said something about. */
  files?: readonly string[];
}

export interface Entry {
  /** Stays the same while a burst goes on. */
  id: string;
  /** The last one of a burst, with everything that the burst has changed. */
  event: ActivityEvent;
  /** How many events it stands for. */
  n: number;
  /** For a document of the Inbox, the event that says what came of it. */
  outcome?: ActivityEvent;
}

const MINUTE = 60_000;
const MATCH = 2 * MINUTE;
/** A member's own app sends its events after a while. */
const GRACE = 5 * MINUTE;
const BURST = 10 * MINUTE;
/** A letter is saved again and again, and only the first time is logged. */
const SITTING = 12 * 60 * MINUTE;

/** Says that an edit which another event tells about reached Drive late. Nobody needs to see it. */
const SAVED = 'record.save';

const time = ({ t }: ActivityEvent) => Date.parse(t);

/** Every ID in the data of an event, among other texts. */
function dataTexts({ data = {} }: ActivityEvent): string[] {
  return Object.values(data)
    .flat()
    .filter((value) => typeof value === 'string');
}

/** The IDs of all that an event is about. */
export function subjectsOf(e: ActivityEvent): string[] {
  const { created = [], file, page } = e;
  return [file, page, ...created, ...dataTexts(e)].filter((id) => id !== undefined);
}

function explains(e: ActivityEvent, trace: Trace): boolean {
  if (e.by !== trace.by) return false;
  const later = Date.parse(trace.modifiedAt) - time(e);
  if (e.type === 'letter.save' && e.file === trace.id && later >= 0 && later < SITTING) return true;
  if (Math.abs(later) > MATCH) return false;
  if (e.type === SAVED) return trace.kind === 'record';
  // Of a file, only what is done to its whole record changes it too.
  const isDirect = e.file === trace.id || e.created?.includes(trace.id);
  return trace.kind === 'record' || isDirect === true || e.type.startsWith('page.');
}

/**
 * Entries for changes that no log tells about: those of partial members, and those made in Google
 * Drive itself. `logged` are the members who have a log.
 */
export function driveEdits(
  events: readonly ActivityEvent[],
  traces: readonly Trace[],
  o: { now: number; logged: ReadonlySet<string> },
): ActivityEvent[] {
  const about = new Map<string, ActivityEvent[]>();
  for (const event of events) {
    for (const id of new Set(subjectsOf(event))) {
      const known = about.get(id);
      if (known) known.push(event);
      else about.set(id, [event]);
    }
  }
  return traces.flatMap((trace): ActivityEvent[] => {
    const { by, createdAt, files = [], id, kind, modifiedAt, page } = trace;
    const modified = Date.parse(modifiedAt);
    if (o.logged.has(by) && o.now - modified < GRACE) return [];
    const candidates = [id, ...(page === null ? [] : [page]), ...files];
    const isKnown = candidates.some((key) => about.get(key)?.some((e) => explains(e, trace)));
    if (isKnown) return [];
    const isNew = modified - Date.parse(createdAt) <= MATCH;
    return [
      {
        id: `drive/${id}/${modifiedAt}`,
        t: modifiedAt,
        by,
        type: isNew ? 'outside.add' : 'outside.change',
        ...(page !== null && { page }),
        ...(kind === 'file' && { file: id }),
      },
    ];
  });
}

function textsAt({ data }: ActivityEvent, key: string): string[] {
  const value = data?.[key];
  return Array.isArray(value) ? value.filter((one) => typeof one === 'string') : [];
}

/** Whether an event is one step of filing a document, which the last event sums up. */
function isStep(e: ActivityEvent, accept: ActivityEvent): boolean {
  if (e.by !== accept.by || time(accept) - time(e) > MATCH) return false;
  const id = e.data?.['id'];
  const has = (key: string) => typeof id === 'string' && textsAt(accept, key).includes(id);
  switch (e.type) {
    case 'page.create':
      return !!e.created?.length && e.created.every((made) => accept.created?.includes(made));
    case 'file.file':
    case 'file.rename':
      return e.file === accept.file;
    case 'folder.create':
      return e.page === accept.page;
    case 'page.update': {
      const filled = [...textsAt(accept, 'fields'), 'files', 'reminders', 'connections'];
      return e.page === accept.page && textsAt(e, 'keys').every((key) => filled.includes(key));
    }
    case 'reminder.create':
      return e.page === accept.page && has('reminders');
    case 'connection.add':
      return e.page === accept.page && has('connections');
    default:
      return false;
  }
}

function stepsOf(events: readonly ActivityEvent[]): Set<string> {
  const steps = new Set<string>();
  for (const [i, accept] of events.entries()) {
    if (accept.type !== 'inbox.accept') continue;
    for (let j = i - 1; j >= 0; j--) {
      const e = events[j];
      if (!e || time(accept) - time(e) > MATCH) break;
      if (isStep(e, accept)) steps.add(e.id);
    }
  }
  return steps;
}

const REPEATED = new Set(['page.update', 'letter.save', 'view']);

function joined(before: ActivityEvent, e: ActivityEvent): ActivityEvent {
  const keys = new Set([...textsAt(before, 'keys'), ...textsAt(e, 'keys')]);
  return keys.size === 0 ? e : { ...e, data: { ...e.data, keys: [...keys] } };
}

/** What there is to show of events in the order of time, the newest first. */
export function groupEvents(events: readonly ActivityEvent[]): Entry[] {
  const steps = stepsOf(events);
  const accepts = events.filter(({ type }) => type === 'inbox.accept');
  const outcomes = new Map(accepts.map((e) => [e.file, e]));
  const entries: Entry[] = [];
  /** The last entry of each record or file, which another change of the same kind goes on with. */
  const last = new Map<string, Entry>();
  for (const event of events) {
    if (steps.has(event.id) || event.type === SAVED) continue;
    const { file, page, type } = event;
    const subject = page ?? file ?? '';
    const before = last.get(subject);
    const isSame =
      REPEATED.has(type) &&
      before?.event.type === type &&
      before.event.by === event.by &&
      time(event) - time(before.event) <= BURST;
    if (isSame) {
      before.event = joined(before.event, event);
      before.n += 1;
      continue;
    }
    const isDocument = type === 'file.upload' || type === 'inbox.accept';
    const outcome = isDocument ? outcomes.get(file) : undefined;
    const entry: Entry = { id: event.id, event, n: 1, ...(outcome && { outcome }) };
    entries.push(entry);
    last.set(subject, entry);
  }
  // A burst stands where it ended.
  return entries.toSorted((a, b) => (a.event.t < b.event.t ? 1 : a.event.t > b.event.t ? -1 : 0));
}
