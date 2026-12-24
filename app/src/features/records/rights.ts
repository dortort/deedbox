import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { readTags } from '../../vault/tags.ts';
import { categoryById } from './names.ts';

/** What this person may do now. Each one reads signals, so a screen follows a change. */
export function canEdit(v: OpenVault, page: Page): boolean {
  return v.editable.value && page.can.canEdit;
}

/** A record that nobody shared the folder of cannot be moved to the trash. */
export function canDelete(v: OpenVault, page: Page): boolean {
  return canEdit(v, page) && page.folderId !== null;
}

function canCreateIn(v: OpenVault, category: string): boolean {
  if (!categoryById(category)?.types.length) return false;
  return v.model
    .items('category')
    .some(
      ({ appProperties, capabilities }) =>
        readTags(appProperties)?.cat === category && capabilities.canAddChildren,
    );
}

/** The categories in which this person can make a record. */
export function openCategories(v: OpenVault, among: readonly string[]): string[] {
  return v.editable.value ? among.filter((id) => canCreateIn(v, id)) : [];
}

/** The order belongs to the household, not to a person. */
export function canReorder(v: OpenVault): boolean {
  return v.editable.value && v.role !== 'partial';
}

/** A partial member sees only the categories that hold something for them. */
export function seesCategory(v: OpenVault, category: string): boolean {
  if (v.role !== 'partial') return true;
  if ([...v.model.pages.value.values()].some((page) => page.category === category)) return true;
  return v.model.items('category').some((item) => readTags(item.appProperties)?.cat === category);
}
