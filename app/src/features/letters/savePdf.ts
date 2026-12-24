import { replaceFile } from '../../google/upload.ts';
import { markdownBlocks } from '../../markdown/blocks.ts';
import { renderPdf } from '../../pdf/render.ts';
import type { Page, VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { uploadTo } from '../../vault/ops/files.ts';
import { readTags } from '../../vault/tags.ts';
import { safeFileName } from '../../core/fileName.ts';
import { t } from './strings.ts';

const PDF = 'application/pdf';

/** Puts the letter beside its text. The PDF that was made before becomes an older version of it. */
export async function savePdf(
  v: OpenVault,
  page: Page,
  text: string,
): Promise<{ id: string; name: string }> {
  const title = page.title || t('unnamed');
  const blob = await renderPdf({ title, footer: title, blocks: markdownBlocks(text) });
  const file = new File([blob], `${safeFileName(title, t('unnamed'))}.pdf`, { type: PDF });
  const isOurs = ({ can, item, pageId }: VaultFile) =>
    pageId === page.id &&
    can.canEdit &&
    item.mimeType === PDF &&
    item.name === file.name &&
    readTags(item.appProperties)?.src === 'letter';
  const old = [...v.model.files.peek().values()].find(isOurs);
  if (old) {
    await v.feed.ingest([await replaceFile(v.app.upload, old.id, file, {})]);
    return { id: old.id, name: file.name };
  }
  const docType = page.type?.expects[0];
  const o = { source: 'letter', ...(docType !== undefined && { docType }) };
  const id = await uploadTo(v, { to: 'page', pageId: page.id }, file, o);
  return { id, name: file.name };
}
