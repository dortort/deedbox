import { mayRead } from '../../inbox/rights.ts';
import { destOf, mayAdd, queryOf } from '../../uploads/dest.ts';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import { t } from './strings.ts';

/** What a scan is for: a new document in some place, or a better picture of one that is filed. */
export type Target =
  { dest: FileDest; docType: string | null } | { replace: string; file: VaultFile | undefined };

/** From the query of the screen, which other features link to. */
export function targetOf(v: OpenVault, query: URLSearchParams): Target {
  const replace = query.get('replace');
  if (replace) return { replace, file: v.model.files.value.get(replace) };
  return { dest: destOf(query), docType: query.get('docType') };
}

/** The same for every address that means the same. */
export function keyOf(target: Target): string {
  if ('replace' in target) return new URLSearchParams({ replace: target.replace }).toString();
  const query = queryOf(target.dest);
  if (target.docType) query.set('docType', target.docType);
  return query.toString();
}

export function scanHref(dest: FileDest, docType: string | null): string {
  const query = keyOf({ dest, docType });
  return query ? `/scan?${query}` : '/scan';
}

export function isAllowed(v: OpenVault, target: Target): boolean {
  if ('dest' in target) return mayAdd(v, target.dest);
  return target.file !== undefined && mayRead(v, target.file);
}

/** Reads well in a sentence. */
export function placeOf(v: OpenVault, dest: FileDest): string {
  if (dest.to === 'inbox') return t('inbox');
  return v.model.pages.value.get(dest.pageId)?.title ?? '';
}
