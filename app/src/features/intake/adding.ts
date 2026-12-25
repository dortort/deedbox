import { ACCEPTED_TYPES } from '@deedbox/registry/validators.ts';
import { toast } from '../../shell/toasts.tsx';
import { refusalOf, withType } from '../../uploads/accept.ts';
import type { Refusal } from '../../uploads/accept.ts';
import { distinctNames } from '../../uploads/folders.ts';
import { enqueue } from '../../uploads/queue.ts';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { findDuplicate } from '../../vault/ops/files.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import { letGo, whileAdding } from './shares.ts';
import type { Share } from './shares.ts';
import { t } from './strings.ts';

export interface SharedFile {
  file: File;
  name: string;
  refusal: Refusal | null;
  /** The same file, when the household has it already. */
  existing: VaultFile | null;
}

/** Some apps share a photo without a name. */
function named(file: File): File {
  if (file.name.trim()) return withType(file);
  const ext = ACCEPTED_TYPES.find(({ mime }) => mime === file.type)?.ext[0];
  const name = ext === undefined ? t('unnamed') : `${t('unnamed')}.${ext}`;
  return new File([file], name, { type: file.type });
}

/** Any app and any website can hand files over, so nothing about them is taken for granted. */
export async function look(v: OpenVault, { files }: Share): Promise<SharedFile[]> {
  const all = files.map(named);
  const names = distinctNames(all.map((file) => ({ file, folder: '' })));
  return Promise.all(
    all.map(async (file) => {
      const refusal = refusalOf(file);
      const existing = refusal ? null : await findDuplicate(v, file);
      return { file, name: names.get(file) ?? file.name, refusal, existing };
    }),
  );
}

function placeOf(v: OpenVault, dest: FileDest): string {
  if (dest.to === 'inbox') return t('inboxPlace');
  return v.model.pages.peek().get(dest.pageId)?.title ?? '';
}

/** Lets go of the share once every file is in Drive or was given up. */
export async function addShared(
  v: OpenVault,
  { id }: Share,
  wanted: readonly SharedFile[],
  dest: FileDest,
): Promise<void> {
  const files = wanted.map(({ file }) => file);
  const names = new Map(wanted.map(({ file, name }) => [file, name]));
  await whileAdding(id, async () => {
    const added = await enqueue(v, dest, files, { source: 'share', names });
    await letGo(v.app, id);
    if (added.length > 0) toast(t('added', { n: added.length, place: placeOf(v, dest) }));
  });
}
