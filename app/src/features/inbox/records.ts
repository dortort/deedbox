import { categoryOf, registry } from '@deedbox/registry';
import { registryLabel } from '../../i18n/messages.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

export interface Option {
  value: string;
  label: string;
  hint: string;
}

/** The records that documents can be put into, by title. */
export function openRecords(v: OpenVault): Page[] {
  return [...v.model.pages.value.values()]
    .filter((page) => page.can.canEdit && page.folderId !== null && !page.doc.archived.v)
    .toSorted((a, b) => a.title.localeCompare(b.title));
}

export const recordOption = ({ id, title, category }: Page): Option => ({
  value: id,
  label: title,
  hint: registryLabel(categoryOf(category)?.label ?? ''),
});

/** The folders of a record, and those that its type has but nobody has made yet. */
export function folderOptions(v: OpenVault, page: Page | undefined, type = page?.type) {
  const folders = [...v.model.folders.value.values()]
    .filter((folder) => page !== undefined && folder.pageId === page.id)
    .toSorted((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  const slots = (type?.slots ?? []).filter(({ id }) => !folders.some(({ slot }) => slot === id));
  return [
    { value: '', label: t('noFolder') },
    ...folders.map(({ id, name }) => ({ value: `folder:${id}`, label: name })),
    ...slots.map(({ id, folder }) => ({ value: `slot:${id}`, label: registryLabel(folder) })),
  ];
}

/** What an option of `folderOptions` stands for. */
export function insideOf(option: string): { folderId?: string; slot?: string } {
  const [kind = '', id = ''] = option.split(/:(.*)/s);
  if (kind === 'folder') return { folderId: id };
  return kind === 'slot' ? { slot: id } : {};
}

interface Kind {
  id: string;
  label: string;
}

/** Everything of one sort in the registry, with what fits first. */
export function kindOptions(sort: 'documents' | 'types', fits: (id: string) => boolean): Option[] {
  return registry.categories
    .flatMap((category) =>
      category[sort].map(({ id, label }: Kind) => ({
        value: id,
        label: registryLabel(label),
        hint: registryLabel(category.label),
      })),
    )
    .toSorted(
      (a, b) => Number(fits(b.value)) - Number(fits(a.value)) || a.label.localeCompare(b.label),
    );
}

/** The option that stands for a place, which is a slot as long as nobody has made its folder. */
export function optionFor(
  v: OpenVault,
  page: Page | undefined,
  { folderId, slot }: { folderId?: string; slot?: string },
): string {
  if (folderId !== undefined) return `folder:${folderId}`;
  if (slot === undefined) return '';
  const made = [...v.model.folders.value.values()].find(
    (folder) => page !== undefined && folder.pageId === page.id && folder.slot === slot,
  );
  return made ? `folder:${made.id}` : `slot:${slot}`;
}
