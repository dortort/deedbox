import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { QueuedItem } from '../../../../extension/protocol.ts';
import { createLimit } from '../../core/limit.ts';
import { refusalOf } from '../../uploads/accept.ts';
import { enqueue, queue } from '../../uploads/queue.ts';
import type { OpenVault } from '../../vault/open.ts';
import { findDuplicate } from '../../vault/ops/files.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import type { Extension } from './client.ts';

export interface Row extends QueuedItem {
  status:
    | 'waiting'
    | 'fetching'
    | 'uploading'
    | 'done'
    /** The household has this file already. */
    | 'known'
    /** Another tab of Deedbox is adding it. */
    | 'elsewhere'
    | 'refused'
    | 'failed'
    /** The person stopped the upload, so the extension keeps it. */
    | 'stopped';
  /** How much has come from the extension, from 0 to 1. */
  part: number;
  /** Its key among the uploads. */
  upload: number | null;
  fileId: string | null;
}

export type Phase = 'looking' | 'missing' | 'ready';

const shown = signal<Row[]>([]);
export const rows: ReadonlySignal<Row[]> = shown;
const current = signal<Phase>('looking');
export const phase: ReadonlySignal<Phase> = current;

/** Items this tab is busy with, also for a household that is closed by now. */
const taking = new Set<string>();
const oneAtATime = createLimit(1);
let visit = new AbortController();

/** For another household or person, who must not see what the last one has added. */
export function reset(): void {
  visit.abort();
  visit = new AbortController();
  shown.value = [];
  current.value = 'looking';
}

const isDone = ({ status }: Row) => status === 'done' || status === 'known';

function drop(id: string): void {
  shown.value = shown.peek().filter((row) => row.id !== id);
}

/** Asks the extension what it holds. */
export async function look(extension: Extension): Promise<void> {
  const { signal: left } = visit;
  const items = await extension.list();
  if (left.aborted) return;
  current.value = items ? 'ready' : 'missing';
  const known = new Map(shown.peek().map((row) => [row.id, row]));
  const listed = new Set(items?.map(({ id }) => id));
  shown.value = [
    ...shown.peek().filter((row) => listed.has(row.id) || taking.has(row.id) || isDone(row)),
    ...(items ?? [])
      .filter(({ id }) => !known.has(id))
      .map((item): Row => ({ ...item, status: 'waiting', part: 0, upload: null, fileId: null })),
  ];
}

/**
 * Brings what is waiting into Drive. The extension keeps its copy until Drive has returned the ID,
 * so whatever is cut off starts again the next time. With `retry`, also what did not work before.
 */
export async function take(
  v: OpenVault,
  dest: FileDest,
  extension: Extension,
  o: { retry?: boolean } = {},
): Promise<void> {
  const { signal: left } = visit;
  const isOpen = (row: Row) => row.status === 'waiting' || (o.retry === true && !isDone(row));
  const todo = shown.peek().filter((row) => isOpen(row) && !taking.has(row.id));
  if (todo.length === 0 || !v.editable.peek()) return;
  for (const { id } of todo) taking.add(id);
  try {
    // A file that arrived just before a tab was closed shows only in what Drive says now.
    await v.app.auth.token(left);
    await v.feed.poll();
  } catch (error) {
    for (const { id } of todo) taking.delete(id);
    if (left.aborted) return;
    throw error;
  }
  await Promise.all(todo.map((row) => takeOne(v, dest, extension, row, left)));
}

async function takeOne(
  v: OpenVault,
  dest: FileDest,
  extension: Extension,
  row: Row,
  left: AbortSignal,
): Promise<void> {
  const { id } = row;
  const show = (patch: Partial<Row>) => {
    if (left.aborted) return;
    shown.value = shown.peek().map((other) => (other.id === id ? { ...other, ...patch } : other));
  };
  const finish = async (status: 'done' | 'known', fileId: string) => {
    show({ status, fileId });
    await extension.acknowledge(id, fileId);
    // The household on show now has not got it.
    if (left.aborted) drop(id);
  };
  const work = async () => {
    const file = await oneAtATime(async () => {
      left.throwIfAborted();
      show({ status: 'fetching', part: 0 });
      return extension.read(row, { signal: left, onProgress: (part) => show({ part }) });
    });
    if (!file) return drop(id);
    const known = await findDuplicate(v, file);
    left.throwIfAborted();
    if (known) return finish('known', known.id);
    const sending = enqueue(v, dest, [file], { source: 'extension' });
    show({ status: 'uploading', upload: queue.peek().at(-1)?.key ?? null });
    const [fileId] = await sending;
    if (fileId === undefined) show({ status: 'stopped' });
    else await finish('done', fileId);
  };
  try {
    if (refusalOf(row)) return show({ status: 'refused' });
    const isMine = await v.app.locks.run(
      `extension:${id}`,
      async () => {
        await work();
        return true;
      },
      { ifAvailable: true },
    );
    if (!isMine) show({ status: 'elsewhere' });
  } catch (error) {
    if (left.aborted) return;
    console.warn(error);
    show({ status: 'failed' });
  } finally {
    taking.delete(id);
  }
}
