import { computed, signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import { createLimit } from '../core/limit.ts';
import { GoogleError } from '../google/http.ts';
import type { GoogleErrorKind } from '../google/http.ts';
import type { OpenVault } from '../vault/open.ts';
import { uploadTo } from '../vault/ops/files.ts';
import type { FileDest } from '../vault/ops/files.ts';

export interface UploadItem {
  key: number;
  vaultId: string;
  dest: FileDest;
  name: string;
  size: number;
  /** Bytes that Google has. */
  sent: number;
  /** 'paused' is while the Google session has ended. It goes on by itself after a new sign-in. */
  status: 'waiting' | 'uploading' | 'paused' | 'done' | 'failed';
  /** Why it failed. */
  problem: GoogleErrorKind | 'unknown' | null;
  /** Once it is done. */
  fileId: string | null;
}

export interface EnqueueOptions {
  source: string;
  docType?: string;
  /** Names to show for files that would be hard to tell apart by their own. */
  names?: ReadonlyMap<File, string>;
}

interface Job {
  v: OpenVault;
  file: File;
  options: EnqueueOptions;
  /** Chosen once, so that trying again cannot leave a second file. */
  id: string | null;
  abort: AbortController;
  /** Null when the person gave it up. */
  settle: (fileId: string | null) => void;
}

const jobs = new Map<number, Job>();
const items = signal<UploadItem[]>([]);
const places = createLimit(2);
let lastKey = 0;

export function isActive({ status }: UploadItem): boolean {
  return status === 'waiting' || status === 'uploading' || status === 'paused';
}

export const queue: ReadonlySignal<UploadItem[]> = computed(() =>
  items.value.map((item) => {
    const isExpired = jobs.get(item.key)?.v.app.auth.state.value.status === 'expired';
    return isExpired && isActive(item) ? { ...item, status: 'paused' } : item;
  }),
);

function update(key: number, patch: Partial<UploadItem>): void {
  items.value = items.value.map((item) => (item.key === key ? { ...item, ...patch } : item));
}

function drop(isDropped: (item: UploadItem) => boolean): void {
  const dropped = items.peek().filter(isDropped);
  if (dropped.length === 0) return;
  items.value = items.peek().filter((item) => !isDropped(item));
  for (const { key } of dropped) {
    const job = jobs.get(key);
    jobs.delete(key);
    job?.abort.abort();
    job?.settle(null);
  }
}

async function run({ key, dest }: UploadItem, job: Job): Promise<void> {
  const { v, file, options } = job;
  const { signal: stopped } = (job.abort = new AbortController());
  const { source, docType, names } = options;
  const name = names?.get(file);
  try {
    const fileId = await places(async () => {
      update(key, { status: 'uploading' });
      job.id ??= (await v.app.drive.ids(1))[0] ?? null;
      return uploadTo(v, dest, file, {
        source,
        signal: stopped,
        onProgress: (sent) => update(key, { sent }),
        ...(docType !== undefined && { docType }),
        ...(name !== undefined && { name }),
        ...(job.id !== null && { id: job.id }),
      });
    }, stopped);
    update(key, { status: 'done', sent: file.size, fileId });
    job.settle(fileId);
  } catch (error) {
    if (stopped.aborted) return;
    if (!(error instanceof GoogleError)) console.warn(error);
    update(key, {
      status: 'failed',
      problem: error instanceof GoogleError ? error.kind : 'unknown',
    });
  }
}

/**
 * Resolves with the IDs of the files once every one is in Drive or was given up. One that failed
 * holds it up until somebody tries again or gives it up, so a caller can keep its copy until then.
 */
export async function enqueue(
  v: OpenVault,
  dest: FileDest,
  files: File[],
  o: EnqueueOptions,
): Promise<string[]> {
  // A finished batch stays on show until the next one starts.
  if (!items.peek().some(isActive)) clearDone();
  const added = files.map((file) => {
    lastKey += 1;
    const item: UploadItem = {
      key: lastKey,
      vaultId: v.id,
      dest,
      name: o.names?.get(file) ?? file.name,
      size: file.size,
      sent: 0,
      status: 'waiting',
      problem: null,
      fileId: null,
    };
    const abort = new AbortController();
    const settled = new Promise<string | null>((settle) => {
      jobs.set(item.key, { v, file, options: o, id: null, abort, settle });
    });
    return { item, settled };
  });
  items.value = [...items.peek(), ...added.map(({ item }) => item)];
  for (const { item } of added) start(item);
  const ids = await Promise.all(added.map(({ settled }) => settled));
  return ids.filter((id) => id !== null);
}

function start(item: UploadItem): void {
  const job = jobs.get(item.key);
  if (job) void run(item, job);
}

export function retry(key: number): void {
  const item = items.peek().find((found) => found.key === key);
  if (item?.status !== 'failed') return;
  update(key, { status: 'waiting', problem: null, sent: 0 });
  start(item);
}

/** Stops one that is under way, or gives up one that failed. */
export function cancel(key: number): void {
  drop((item) => item.key === key && item.status !== 'done');
}

export function clearDone(): void {
  drop((item) => item.status === 'done');
}

/** For a sign-out, after which nothing of the person may go on. */
export function clearQueue(): void {
  drop(() => true);
}
