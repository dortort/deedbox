import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { App } from '../app.ts';
import { testClock, testLocks } from '../core/testing.ts';
import { choosePlace, clearCopies, kindOfPlace } from './place.ts';

const root = () => navigator.storage.getDirectory();
const names = async () => {
  const found: string[] = [];
  for await (const name of (await root()).keys()) found.push(name);
  return found;
};

function device() {
  const clock = testClock();
  const session = new AbortController();
  const auth = { session: () => session.signal };
  return { app: { auth, clock, locks: testLocks() } as unknown as App, clock, session };
}

const zipOf = (...parts: string[]) => new Response(new Blob(parts)).body ?? new ReadableStream();
/** Breaks after its first part. */
function brokenZip(error: unknown = new Error('broken')): ReadableStream<Uint8Array> {
  let sent = false;
  return new ReadableStream({
    pull(out) {
      if (sent) out.error(error);
      else out.enqueue(new TextEncoder().encode('half'));
      sent = true;
    },
  });
}
const never = () => new AbortController().signal;
const stubPicker = (pick: unknown) => vi.stubGlobal('showSaveFilePicker', pick);

const saved: { name: string; blob: Blob }[] = [];
beforeEach(() => {
  stubPicker(undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  saved.length = 0;
  let last = new Blob();
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    last = blob as Blob;
    return 'blob:x';
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ name: this.download, blob: last });
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  const folder = await root();
  for (const name of await names()) await folder.removeEntry(name);
});

const pickedFile = async (name: string) => (await root()).getFileHandle(name, { create: true });
const textOf = async (name: string) =>
  (await (await (await root()).getFileHandle(name)).getFile()).text();

it('writes to the file that the person chooses', async () => {
  const pick = vi.fn(() => pickedFile('Mine.zip'));
  stubPicker(pick);
  expect(await kindOfPlace(1)).toBe('picked');
  const choosing = choosePlace(device().app, 'Rivers 2027-01-01.zip', 1);
  // Later the browser no longer takes it for an answer to the click.
  expect(pick).toHaveBeenCalledWith(
    expect.objectContaining({ suggestedName: 'Rivers 2027-01-01.zip' }),
  );
  const place = await choosing;
  expect(place).toMatchObject({ kind: 'picked', name: 'Mine.zip' });
  await place?.write(zipOf('one', 'two'), never());
  expect(await textOf('Mine.zip')).toBe('onetwo');
  expect(saved).toEqual([]);
});

it('goes no further when the person closes the window', async () => {
  stubPicker(async () => Promise.reject(new DOMException('closed', 'AbortError')));
  expect(await choosePlace(device().app, 'a.zip', 1)).toBeNull();
});

it('does without the window where the browser does not allow it', async () => {
  stubPicker(async () => Promise.reject(new DOMException('no', 'SecurityError')));
  expect(await choosePlace(device().app, 'a.zip', 1)).toMatchObject({ kind: 'device' });
});

it('removes an unfinished file, and keeps one that was there before', async () => {
  stubPicker(() => pickedFile('New.zip'));
  const place = await choosePlace(device().app, 'a.zip', 1);
  await expect(place?.write(brokenZip(), never())).rejects.toThrow('broken');
  expect(await names()).toEqual([]);

  const old = await (await pickedFile('Old.zip')).createWritable();
  await old.write('last year');
  await old.close();
  stubPicker(() => pickedFile('Old.zip'));
  const other = await choosePlace(device().app, 'a.zip', 1);
  await expect(other?.write(brokenZip(), never())).rejects.toThrow('broken');
  expect(await textOf('Old.zip')).toBe('last year');
});

it('makes it in the storage of the browser, saves it, and clears the copy later', async () => {
  const { app, clock } = device();
  expect(await kindOfPlace(1)).toBe('device');
  const place = await choosePlace(app, 'Rivers.zip', 1);
  expect(place).toMatchObject({ kind: 'device', name: 'Rivers.zip' });
  await place?.write(zipOf('one', 'two'), never());
  expect(saved.map(({ name }) => name)).toEqual(['Rivers.zip']);
  expect(await saved[0]?.blob.text()).toBe('onetwo');

  await clock.advance(60_000);
  // Another tab that starts now leaves it alone.
  await clearCopies(app);
  expect(await names()).toHaveLength(1);
  await clock.advance(5 * 60_000);
  await vi.waitFor(async () => expect(await names()).toEqual([]));
});

it('clears the copy at once when the person signs out', async () => {
  const { app, session } = device();
  await (await choosePlace(app, 'a.zip', 1))?.write(zipOf('one'), never());
  expect(await names()).toHaveLength(1);
  session.abort();
  await vi.waitFor(async () => expect(await names()).toEqual([]));
});

it('keeps no copy of an export that failed or was cancelled', async () => {
  const { app } = device();
  const place = await choosePlace(app, 'a.zip', 1);
  await expect(place?.write(brokenZip(), never())).rejects.toThrow('broken');
  const stopping = new AbortController();
  const writing = place?.write(new ReadableStream(), stopping.signal);
  await vi.waitFor(async () => expect(await names()).not.toEqual([]));
  stopping.abort(new Error('enough'));
  await expect(writing).rejects.toThrow('enough');
  await vi.waitFor(async () => expect(await names()).toEqual([]));
  expect(saved).toEqual([]);
});

it('tries again to remove a file that the browser has not let go of yet', async () => {
  const held = new DOMException('held', 'NoModificationAllowedError');
  vi.spyOn(FileSystemDirectoryHandle.prototype, 'removeEntry').mockRejectedValueOnce(held);
  const place = await choosePlace(device().app, 'a.zip', 1);
  await expect(place?.write(brokenZip(), never())).rejects.toThrow('broken');
  expect(await names()).toEqual([]);

  const prototype = FileSystemFileHandle.prototype as unknown as { remove(): Promise<void> };
  vi.spyOn(prototype, 'remove').mockRejectedValueOnce(held);
  stubPicker(() => pickedFile('New.zip'));
  const picked = await choosePlace(device().app, 'a.zip', 1);
  await expect(picked?.write(brokenZip(), never())).rejects.toThrow('broken');
  expect(await names()).toEqual([]);
});

it('uses memory where there is no storage, or too little of it', async () => {
  const { app } = device();
  vi.spyOn(navigator.storage, 'estimate').mockResolvedValue({ quota: 100, usage: 50 });
  expect(await kindOfPlace(49)).toBe('device');
  expect(await kindOfPlace(50)).toBe('memory');
  vi.spyOn(navigator.storage, 'getDirectory').mockRejectedValue(new DOMException('no'));
  const place = await choosePlace(app, 'a.zip', 1);
  expect(place).toMatchObject({ kind: 'memory' });
  await place?.write(zipOf('one'), never());
  expect(saved.map(({ blob, name }) => [name, blob.type])).toEqual([['a.zip', 'application/zip']]);
  await expect(place?.write(brokenZip(), never())).rejects.toThrow('broken');
  expect(saved).toHaveLength(1);
});

it('clears what an earlier visit has left behind, and nothing else', async () => {
  await pickedFile('export-1b9d6bcd-bbfd.zip');
  await pickedFile('export-1b9d6bcd-bbfd.zip.crswap');
  await pickedFile('letters.zip');
  await clearCopies(device().app);
  expect(await names()).toEqual(['letters.zip']);
});
