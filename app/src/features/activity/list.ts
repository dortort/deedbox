import type { Entry } from '../../activity/merge.ts';
import { subjectsOf } from '../../activity/merge.ts';
import { features } from '../../features.ts';
import { route } from '../../shell/router.ts';
import type { AccessDoc, ActivityEvent } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

const describers = new Map(features.flatMap(({ activity = {} }) => Object.entries(activity)));

/** What somebody did, to be read after their name. */
export function describeEvent(e: ActivityEvent, v: OpenVault): string {
  return describers.get(e.type)?.(e, v) ?? t('madeChange');
}

export function actorName({ me, model }: OpenVault, memberId: string): string {
  if (memberId === me) return t('you');
  if (memberId === 'pipeline') return t('pipeline');
  const member = model.system<AccessDoc>('access').value?.members[memberId]?.v;
  const known = member?.name || member?.email;
  if (known) return known;
  // A partial member has no roster, but Drive says who changed the items they see.
  for (const { recordId } of model.pages.value.values()) {
    const user = model.item(recordId)?.lastModifyingUser;
    if (user?.permissionId === memberId) return user.displayName;
  }
  for (const { item } of model.files.value.values()) {
    const user = [item.lastModifyingUser, ...(item.owners ?? [])].find(
      (other) => other?.permissionId === memberId,
    );
    if (user) return user.displayName;
  }
  return t('someone');
}

const KINDS = {
  records: { label: 'kindRecords', types: ['page.', 'connection.', 'letter.'] },
  files: { label: 'kindFiles', types: ['file.', 'folder.'] },
  suggestions: { label: 'kindSuggestions', types: ['inbox.'] },
  reminders: { label: 'kindReminders', types: ['reminder.'] },
  sharing: { label: 'kindSharing', types: ['member.', 'link.'] },
  household: { label: 'kindHousehold', types: ['vault.', 'summary.'] },
  drive: { label: 'kindDrive', types: ['outside.'] },
  other: { label: 'kindOther', types: [''] },
} as const;

export type Kind = keyof typeof KINDS;
export const KIND_IDS = Object.keys(KINDS) as Kind[];
export const kindName = (kind: Kind) => t(KINDS[kind].label);

export function kindOf({ type }: ActivityEvent): Kind {
  const has = (kind: Kind) => KINDS[kind].types.some((prefix) => type.startsWith(prefix));
  return KIND_IDS.find(has) ?? 'other';
}

/** In the address, so that Back returns to them. */
export interface Filters {
  by: string;
  kind: Kind | 'opened' | '';
  page: string;
}

export function filtersIn(query: URLSearchParams): Filters {
  const kind = query.get('kind') ?? '';
  const isKind = kind === 'opened' || KIND_IDS.some((known) => known === kind);
  return {
    by: query.get('by') ?? '',
    kind: isKind ? (kind as Kind | 'opened') : '',
    page: query.get('page') ?? '',
  };
}

/** The address of the present screen with other filters. */
export function addressWith(change: Partial<Filters>): string {
  const { path, query } = route.peek();
  const next = new URLSearchParams(query);
  for (const [key, value] of Object.entries(change)) {
    if (value) next.set(key, value);
    else next.delete(key);
  }
  const text = next.toString();
  return text ? `${path}?${text}` : path;
}

export function isAbout({ event, outcome }: Entry, pageId: string, { model }: OpenVault): boolean {
  const page = model.pages.value.get(pageId);
  const ids = [pageId, page?.recordId];
  const isIn = (e: ActivityEvent) =>
    subjectsOf(e).some((id) => ids.includes(id)) ||
    model.files.value.get(e.file ?? '')?.pageId === pageId;
  return isIn(event) || (outcome !== undefined && isIn(outcome));
}

export function applyFilters(
  entries: readonly Entry[],
  { by, kind, page }: Filters,
  v: OpenVault,
): Entry[] {
  return entries.filter((entry) => {
    if (by && kind !== 'opened' && entry.event.by !== by) return false;
    if (kind && kind !== 'opened' && kindOf(entry.event) !== kind) return false;
    return !page || isAbout(entry, page, v);
  });
}
