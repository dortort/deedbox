import { docType } from '@deedbox/registry';
import type { DocType } from '@deedbox/registry';
import { live } from '../sync/registers.ts';
import type { Model, Page } from './model.ts';
import type { OpenVault } from './open.ts';

/**
 * The types of the documents that a record holds or links to. An entry outlives a file that was
 * deleted in Google Drive. Somebody who sees a part of the household cannot tell that from a linked
 * file that was never shared with them, so for them it counts.
 */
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
