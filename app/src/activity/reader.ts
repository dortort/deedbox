import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { Drive, DriveItem } from '../google/drive.ts';
import { isMissing, revision } from '../sync/converge.ts';
import { archiveMonth, readEvents, union } from '../sync/log.ts';
import type { ActivityEvent } from '../vault/formats.ts';

export interface Reader {
  /** In the order of time. Null until they have been read once. */
  events: ReadonlySignal<readonly ActivityEvent[] | null>;
  /** The newest month that is not complete yet, because an archive of it was not read. */
  before: ReadonlySignal<string | null>;
  /** Why the last attempt failed. */
  error: ReadonlySignal<unknown>;
  refresh: () => Promise<void>;
  /** Goes one month of archives further back. */
  more: () => Promise<void>;
}

export interface Source {
  /** Live files and archives, of one person or of several. */
  files(): Promise<readonly DriveItem[]>;
  /** What this device has not sent yet. */
  unsent(): Promise<readonly ActivityEvent[]>;
}

/** Fewer than this look like the whole history when they are only the rest of it. */
const ENOUGH = 20;

const monthOf = (t: string) => t.slice(0, 7);

/**
 * Reads logs from the newest event back. An archive is named after the month of its last event, so
 * events of a month are shown only when no unread archive can hold others from in between.
 */
export function createReader(drive: Pick<Drive, 'content'>, source: Source): Reader {
  const events = signal<readonly ActivityEvent[] | null>(null);
  const before = signal<string | null>(null);
  const error = signal<unknown>(null);
  const contents = new Map<string, { revision: string | undefined; events: ActivityEvent[] }>();
  /** The oldest month whose archives are read. */
  let from: string | null = null;
  let isMore = false;

  async function contentOf(file: DriveItem): Promise<ActivityEvent[]> {
    const known = contents.get(file.id);
    if (known && known.revision === revision(file)) return known.events;
    try {
      const read = await readEvents(drive, file.id);
      contents.set(file.id, { revision: revision(file), events: read });
      return read;
    } catch (cause) {
      if (isMissing(cause)) return [];
      throw cause;
    }
  }

  async function load(): Promise<void> {
    let goesBack = isMore;
    let isDone = isMore;
    isMore = false;
    try {
      const files = await source.files();
      const months = files.map(({ name }) => archiveMonth(name)).filter((month) => month !== null);
      const older = () =>
        months
          .filter((month) => from === null || month < from)
          .toSorted()
          .at(-1) ?? null;
      for (;;) {
        if (goesBack) from = older() ?? from;
        const wanted = files.filter(({ name }) => {
          const month = archiveMonth(name);
          return month === null || (from !== null && month >= from);
        });
        const read = await Promise.all(wanted.map(contentOf));
        const unread = older();
        const complete = union(...read, [...(await source.unsent())]).filter(
          ({ t }) => unread === null || monthOf(t) > unread,
        );
        isDone ||= unread === null || complete.length >= ENOUGH;
        if (isDone) {
          events.value = complete;
          before.value = unread;
          error.value = null;
          return;
        }
        goesBack = true;
      }
    } catch (cause) {
      error.value = cause;
    }
  }

  let last = Promise.resolve();
  let queued: Promise<void> | null = null;
  /** One at a time, and one that has not begun yet serves everybody who asks. */
  function refresh(): Promise<void> {
    queued ??= last = last.then(() => {
      queued = null;
      return load();
    });
    return queued;
  }

  return {
    events,
    before,
    error,
    refresh,
    more() {
      isMore = true;
      return refresh();
    },
  };
}
