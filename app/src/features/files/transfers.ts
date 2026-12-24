import { downloadZip } from 'client-zip';
import { createLimit } from '../../core/limit.ts';
import { formatBytes } from '../../i18n/format.ts';
import {
  downloadFile,
  downloadName,
  MAX_DOWNLOAD_BYTES,
  openInDrive,
  saveBlob,
  sizeOf,
} from '../../preview/download.ts';
import { MAX_PREVIEW_BYTES, previewKind } from '../../preview/kind.ts';
import { printBlob } from '../../preview/print.ts';
import { toast } from '../../shell/toasts.tsx';
import { distinctNames } from '../../uploads/folders.ts';
import { openContent } from '../../vault/content.ts';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

/** One file as it is, several as one ZIP archive. */
export async function downloadFiles(v: OpenVault, files: readonly VaultFile[]): Promise<void> {
  try {
    const [only] = files;
    if (only && files.length === 1) {
      await downloadFile(v, only);
      return;
    }
    if (files.reduce((sum, file) => sum + sizeOf(file), 0) > MAX_DOWNLOAD_BYTES) {
      toast(t('downloadTooMuch', { size: formatBytes(MAX_DOWNLOAD_BYTES) }));
      return;
    }
    toast(t('downloading', { n: files.length }));
    const places = createLimit(3);
    const contents = await Promise.all(
      files.map((file) =>
        places(async () => new File([await openContent(v, file.id)], downloadName(file))),
      ),
    );
    const names = distinctNames(contents.map((file) => ({ file, folder: '' })));
    const entries = contents.map((input) => ({ name: names.get(input) ?? input.name, input }));
    saveBlob(await downloadZip(entries).blob(), t('downloadName'));
  } catch (error) {
    console.warn(error);
    toast(t('notDownloaded'));
  }
}

export async function printFile(v: OpenVault, file: VaultFile): Promise<void> {
  const kind = previewKind(file.item.mimeType);
  if (kind === null) return;
  const action = { label: t('openInDrive'), run: () => openInDrive(file) };
  try {
    const isShort = sizeOf(file) <= MAX_PREVIEW_BYTES;
    if (isShort && (await printBlob(kind, await openContent(v, file.id)))) return;
    toast(t('printLong'), { action });
  } catch (error) {
    console.warn(error);
    toast(t('notPrinted'));
  }
}
