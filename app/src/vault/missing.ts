import { docType } from '@deedbox/registry';
import type { DocType } from '@deedbox/registry';
import { live } from '../sync/registers.ts';
import type { Page } from './model.ts';
import type { OpenVault } from './open.ts';

/** The documents people usually keep with this type of record, and that it does not have yet. */
export function missingDocuments(v: OpenVault, page: Page): DocType[] {
  const entries = Object.values(live(page.doc.files));
  const present = new Set(entries.map(({ v: entry }) => entry?.docType));
  const inFolder = [...v.model.files.value.values()].filter(({ pageId }) => pageId === page.id);
  for (const { entry } of inFolder) present.add(entry?.docType);
  return (page.type?.expects ?? []).flatMap((id) => {
    const known = docType(id);
    return known && !present.has(id) ? [known] : [];
  });
}
