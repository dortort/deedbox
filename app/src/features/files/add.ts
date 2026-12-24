import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import { openDialog } from '../../shell/dialogs.tsx';
import { navigate, route } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { refusalOf, withType } from '../../uploads/accept.ts';
import type { Refusal } from '../../uploads/accept.ts';
import { distinctNames } from '../../uploads/folders.ts';
import type { Picked } from '../../uploads/folders.ts';
import { enqueue } from '../../uploads/queue.ts';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { findDuplicate } from '../../vault/ops/files.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import { placeOf } from './places.ts';
import { t } from './strings.ts';

export interface Refused {
  name: string;
  why: Refusal;
}

export interface Duplicate {
  file: File;
  name: string;
  existing: VaultFile;
}

/** What the person wants of the duplicates: the ones to add all the same, or a look at one. */
export type Decision = { keep: File[] } | { goTo: string };

const waiting = signal(0);
/** Files that are being compared with those of the household. */
export const checking: ReadonlySignal<number> = waiting;

const checkDialog = () => import('./CheckDialog.tsx');

async function send(
  v: OpenVault,
  dest: FileDest,
  files: File[],
  o: { names: Map<File, string>; docType?: string },
): Promise<void> {
  if (files.length === 0) return;
  const ids = await enqueue(v, dest, files, { source: 'upload', ...o });
  const [first] = ids;
  if (first === undefined || v.app.vault.peek() !== v) return;
  const page = dest.to === 'page' ? `/p/${dest.pageId}` : '/files';
  const href = ids.length === 1 ? `/f/${first}` : page;
  const action = { label: t('showFile'), run: () => navigate(href) };
  const isThere = route.peek().path === href;
  toast(t('added', { n: ids.length, place: placeOf(v, dest) }), isThere ? {} : { action });
}

/** Everything that is fine starts at once. Only then does the rest ask for a decision. */
export async function addFiles(
  v: OpenVault,
  dest: FileDest,
  given: Picked[] | Promise<Picked[]>,
  docType: string | null,
): Promise<void> {
  const picked = await given;
  const refused: Refused[] = [];
  const accepted: Picked[] = [];
  for (const { file, folder } of picked) {
    const why = refusalOf(file);
    if (why) refused.push({ name: file.name, why });
    else accepted.push({ file: withType(file), folder });
  }
  const names = distinctNames(accepted);
  const o = { names, ...(docType && { docType }) };

  const fresh: File[] = [];
  const duplicates: Duplicate[] = [];
  waiting.value += accepted.length;
  for (const { file } of accepted) {
    // One that cannot be read fails again as an upload, and there it can say so.
    const existing = await findDuplicate(v, file).catch(() => null);
    if (existing) duplicates.push({ file, name: names.get(file) ?? file.name, existing });
    else fresh.push(file);
    waiting.value -= 1;
  }
  const sending = [send(v, dest, fresh, o)];

  if (refused.length > 0 || duplicates.length > 0) {
    const decision = await openDialog(checkDialog, { vault: v, refused, duplicates });
    if (decision && 'goTo' in decision) navigate(`/f/${decision.goTo}`);
    else if (decision) sending.push(send(v, dest, decision.keep, o));
  }
  await Promise.all(sending);
}
