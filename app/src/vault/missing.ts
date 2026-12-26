import { docType } from '@deedbox/registry';
import type { DocType } from '@deedbox/registry';
import { live } from '../sync/registers.ts';
import type { Model, Page } from './model.ts';
import type { OpenVault } from './open.ts';

/** For a partial member a deleted file still counts: they cannot tell it from an unshared one. */
export function documentTypesOn(
  { files }: Pick<Model, 'files'>,
  page: Page,
  seesAll = true,
): Set<string> {
  const entries = Object.entries(live(page.doc.files)).flatMap(([id, { v }]) =>
    files.value.has(id) || (!seesAll && v?.linkedFrom !== undefined) ? [v] : [],
  );
  const inFolder = [...files.value.values()].filter(({ pageId }) => pageId === page.id);
  const all = [...entries, ...inFolder.map(({ entry }) => entry)];
  return new Set(all.flatMap((entry) => entry?.docType ?? []));
}

/** The documents people usually keep with this type of record, and that it does not have yet. */
export function missingDocuments(v: OpenVault, page: Page): DocType[] {
  const present = documentTypesOn(v.model, page, v.role !== 'partial');
  return (page.type?.expects ?? []).flatMap((id) => {
    const known = docType(id);
    return known && !present.has(id) ? [known] : [];
  });
}
