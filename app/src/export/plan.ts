import { categoryOf } from '@deedbox/registry';
import { registryLabel } from '../i18n/messages.ts';
import { downloadName, sizeOf } from '../preview/download.ts';
import { isNeverSent } from '../suggest/secrets.ts';
import type { Texts } from '../summary/document/texts.ts';
import { isSummary } from '../summary/state.ts';
import { oldestFirst } from '../vault/model.ts';
import type { UnreadableRecord, VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { inOrder } from '../vault/order.ts';
import { readTags } from '../vault/tags.ts';
import { createPaths } from './paths.ts';
import { t } from './strings.ts';

/** The documents of the household. An export has a new Family summary in place of the saved one. */
function documentsOf(v: OpenVault): VaultFile[] {
  return [...v.model.files.value.values()].filter(
    (file) => !(isSummary(file) && file.item.parents?.includes(v.id)),
  );
}

/** What waits for a person to start: how much there is to download. It reads signals. */
export function sizeOfExport(v: OpenVault, sensitive: boolean): { files: number; bytes: number } {
  const files = documentsOf(v).filter((file) => sensitive || !isNeverSent(v, file));
  return { files: files.length, bytes: files.reduce((sum, file) => sum + sizeOf(file), 0) };
}

export interface PlannedFile {
  file: VaultFile;
  path: string;
}

export interface Plan {
  files: PlannedFile[];
  /** Documents about passwords and codes, when sensitive details are not wanted. */
  leftOut: PlannedFile[];
  /** With the folder of each. */
  unreadable: { record: UnreadableRecord; path: string }[];
  /** The path of every document that there is, by its ID. */
  pathOf: ReadonlyMap<string, string>;
  summary: string;
  records: string;
  contacts: string;
  list: string;
}

/** Where everything goes, decided before the first byte, because the records name the paths. */
export function planExport(v: OpenVault, texts: Texts, sensitive: boolean): Plan {
  const { folders, pages, unreadable, vault } = v.model;
  const paths = createPaths();
  // First, so that nothing of the household can take these names.
  const own = (name: string, ending: string) => paths.file('', `${name}.${ending}`, name);
  const fixed = {
    summary: own(t('summaryFile'), 'pdf'),
    records: own(t('recordsFile'), 'json'),
    contacts: own(t('contactsFile'), 'vcf'),
    list: own(t('listFile'), 'txt'),
  };

  const known = new Map<string, string>();
  /** The path of a folder that several documents share. */
  const folder = (id: string, parent: string, name: string): string => {
    const path = known.get(id) ?? paths.folder(parent, name, t('unnamed'));
    known.set(id, path);
    return path;
  };
  const category = (id: string | undefined) => {
    const found = categoryOf(id ?? '');
    return found
      ? folder(`category ${found.id}`, '', registryLabel(found.folder))
      : folder('other', '', t('otherFolder'));
  };

  const folderOfUnreadable = ({ category: home, id, name }: UnreadableRecord) =>
    folder(`page ${id}`, category(home), texts.ofPage(undefined).name(name));

  function folderOf({ folderId, item, pageId, status }: VaultFile): string {
    if (status === 'inbox') return folder('inbox', '', t('inboxFolder'));
    const page = pages.peek().get(pageId ?? '');
    const lost = unreadable.peek().find(({ id }) => id === pageId);
    if (lost) return folderOfUnreadable(lost);
    // Somebody who sees a single document does not see its record.
    if (!page) return category(readTags(item.appProperties)?.cat);
    const words = texts.ofPage(page);
    const record = folder(`page ${page.id}`, category(page.category), words.name(page.title));
    const inside = folders.peek().get(folderId ?? '');
    return inside ? folder(`folder ${inside.id}`, record, words.name(inside.name)) : record;
  }

  const places = new Map(
    inOrder(pages.peek().values(), vault.peek()?.order).map(({ id }, i) => [id, i]),
  );
  const place = ({ pageId }: VaultFile) => places.get(pageId ?? '') ?? places.size;
  const planned = documentsOf(v)
    .toSorted((a, b) => place(a) - place(b) || oldestFirst(a.item, b.item))
    .map((file): PlannedFile => {
      const item = { ...file.item, name: texts.ofFile(file).name(file.item.name) };
      const name = downloadName({ ...file, item });
      return { file, path: paths.file(folderOf(file), name, t('unnamed')) };
    });
  const isWanted = ({ file }: PlannedFile) => sensitive || !isNeverSent(v, file);
  return {
    ...fixed,
    files: planned.filter(isWanted),
    leftOut: planned.filter((one) => !isWanted(one)),
    unreadable: unreadable.peek().map((record) => ({ record, path: folderOfUnreadable(record) })),
    pathOf: new Map(planned.map(({ file, path }) => [file.id, path])),
  };
}
