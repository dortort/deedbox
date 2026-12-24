import type { Drive, DriveItem, NewItem } from '../google/drive.ts';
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
  /**
   * Forgets everything for good: the archives, the earlier versions and what is unsent. Another
   * device that has added something in the last minute can put that back.
   */
  clear(): Promise<void>;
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

export async function readEvents(
  drive: Pick<Drive, 'content'>,
  fileId: string,
): Promise<ActivityEvent[]> {
  return parse(await (await drive.content(fileId)).text());
}

/** The month up to which an archive goes, or null for a live file. */
export function archiveMonth(name: string): string | null {
  return /^(\d{4}-\d{2})\../.exec(name)?.[1] ?? null;
}

const order = ({ t, id }: ActivityEvent) => `${t} ${id}`;

/** Each event once, the oldest first. */
export function union(...lists: ActivityEvent[][]): ActivityEvent[] {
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

  /** Archives, and further copies that devices have made at the same time. */
  async function others(live: DriveItem): Promise<string[]> {
    const { driveId, name } = live;
    const where = `'${folderOf(live)}' in parents`;
    const found: string[] = [];
    for await (const item of drive.list(where, { space, ...(driveId && { driveId }) })) {
      const isArchive = archiveMonth(item.name) !== null && item.name.endsWith(`.${name}`);
      if (item.id !== fileId && (item.name === name || isArchive)) found.push(item.id);
    }
    return found;
  }

  async function removeSaved(): Promise<void> {
    const live = await drive.get(fileId);
    for (const id of await others(live)) {
      await drive.delete(id).catch((error: unknown) => {
        if (!isMissing(error)) throw error;
      });
    }
    const emptied = await converge(
      d,
      { fileId },
      { parse, next: (remote = []) => (remote.length > 0 ? '' : null) },
    );
    if (!emptied) throw new GoogleError('conflict', 409, 'clear');
    const revisions = await drive.revisions(fileId);
    // Only those before it, because another device may have saved something since.
    const at = revisions.findIndex(({ id }) => id === emptied.item.headRevisionId);
    for (const { id } of revisions.slice(0, at)) await drive.deleteRevision(fileId, id);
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
        saved = await readEvents(drive, fileId);
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
      return union(saved, (await pending()).map(withoutKey));
    },

    flush,

    async clear() {
      await auth.token();
      await locks.run(`doc:${fileId}`, async () => {
        const queued = await pending();
        await removeSaved().catch((error: unknown) => {
          if (!isMissing(error)) throw error;
        });
        await cache.dropEvents(queued.map(({ key }) => key));
      });
    },
  };
}
