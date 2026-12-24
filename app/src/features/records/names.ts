import { categoryOf, docType, pageType, registry } from '@deedbox/registry';
import type { Category } from '@deedbox/registry';
import { fieldLabel } from '../../forms/values.ts';
import { registryLabel } from '../../i18n/messages.ts';
import type { AccessDoc } from '../../vault/formats.ts';
import type { ValuePath } from '../../vault/history.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

export function categoryById(id: string): Category | undefined {
  return registry.categories.find((category) => category.id === id);
}

export function categoryName(id: string): string {
  return registryLabel(categoryById(id)?.label ?? id);
}

export function typeName(id: string): string {
  return registryLabel(pageType(id)?.label ?? id);
}

export function docTypeName(id: string): string {
  return registryLabel(docType(id)?.label ?? id);
}

/** A record always has a title, unless it is one that a newer build or another program made. */
export function titleOf({ title }: Pick<Page, 'title'>): string {
  return title || t('unnamed');
}

/** The label of a value on its own, for example in a table of differences. */
export function valueName(path: ValuePath, page: Page): string {
  const [first] = path;
  if (path[0] === 'fields') return fieldLabel(path[1], page.type);
  const names = { title: 'titleLabel', type: 'typeLabel', notes: 'notes' } as const;
  return t(names[first as keyof typeof names]);
}

export function memberName(v: OpenVault, memberId: string): string {
  if (memberId === v.me) return t('you');
  const roster = v.model.system<AccessDoc>('access').value;
  return roster?.members[memberId]?.v?.name || t('someone');
}

/** What an ID of a category or of a type is called, for the activity log. */
export function kindName(typeId: string, as: 'type' | 'category'): string {
  return as === 'type' ? typeName(typeId) : categoryName(categoryOf(typeId)?.id ?? typeId);
}
