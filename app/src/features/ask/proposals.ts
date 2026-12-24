import type { Checklist } from '../../ask/types.ts';
import type { OpenVault } from '../../vault/open.ts';
import { createPage, editPage } from '../../vault/ops/pages.ts';
import { readTags } from '../../vault/tags.ts';

/** It reads signals. Somebody with a part of the household may not have this category. */
export function maySaveChecklist(v: OpenVault): boolean {
  return (
    v.editable.value &&
    v.model
      .items('category')
      .some(
        ({ appProperties, capabilities }) =>
          readTags(appProperties)?.cat === 'resources' && capabilities.canAddChildren,
      )
  );
}

/** Trying again with the same `id` makes no second record. */
export async function saveChecklist(v: OpenVault, id: string, list: Checklist): Promise<string> {
  const { items, title } = list;
  const pageId = await createPage(v, { type: 'resources.instructions', title, id });
  await editPage(v, pageId, (e) => e.notes(items.map((item) => `- ${item}`).join('\n')));
  return pageId;
}
