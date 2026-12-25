import { ACCEPTED_TYPES } from '@deedbox/registry/validators.ts';
import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import { whileWorking } from '../../core/unsaved.ts';
import type { DriveItem } from '../../google/drive.ts';
import { GoogleError } from '../../google/http.ts';
import type { GoogleErrorKind } from '../../google/http.ts';
import { refusalOf } from '../../uploads/accept.ts';
import type { Refusal } from '../../uploads/accept.ts';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { copyTo } from '../../vault/ops/files.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import { readTags } from '../../vault/tags.ts';

export interface Import {
  /** The ID of the file that was picked. */
  sourceId: string;
  vaultId: string;
  dest: FileDest;
  /** Unknown until Google has told. */
  name: string | null;
  status: 'copying' | 'copied' | 'known' | 'refused' | 'failed';
  /** The copy, or the file that the household has already. */
  fileId: string | null;
  refusal: Refusal | null;
  problem: GoogleErrorKind | 'unknown' | null;
}

const PICKED_TYPES = ACCEPTED_TYPES.map(({ mime }) => mime).filter(
  (mime) => mime === 'application/pdf' || mime.startsWith('image/'),
);

const rows = signal<readonly Import[]>([]);
export const imports: ReadonlySignal<readonly Import[]> = rows;
/** Chosen once for each file, so that trying again cannot leave a second copy. */
const copyIds = new Map<string, string>();

const keyOf = (one: Pick<Import, 'sourceId' | 'vaultId'>) => `${one.vaultId}/${one.sourceId}`;

function update(row: Import, patch: Partial<Import>): void {
  rows.value = rows.peek().map((one) => (keyOf(one) === keyOf(row) ? { ...one, ...patch } : one));
}

/** What the household has of this file. A source that was changed after it was copied is new. */
export function knownCopy(v: OpenVault, source: DriveItem): VaultFile | null {
  const files = v.model.files.peek();
  const isCopy = ({ item }: VaultFile) =>
    readTags(item.appProperties)?.from === source.id && source.modifiedTime <= item.createdTime;
  const isSame = ({ item }: VaultFile) =>
    source.sha256Checksum !== undefined && item.sha256Checksum === source.sha256Checksum;
  const all = [...files.values()];
  return files.get(source.id) ?? all.find(isCopy) ?? all.find(isSame) ?? null;
}

async function take(v: OpenVault, row: Import, o: { again?: true } = {}): Promise<void> {
  const { sourceId, dest } = row;
  try {
    const source = await v.app.drive.get(sourceId);
    const { mimeType: type, name, size = 0 } = source;
    update(row, { name });
    // The name of a file in Drive need not say what it is, but Google knows its type.
    const refusal = PICKED_TYPES.includes(type)
      ? refusalOf({ name: '', type, size: Number(size) })
      : 'type';
    if (refusal) return update(row, { status: 'refused', refusal });
    const known = o.again ? null : knownCopy(v, source);
    if (known) return update(row, { status: 'known', fileId: known.id });
    const id = copyIds.get(keyOf(row)) ?? (await v.app.drive.ids(1))[0] ?? '';
    copyIds.set(keyOf(row), id);
    const fileId = await copyTo(v, dest, source, { source: 'drive', id });
    copyIds.delete(keyOf(row));
    update(row, { status: 'copied', fileId });
  } catch (error) {
    if (!(error instanceof GoogleError)) console.warn(error);
    const problem = error instanceof GoogleError ? error.kind : 'unknown';
    update(row, { status: 'failed', problem });
  }
}

/** Must be called while a click is handled. False when nothing was picked. */
export async function pickFromDrive(v: OpenVault, dest: FileDest): Promise<boolean> {
  const { app, feed, id: vaultId } = v;
  const picked = await app.picker.pick({ kind: 'browse', mimeTypes: PICKED_TYPES });
  if (picked.length === 0) return false;
  const added = picked.map((sourceId): Import => ({
    sourceId,
    vaultId,
    dest,
    name: null,
    status: 'copying',
    fileId: null,
    refusal: null,
    problem: null,
  }));
  const isAdded = (one: Import) => added.some((other) => keyOf(other) === keyOf(one));
  rows.value = [...rows.peek().filter((one) => !isAdded(one)), ...added];
  await whileWorking(async () => {
    // Another device may have copied some of them just now.
    await feed.poll();
    for (const row of added) await take(v, row);
  });
  return true;
}

/** Copies one again that has failed, or that the household has already. */
export async function copyAgain(v: OpenVault, row: Import): Promise<void> {
  const isKnown = row.status === 'known';
  update(row, { status: 'copying', fileId: null, problem: null });
  await whileWorking(() => take(v, row, isKnown ? { again: true } : {}));
}

/** What is finished was on show before, on another visit. */
export function clearFinished(): void {
  rows.value = rows.peek().filter(({ status }) => status === 'copying');
}

/** For a sign-out. */
export function forgetImports(): void {
  rows.value = [];
  copyIds.clear();
}
