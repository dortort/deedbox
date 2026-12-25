import type { Page } from './model.ts';
import type { OpenVault } from './open.ts';
import { readTags } from './tags.ts';

/** Whether this person can make a record in a category now. It reads signals. */
export function canAddTo(v: OpenVault, category: string): boolean {
  return (
    v.editable.value &&
    v.model
      .items('category')
      .some(
        ({ appProperties, capabilities }) =>
          readTags(appProperties)?.cat === category && capabilities.canAddChildren,
      )
  );
}

/** The pages this person can put files on, by title. */
export function openPages(v: OpenVault): Page[] {
  return [...v.model.pages.value.values()]
    .filter((page) => page.can.canEdit && page.folderId !== null && !page.doc.archived.v)
    .toSorted((a, b) => a.title.localeCompare(b.title));
}

/** A partial member sees only the categories that hold something for them. */
export function seesCategory(v: OpenVault, category: string): boolean {
  if (v.role !== 'partial') return true;
  if ([...v.model.pages.value.values()].some((page) => page.category === category)) return true;
  return v.model.items('category').some((item) => readTags(item.appProperties)?.cat === category);
}
