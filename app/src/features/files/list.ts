import { categoryOf, docType, registry } from '@deedbox/registry';
import { registryLabel } from '../../i18n/messages.ts';
import { fileDocument } from '../../search/documents.ts';
import { words } from '../../search/words.ts';
import type { SelectOption } from '../../ui/Select.tsx';
import type { AccessDoc } from '../../vault/formats.ts';
import type { Page, VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { defaultEntry } from '../../vault/ops/record.ts';
import type { Filters, Sort } from './filters.ts';
import { placeOfFile } from './places.ts';
import { t } from './strings.ts';

export interface ListedFile {
  id: string;
  file: VaultFile;
  /** The record it is in. */
  page: Page | undefined;
  name: string;
  summary: string;
  place: string;
  category: string;
  /** Empty when nobody has said what it is. */
  type: string;
  uploader: string;
  addedAt: string;
  size: number;
}

export function typeName(id: string | null): string {
  const type = docType(id ?? '');
  return type ? registryLabel(type.label) : '';
}

export function personName(v: OpenVault, memberId: string, file?: VaultFile): string {
  if (memberId === v.me) return t('you');
  const member = v.model.system<AccessDoc>('access').value?.members[memberId]?.v;
  const { owners = [], lastModifyingUser } = file?.item ?? {};
  const user = [...owners, lastModifyingUser].find((found) => found?.permissionId === memberId);
  return member?.name || member?.email || user?.displayName || '';
}

export function listFiles(v: OpenVault): ListedFile[] {
  return [...v.model.files.value.values()].map((file) => {
    const entry = file.entry ?? defaultEntry(file);
    const page = file.pageId === null ? undefined : v.model.pages.value.get(file.pageId);
    return {
      id: file.id,
      file,
      page,
      name: file.item.name,
      summary: entry.summary ?? '',
      place: placeOfFile(v, file),
      category: page?.category ?? file.item.appProperties?.['vf.cat'] ?? '',
      type: entry.docType ?? '',
      uploader: entry.addedBy,
      addedAt: entry.addedAt,
      size: Number(file.item.size ?? 0),
    };
  });
}

const ORDERS: Record<Sort, (a: ListedFile, b: ListedFile) => number> = {
  newest: (a, b) => (a.addedAt > b.addedAt ? -1 : a.addedAt < b.addedAt ? 1 : 0),
  oldest: (a, b) => (a.addedAt < b.addedAt ? -1 : a.addedAt > b.addedAt ? 1 : 0),
  name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }),
  largest: (a, b) => b.size - a.size,
};

/** The name, and what was read from the document. */
function textOf({ file, page }: ListedFile): string {
  const { details, keywords, notes, title } = fileDocument(file, page);
  return words([title, notes, keywords, details].join('\n')).join(' ');
}

export function applyFilters(files: readonly ListedFile[], f: Filters): ListedFile[] {
  const wanted = words(f.text);
  const matches = (file: ListedFile) => {
    if (f.category && file.category !== f.category) return false;
    if (f.type && file.type !== f.type) return false;
    if (f.uploader && file.uploader !== f.uploader) return false;
    if (f.status && file.file.status !== f.status) return false;
    if (wanted.length === 0) return true;
    const text = textOf(file);
    return wanted.every((word) => text.includes(word));
  };
  return files.filter(matches).toSorted((a, b) => ORDERS[f.sort](a, b) || (a.id < b.id ? -1 : 1));
}

const byLabel = (a: SelectOption, b: SelectOption) => a.label.localeCompare(b.label);
const option = (value: string, label: string): SelectOption[] => (label ? [{ value, label }] : []);

/** Only what would find something, and what is chosen already. */
export function filterOptions(v: OpenVault, files: readonly ListedFile[], f: Filters) {
  const present = (key: 'category' | 'type' | 'uploader') =>
    [...new Set([f[key], ...files.map((file) => file[key])])].filter(Boolean);
  const categories = present('category');
  return {
    category: registry.categories
      .filter(({ id }) => categories.includes(id))
      .flatMap(({ id }) => option(id, registryLabel(categoryOf(id)?.label ?? ''))),
    type: present('type')
      .flatMap((id) => option(id, typeName(id)))
      .toSorted(byLabel),
    uploader: present('uploader')
      .flatMap((id) => {
        const from = files.find(({ uploader }) => uploader === id)?.file;
        return option(id, personName(v, id, from));
      })
      .toSorted(byLabel),
  };
}
