import { GoogleError } from '../../google/http.ts';
import { createLimit } from '../../core/limit.ts';
import { confirm } from '../../shell/dialogs.tsx';
import { navigate, route } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import type { VaultFile, VaultFolder } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { trashFile, trashFolder } from '../../vault/ops/files.ts';
import { linkedPages } from './places.ts';
import { t } from './strings.ts';

const isOffline = (error: unknown) => error instanceof GoogleError && error.kind === 'offline';

/** True when it worked. Otherwise the person has been told. */
export async function attempt(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (error) {
    console.warn(error);
    toast(isOffline(error) ? t('notDoneOffline') : t('wentWrong'));
    return false;
  }
}

/** One that fails does not stop the others. Gives the number of those that worked. */
export async function attemptEach(
  files: readonly VaultFile[],
  run: (file: VaultFile) => Promise<unknown>,
): Promise<number> {
  const places = createLimit(4);
  const results = await Promise.allSettled(files.map((file) => places(() => run(file))));
  const failed = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
  if (failed.length > 0) {
    console.warn(...failed);
    toast(failed.every(isOffline) ? t('notDoneOffline') : t('notDone', { n: failed.length }));
  }
  return files.length - failed.length;
}

/** Trashes them after asking. False when the person thought better of it. */
export async function trashFiles(v: OpenVault, files: readonly VaultFile[]): Promise<boolean> {
  const [only] = files;
  if (!only) return false;
  const others = files.filter(({ can }) => !can.canTrash).length;
  const isOne = files.length === 1;
  const isSure = await confirm({
    title: isOne
      ? t('deleteFile', { name: only.item.name })
      : t('deleteFiles', { n: files.length }),
    body: (
      <>
        {others < files.length && <p>{isOne ? t('deleteTrash') : t('deleteTrashMany')}</p>}
        {others > 0 && <p>{t('deleteOthers', { n: others })}</p>}
        {files.some(({ id }) => linkedPages(v, id).length > 0) && <p>{t('deleteLinked')}</p>}
      </>
    ),
    confirm: t('delete'),
    danger: true,
  });
  if (!isSure) return false;
  const n = await attemptEach(files, ({ id }) => trashFile(v, id));
  if (n > 0) toast(t('trashed', { n }));
  if (n > 0 && route.peek().path === `/f/${only.id}`) {
    navigate(only.pageId === null ? '/files' : `/p/${only.pageId}`, { replace: true });
  }
  return true;
}

export async function trashFolderOf(
  v: OpenVault,
  folder: VaultFolder,
  inside: number,
): Promise<void> {
  const isSure = await confirm({
    title: t('deleteFolder', { name: folder.name }),
    body: (
      <>
        {inside > 0 && <p>{t('deleteFolderInside', { n: inside })}</p>}
        <p>{t('deleteFolderTrash')}</p>
      </>
    ),
    confirm: t('delete'),
    danger: true,
  });
  if (isSure && (await attempt(() => trashFolder(v, folder.id)))) toast(t('folderDeleted'));
}
