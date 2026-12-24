import type { App } from '../app.ts';
import { uuid } from '../core/ids.ts';
import { saveBlob } from '../preview/download.ts';
import { t } from './strings.ts';

/** More than this in memory ends many a tab on a phone. */
export const SAFE_IN_MEMORY = 500 * 1024 ** 2;

/** A browser gives no sign when it has read the whole copy, so it stays for a while. */
const COPY_LIFE = 5 * 60_000;
/** Chrome writes to a second file beside it, with a longer name. */
const COPY = /^export-[\w-]+\.zip/;

export type PlaceKind = 'picked' | 'device' | 'memory';

export interface Place {
  kind: PlaceKind;
  /** What the person has called the ZIP. */
  name: string;
  /** Resolves once the ZIP is saved. When it rejects, nothing of it remains. */
  write(zip: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<void>;
}

type SavePicker = (o: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<FileSystemFileHandle & { remove?: () => Promise<void> }>;

const pickerOf = () => (globalThis as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
const lockOf = (name: string) => `export:${name}`;

async function hasRoomFor(bytes: number): Promise<boolean> {
  if (!('createWritable' in (globalThis.FileSystemFileHandle?.prototype ?? {}))) return false;
  try {
    // Some private windows have no such storage.
    await navigator.storage.getDirectory();
    const { quota = 0, usage = 0 } = await navigator.storage.estimate();
    return quota - usage > bytes;
  } catch {
    return false;
  }
}

/** Where the ZIP goes while it is made, in the order of preference. */
export async function kindOfPlace(bytes: number): Promise<PlaceKind> {
  if (pickerOf()) return 'picked';
  return (await hasRoomFor(bytes)) ? 'device' : 'memory';
}

async function throughPicker(pick: SavePicker, suggestedName: string): Promise<Place> {
  const types = [{ description: t('zipType'), accept: { 'application/zip': ['.zip'] } }];
  const handle = await pick({ suggestedName, types });
  return {
    kind: 'picked',
    name: handle.name,
    async write(zip, signal) {
      // The browser makes the file as soon as its name is chosen. One that was there before stays.
      const isNew = (await handle.getFile()).size === 0;
      try {
        await zip.pipeTo(await handle.createWritable(), { signal });
      } catch (error) {
        if (isNew) await handle.remove?.().catch(() => {});
        throw error;
      }
    },
  };
}

async function removeCopy(folder: FileSystemDirectoryHandle, name: string): Promise<void> {
  await folder.removeEntry(name).catch((error: unknown) => console.warn(error));
}

function throughDevice({ auth, clock, locks }: App, name: string): Place {
  return {
    kind: 'device',
    name,
    write: (zip, signal) =>
      new Promise((resolve, reject) => {
        const copy = `export-${uuid()}.zip`;
        const work = async () => {
          const folder = await navigator.storage.getDirectory();
          try {
            const handle = await folder.getFileHandle(copy, { create: true });
            await zip.pipeTo(await handle.createWritable(), { signal });
            saveBlob(await handle.getFile(), name);
            resolve();
            await clock.sleep(COPY_LIFE, auth.session()).catch(() => {});
          } finally {
            await removeCopy(folder, copy);
          }
        };
        locks.run(lockOf(copy), work).catch(reject);
      }),
  };
}

const throughMemory = (name: string): Place => ({
  kind: 'memory',
  name,
  async write(zip, signal) {
    const headers = { 'Content-Type': 'application/zip' };
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const blob = new Response(readable, { headers }).blob();
    // It would only say that something went wrong. The other end knows what.
    blob.catch(() => {});
    await zip.pipeTo(writable, { signal });
    saveBlob(await blob, name);
  },
});

/**
 * Must be called while a click is handled, because the browser asks the person where to save it.
 * Null when they close that window.
 */
export async function choosePlace(app: App, name: string, bytes: number): Promise<Place | null> {
  const pick = pickerOf();
  if (pick) {
    try {
      return await throughPicker(pick, name);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return null;
      // Some browsers have the window and never let a page open it.
      console.warn(error);
    }
  }
  return (await hasRoomFor(bytes)) ? throughDevice(app, name) : throughMemory(name);
}

/** Copies stay behind when a tab closes too early. They hold documents that nothing protects. */
export async function clearCopies({ locks }: Pick<App, 'locks'>): Promise<void> {
  const folder = await navigator.storage.getDirectory();
  for await (const name of folder.keys()) {
    const [copy] = COPY.exec(name) ?? [];
    if (copy === undefined) continue;
    await locks.run(lockOf(copy), () => removeCopy(folder, name), { ifAvailable: true });
  }
}
