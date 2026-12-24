import { categoryOf, docType, pageType } from '@deedbox/registry';
import { PERSON } from '@deedbox/registry/readiness.ts';
import { registryLabel } from '../../i18n/messages.ts';
import type { ItemResult } from '../../score/compute.ts';
import { slotFor } from '../../suggest/records.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

export interface Choice {
  id: string;
  label: string;
  href: string;
}

/** The shortest way to do what a suggestion asks for. */
export type Step =
  | { kind: 'record' | 'document'; choices: Choice[] }
  | { kind: 'open'; name: string; href: string }
  | { kind: 'confirm'; question: string };

export const nameOf = ({ title }: Page) => title || t('unnamed');

function newRecord(types: string[]): Step {
  const choices = types.map((id) => ({
    id,
    label: registryLabel(pageType(id)?.label ?? id),
    href: `/c/${categoryOf(id)?.id}?new=${id}`,
  }));
  return { kind: 'record', choices };
}

function addTo(page: Page, documents: string[]): Step {
  const typeId = page.type?.id ?? '';
  const choices = documents.flatMap((id) => {
    const type = docType(id);
    if (!type?.pageTypes.includes(typeId)) return [];
    const slot = slotFor(typeId, id);
    const query = new URLSearchParams({ page: page.id, ...(slot && { slot }), docType: id });
    return [{ id, label: registryLabel(type.label), href: `/add?${query}` }];
  });
  return { kind: 'document', choices };
}

export function stepFor(v: OpenVault, { item, gaps }: ItemResult): Step {
  const { condition } = item;
  const [first] = gaps;
  switch (condition.kind) {
    case 'record':
      return newRecord(condition.types);
    case 'field':
    case 'reminder':
      return first
        ? { kind: 'open', name: nameOf(first), href: `/p/${first.id}` }
        : newRecord(condition.types);
    case 'person-document':
      return first ? addTo(first, condition.documents) : newRecord([PERSON]);
    case 'document': {
      const { documents } = condition;
      const types = new Set(documents.flatMap((id) => docType(id)?.pageTypes ?? []));
      const pages = [...v.model.pages.value.values()].filter(
        ({ doc, type }) => type && types.has(type.id) && doc.archived.v !== true,
      );
      const [only] = pages;
      if (only && pages.length === 1) return addTo(only, documents);
      // The Inbox finds out which record a document belongs to, or makes one for it.
      return {
        kind: 'document',
        choices: [{ id: 'inbox', label: t('addDocument'), href: '/add' }],
      };
    }
    case 'question':
      return { kind: 'confirm', question: condition.question };
  }
}

const MOST_NAMES = 3;

/** Whom or what is still to be seen to. Null when the suggestion says it all. */
export function gapsText({ gaps }: ItemResult): string | null {
  if (gaps.length === 0) return null;
  const names = gaps.slice(0, MOST_NAMES).map(nameOf).join(', ');
  const n = gaps.length - MOST_NAMES;
  return t('missing', { names: n > 0 ? t('missingMore', { names, n }) : names });
}
