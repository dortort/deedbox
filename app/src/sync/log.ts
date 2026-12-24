import type { DriveItem, NewItem } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import type { ActivityEvent } from '../vault/formats.ts';
import { converge, isMissing, RECHECK_MS, RETRY_MS, retryAt } from './converge.ts';
import type { Saved } from './converge.ts';
import type { DocRef, SyncDeps } from './docs.ts';
import { createWake } from './wake.ts';

export interface Log {
  append(e: ActivityEvent): Promise<void>;
  read(): Promise<ActivityEvent[]>;
  flush(): Promise<void>;
}

export interface LogOptions extends DocRef {
  /** Cache partition, as in createDocs. */
  vaultId: string;
  space: 'drive' | 'appDataFolder';
}

const IDLE_MS = 10_000;
const BATCH = 20;
const MAX_BYTES = 512 * 1024;
const MIME = 'application/x-ndjson';

function parse(text: string): ActivityEvent[] {
  return text.split('\n').flatMap((line) => {
    try {
      return line ? [JSON.parse(line) as ActivityEvent] : [];
    } catch {
      return [];
    }
  });
}

const order = ({ t, id }: ActivityEvent) => `${t} ${id}`;

function union(...lists: ActivityEvent[][]): ActivityEvent[] {
  const byId = new Map(lists.flat().map((event) => [event.id, event]));
  return [...byId.values()].toSorted((a, b) => (order(a) < order(b) ? -1 : 1));
}

function print(events: ActivityEvent[]): string {
  return events.map((event) => `${JSON.stringify(event)}\n`).join('');
}

type Queued = ActivityEvent & { key: number };

function withoutKey(queued: ActivityEvent & { key?: number }): ActivityEvent {
  const event = { ...queued };
  delete event.key;
  return event;
}

function has(events: ActivityEvent[], wanted: ActivityEvent[]): boolean {
  const ids = new Set(events.map(({ id }) => id));
  return wanted.every(({ id }) => ids.has(id));
}

export function createLog(d: SyncDeps, o: LogOptions): Log {
  const { auth, cache, clock, drive, locks } = d;
  const { fileId, vaultId, space } = o;
  /** By cache key: when an event was last uploaded, and the archive it went to. */
  const uploads = new Map<number, number>();
  const archivedIn = new Map<number, string>();
  const wake = createWake(clock, () => void flushQuietly());
  const idle = createWake(clock, () => void flushQuietly());

  const pending = () => cache.events(vaultId);

  /** The ID of the app-data folder cannot be used as a parent, only its name. */
  function folderOf({ parents: [parent = space] = [] }: DriveItem): string {
    return space === 'appDataFolder' ? space : parent;
  }

  async function archive(live: DriveItem, events: ActivityEvent[]): Promise<string> {
    const month = events.at(-1)?.t.slice(0, 7) ?? '';
    const name = `${month}.${live.name}`;
    const { driveId } = live;
    const parent = folderOf(live);
    const where = `name='${name.replace(/['\\]/g, '\\$&')}' and '${parent}' in parents`;
    let archived: DriveItem | undefined;
    for await (const found of drive.list(where, { space, ...(driveId && { driveId }) })) {
      archived ??= found;
    }
    const [newId] = archived ? [] : await drive.ids(1, space);
    const create: NewItem = {
      name,
      parents: [parent],
      mimeType: MIME,
      ...(live.appProperties && { appProperties: live.appProperties }),
    };
    const saved = await converge(
      d,
      archived ? { fileId: archived.id } : { fileId: newId ?? '', create },
      {
        parse,
        next: (remote = []) => (has(remote, events) ? null : print(union(remote, events))),
      },
    );
    if (!saved) throw new GoogleError('conflict', 409, 'archive');
    return saved.item.id;
  }

  /** Uploads what `ref` lacks. Drops events that are still there RECHECK_MS after their upload. */
  async function store(ref: DocRef, queued: Queued[]): Promise<Saved<ActivityEvent[]> | null> {
    if (queued.length === 0) return null;
    const isCheck = queued.every(({ key }) => uploads.has(key));
    const due = Math.max(...queued.map(({ key }) => uploads.get(key) ?? 0)) + RECHECK_MS;
    if (isCheck && clock.now() < due) {
      wake(due);
      return null;
    }
    const mine = queued.map(withoutKey);
    const saved = await converge(d, ref, {
      parse,
      next: (remote = []) => (has(remote, mine) ? null : print(union(remote, mine))),
    });
    if (!saved) {
      wake(clock.now() + RETRY_MS);
    } else if (isCheck && !saved.wrote) {
      await cache.dropEvents(queued.map(({ key }) => key));
    } else {
      for (const { key } of queued) uploads.set(key, clock.now());
      wake(clock.now() + RECHECK_MS);
    }
    return saved;
  }

  /** Runs under the lock of the live file. */
  async function save(): Promise<void> {
    const all = await pending();
    for (const archiveId of new Set(archivedIn.values())) {
      const moved = all.filter(({ key }) => archivedIn.get(key) === archiveId);
      await store({ fileId: archiveId }, moved);
    }
    const queued = all.filter(({ key }) => !archivedIn.has(key));
    const saved = await store(o, queued);
    if (saved && new Blob([print(saved.value)]).size > MAX_BYTES) await split(saved, queued);
  }

  async function split({ item, value }: Saved<ActivityEvent[]>, queued: Queued[]): Promise<void> {
    const half = Math.ceil(value.length / 2);
    const older = value.slice(0, half);
    // The archive first. Stopping in between leaves events in both files, and readers join by ID.
    const archiveId = await archive(item, older);
    const moved = new Set(older.map(({ id }) => id));
    // Their last check must look in the archive, or it would put them back into the live file.
    for (const { id, key } of queued) if (moved.has(id)) archivedIn.set(key, archiveId);
    // From what is there by now, because making the archive may have taken long.
    await converge(
      d,
      { fileId },
      {
        parse,
        next: (remote = []) =>
          remote.some(({ id }) => moved.has(id))
            ? print(remote.filter(({ id }) => !moved.has(id)))
            : null,
      },
    );
  }

  async function flush(): Promise<void> {
    if ((await pending()).length === 0) return;
    try {
      await auth.token();
      await locks.run(`doc:${fileId}`, save);
    } catch (error) {
      const at = retryAt(clock.now(), error);
      if (at !== null) wake(at);
      throw error;
    }
  }

  const flushQuietly = () => flush().catch(() => {});

  return {
    async append(event) {
      await cache.apply(vaultId, { put: [], remove: [], events: [event] });
      const unsent = (await pending()).filter(({ key }) => !uploads.has(key));
      if (unsent.length >= BATCH) void flushQuietly();
      else idle(clock.now() + IDLE_MS, true);
    },

    async read() {
      let saved: ActivityEvent[] = [];
      try {
        saved = parse(await (await drive.content(fileId)).text());
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
      return union(saved, (await pending()).map(withoutKey));
    },

    flush,
  };
}
