import type { Page, VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { readTags } from '../../vault/tags.ts';

export const MARKDOWN = 'text/markdown';

export function holdsLetters(page: Page): boolean {
  return page.category === 'resources';
}

export function isLetter({ item }: VaultFile): boolean {
  return readTags(item.appProperties)?.src === 'letter' && item.mimeType.startsWith(MARKDOWN);
}

const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The letter of a record first, then the other versions of it. */
export function lettersOf(v: Pick<OpenVault, 'model'>, pageId: string): VaultFile[] {
  return [...v.model.files.value.values()]
    .filter((file) => file.pageId === pageId && isLetter(file))
    .toSorted(
      (a, b) => order(a.item.createdTime, b.item.createdTime) || order(a.item.id, b.item.id),
    );
}

export function mayWrite(v: OpenVault, page: Page): boolean {
  return v.editable.value && page.can.canEdit;
}

export function letterPath(pageId: string, fileId?: string): string {
  const query = fileId === undefined ? '' : `?file=${encodeURIComponent(fileId)}`;
  return `/letters/${encodeURIComponent(pageId)}${query}`;
}
