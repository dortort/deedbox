import type { Ended } from '../../inbox/bulk.ts';
import { attempt, explain } from '../../shell/attempt.ts';
import { confirm } from '../../shell/dialogs.tsx';
import { toast } from '../../shell/toasts.tsx';
import { forEach, restoreFile } from '../../inbox/bulk.ts';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { trashFile } from '../../vault/ops/files.ts';
import { t } from './strings.ts';

type OnProgress = (n: number) => void;

/** Says what was done, with a way back, and then what was not. */
export function tell(
  message: string,
  { done, failed }: Ended<unknown>,
  undo?: () => Promise<Ended<unknown>>,
): void {
  if (done.length > 0) {
    const run = () =>
      void attempt(async () => {
        const back = await undo?.();
        if (back?.failed.length) throw back.failed[0];
      }, t('undoFailed'));
    toast(message, undo ? { action: { label: t('undo'), run } } : {});
  }
  if (failed.length > 0) toast(explain(failed[0], t('notDone', { n: failed.length })));
}

/** False when the person thought better of it, or nothing could be deleted. */
export async function deleteFiles(
  v: OpenVault,
  files: readonly VaultFile[],
  onProgress?: OnProgress,
): Promise<boolean> {
  const n = files.length;
  if (n > 1) {
    const isSure = await confirm({
      title: t('deleteMany', { n }),
      body: <p>{t('deleteManyHelp')}</p>,
      confirm: t('delete'),
      danger: true,
    });
    if (!isSure) return false;
  }
  const ended = await forEach(files, ({ id }) => trashFile(v, id), {
    ...(onProgress && { onProgress }),
  });
  tell(t('deleted', { n: ended.done.length }), ended, () =>
    forEach(ended.done, (file) => restoreFile(v, file)),
  );
  return ended.done.length > 0;
}
