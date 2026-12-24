import { docType } from '@deedbox/registry';
import type { DocType } from '@deedbox/registry';
import { live } from '../sync/registers.ts';
import type { Model, Page } from './model.ts';
import type { OpenVault } from './open.ts';

/** The types of the documents that a record holds or links to. */
export function documentTypesOn(model: Pick<Model, 'files'>, page: Page): Set<string> {
  const entries = Object.values(live(page.doc.files)).map((register) => register.v);
  const inFolder = [...model.files.value.values()].filter(({ pageId }) => pageId === page.id);
  const all = [...entries, ...inFolder.map(({ entry }) => entry)];
  return new Set(all.flatMap((entry) => entry?.docType ?? []));
}

/** The documents people usually keep with this type of record, and that it does not have yet. */
export function missingDocuments(v: OpenVault, page: Page): DocType[] {
  const present = documentTypesOn(v.model, page);
  return (page.type?.expects ?? []).flatMap((id) => {
    const known = docType(id);
    return known && !present.has(id) ? [known] : [];
  });
}
