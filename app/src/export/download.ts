import { online } from '../core/online.ts';
import { untilAborted } from '../core/reusable.ts';
import type { DriveItem } from '../google/drive.ts';
import { backoff, GoogleError } from '../google/http.ts';
import { revision } from '../sync/converge.ts';
import type { OpenVault } from '../vault/open.ts';

/** In a row, without a single byte: about a minute and a half on a network that leads nowhere. */
const TRIES = 10;

export interface DownloadOptions {
  signal: AbortSignal;
  /** Less than 0 when what has arrived is of no use any more. */
  onBytes: (count: number) => void;
}

const isLostConnection = (error: unknown) =>
  // The body of an answer breaks off with a TypeError, whatever the reason.
  error instanceof TypeError || (error instanceof GoogleError && error.kind === 'offline');

function whenOnline(signal: AbortSignal): Promise<void> {
  let stop: (() => void) | undefined;
  const back = new Promise<void>((resolve) => {
    stop = online.subscribe((isOnline) => {
      if (isOnline) resolve();
    });
  });
  return untilAborted(back, signal).finally(() => stop?.());
}

/** The whole content of one file. A download that breaks off goes on from the last byte that came. */
export async function download(
  { app }: OpenVault,
  item: DriveItem,
  { onBytes, signal }: DownloadOptions,
): Promise<Blob> {
  const { clock, drive } = app;
  let version = revision(item);
  let parts: Uint8Array<ArrayBuffer>[] = [];
  let got = 0;
  let tries = 0;

  const startOver = () => {
    onBytes(-got);
    parts = [];
    got = 0;
  };

  /** False when all of it was there already. */
  async function pickUp(): Promise<boolean> {
    if (got === 0) return true;
    const now = await untilAborted(drive.get(item.id), signal);
    // Two halves of different versions would make a broken file.
    if (revision(now) !== version) {
      version = revision(now);
      startOver();
    }
    return got === 0 || got < Number(now.size);
  }

  for (;;) {
    let hasArrived = false;
    try {
      if (await pickUp()) {
        const response = await drive.read(item.id, { from: got, signal });
        if (got > 0 && response.status !== 206) startOver();
        const reader = response.body?.getReader();
        for (;;) {
          const { done, value } = (await reader?.read()) ?? { done: true };
          if (done || !value) break;
          parts.push(value);
          got += value.length;
          hasArrived = true;
          onBytes(value.length);
        }
      }
      return new Blob(parts, { type: item.mimeType });
    } catch (error) {
      signal.throwIfAborted();
      if (!isLostConnection(error)) throw error;
      tries = hasArrived ? 1 : tries + 1;
      if (online.peek()) {
        if (tries === TRIES) throw new GoogleError('offline', 0, 'network');
        await backoff(clock, tries, signal);
      } else {
        tries = 0;
        await whenOnline(signal);
      }
    }
  }
}
