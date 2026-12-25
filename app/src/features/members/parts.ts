import { registry } from '@deedbox/registry';
import { today } from '../../core/dates.ts';
import { registryLabel } from '../../i18n/messages.ts';
import { itemOf } from '../../sharing/members/plan.ts';
import type { Member, ScopeItem } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

/** A part of the household that can be shared by itself. */
export interface Part {
  value: string;
  label: string;
  hint: string;
}

export const partKey = ({ kind, id }: Pick<ScopeItem, 'kind' | 'id'>): string => `${kind}:${id}`;

export function partOf(key: string): Pick<ScopeItem, 'kind' | 'id'> {
  const at = key.indexOf(':');
  return { kind: key.slice(0, at) as ScopeItem['kind'], id: key.slice(at + 1) };
}

const categoryLabel = (id: string) =>
  registryLabel(registry.categories.find((category) => category.id === id)?.label ?? id);

/** Null when it is not in the household any more. */
export function partName({ model }: OpenVault, { kind, id }: Pick<ScopeItem, 'kind' | 'id'>) {
  switch (kind) {
    case 'category':
      return categoryLabel(id);
    case 'page':
      return model.pages.value.get(id)?.title ?? null;
    case 'file':
      return model.files.value.get(id)?.item.name ?? null;
  }
}

/** Everything that this person may share by itself, the widest first. */
export function shareableParts(v: OpenVault): Part[] {
  const pages = [...v.model.pages.value.values()];
  const files = [...v.model.files.value.values()];
  const byLabel = (a: Part, b: Part) => a.label.localeCompare(b.label);
  const canShare = ({ value }: Part) => {
    const itemId = itemOf(v, { ...partOf(value), access: 'view' });
    return itemId !== undefined && v.model.item(itemId)?.capabilities.canShare === true;
  };
  return [
    ...registry.categories.map(({ id }) => ({
      value: partKey({ kind: 'category', id }),
      label: categoryLabel(id),
      hint: t('wholeCategory'),
    })),
    ...pages
      .map(({ id, title, category }) => ({
        value: partKey({ kind: 'page', id }),
        label: title,
        hint: t('recordIn', { category: categoryLabel(category) }),
      }))
      .toSorted(byLabel),
    ...files
      .map(({ id, item, pageId }) => {
        const record = v.model.pages.value.get(pageId ?? '')?.title;
        return {
          value: partKey({ kind: 'file', id }),
          label: item.name,
          hint: record === undefined ? t('fileInInbox') : t('fileIn', { record }),
        };
      })
      .toSorted(byLabel),
  ].filter(canShare);
}

const SHOWN = 3;

/** What a member can open, in a few words. */
export function scopeText(v: OpenVault, { role, scope }: Pick<Member, 'role' | 'scope'>): string {
  if (role === 'full' || role === 'owner') return t('seesAll');
  const parts = scope.map((part) => {
    const name = partName(v, part) ?? t('goneThing');
    return t(part.access === 'edit' ? 'partEdits' : 'partViews', { name });
  });
  if (parts.length === 0) return t('seesNothing');
  const rest = parts.length - SHOWN;
  if (rest <= 1) return parts.join(', ');
  return t('andMore', { list: parts.slice(0, SHOWN).join(', '), n: rest });
}

/** Records about people, for saying who a member is. */
export function personOptions(v: OpenVault): { value: string; label: string; hint: string }[] {
  return [...v.model.pages.value.values()]
    .filter(({ type }) => type?.id === 'family.person' || type?.id === 'contacts.person')
    .map(({ id, title, category }) => ({ value: id, label: title, hint: categoryLabel(category) }))
    .toSorted((a, b) => a.label.localeCompare(b.label));
}

/** The last moment of a day where this person is. */
export const endOfDay = (date: string): string => new Date(`${date}T23:59:59`).toISOString();

export const dayOf = (instant: string | null): string =>
  instant === null ? '' : today(Date.parse(instant));
