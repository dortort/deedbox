import { docType, pageType } from '@deedbox/registry';
import { locale, registryLabel } from '../../i18n/messages.ts';
import type { Extraction } from '../../inbox/extraction.ts';
import { stateOf } from '../../inbox/extraction.ts';
import { isNamedAfter, offeredRecords, sameRecord, subjectOf } from '../../inbox/plan.ts';
import type { Suggestion } from '../../pipeline/types.ts';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { findDuplicateOf } from '../../vault/ops/files.ts';
import { t } from './strings.ts';

/** Of a type of document or of record. */
export function typeName(id: string | null | undefined): string {
  const type = docType(id ?? '') ?? pageType(id ?? '');
  return type ? registryLabel(type.label) : '';
}

export function newTitle(s: Suggestion): string {
  const who = subjectOf(s);
  const type = typeName(s.pageType);
  if (who === null) return type;
  return isNamedAfter(s.pageType) ? who : t('recordOf', { type, who });
}

export const recordName = (v: OpenVault, pageId: string | null): string =>
  v.model.pages.value.get(pageId ?? '')?.title ?? '';

export interface Line {
  text: string;
  tone: 'warn' | 'accent' | 'neutral';
}

/** By `error` of an extraction. The review tells more. */
const UNREAD: Partial<Record<string, 'unreadPassword' | 'unreadUnavailable'>> = {
  password: 'unreadPassword',
  unavailable: 'unreadUnavailable',
};

/** What the list says about an item. */
export function lineOf(v: OpenVault, file: VaultFile, extraction: Extraction | undefined): Line {
  const state = stateOf(v, extraction);
  if (state === 'filing') return { text: t('filing'), tone: 'neutral' };
  const double = findDuplicateOf(v, file.id);
  if (double) {
    return { text: t('alreadyFiled', { record: recordName(v, double.pageId) }), tone: 'warn' };
  }
  if (state === 'reading') return { text: t('reading'), tone: 'neutral' };
  if (state === 'waiting') return { text: t('waiting'), tone: 'neutral' };
  if (state === 'off') return { text: t('suggestionsOff'), tone: 'neutral' };
  const { error, suggestion } = extraction?.doc ?? {};
  if (state === 'failed') {
    const unread = UNREAD[error?.v ?? ''] ?? 'unreadBroken';
    return { text: t(unread), tone: 'warn' };
  }
  const s = suggestion?.v;
  if (!s || s.types.length === 0) return { text: t('noSuggestion'), tone: 'neutral' };
  if (s.types.length > 1) {
    const list = new Intl.ListFormat(locale.value, { type: 'disjunction' });
    return {
      text: t('unsureList', { types: list.format(s.types.map(({ id }) => typeName(id))) }),
      tone: 'neutral',
    };
  }
  const type = typeName(s.docType ?? s.types[0]?.id);
  const offered = offeredRecords(v, s);
  if (offered.length > 1) return { text: t('unsureRecord', { type }), tone: 'neutral' };
  const title = newTitle(s);
  const page = offered[0] ?? sameRecord(v, s.pageType ?? '', title);
  const named = title ? t('suggestedNew', { type, title }) : type;
  return { text: page ? t('suggestedPlace', { type, place: page.title }) : named, tone: 'accent' };
}
