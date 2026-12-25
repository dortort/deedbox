import type { NewPermission } from '../../google/drive.ts';
import type { Member, ScopeItem } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { readTags } from '../../vault/tags.ts';

/** What one person may do with one item of Drive. */
export interface Grant {
  itemId: string;
  role: NewPermission['role'];
}

type Household = Pick<OpenVault, 'id' | 'driveId' | 'model'>;

/** What Full access is given on. In a shared drive it is membership of the whole drive. */
export const homeOf = ({ driveId, id }: Pick<OpenVault, 'id' | 'driveId'>): string => driveId ?? id;

/** The item of Drive that opens a part of the household. Undefined when it is not there. */
export function itemOf({ model }: Pick<Household, 'model'>, s: ScopeItem): string | undefined {
  switch (s.kind) {
    case 'category': {
      const isIt = ({ appProperties }: { appProperties?: Record<string, string> }) =>
        readTags(appProperties)?.cat === s.id;
      return model.items('category').find(isIt)?.id;
    }
    case 'page':
      return model.pages.peek().get(s.id)?.folderId ?? undefined;
    case 'file':
      return model.files.peek().get(s.id)?.id;
  }
}

/** Whether whoever is given `wide` also gets at `part`. */
function contains({ model }: Household, wide: ScopeItem, part: ScopeItem): boolean {
  const pageId = part.kind === 'file' ? model.files.peek().get(part.id)?.pageId : part.id;
  if (part.kind === 'category' || part.kind === wide.kind) return false;
  if (wide.kind === 'page') return pageId === wide.id;
  return wide.kind === 'category' && model.pages.peek().get(pageId ?? '')?.category === wide.id;
}

/** The permissions a member needs, without those that a wider one of theirs makes needless. */
export function planGrants(
  v: Household,
  m: Pick<Member, 'role' | 'scope'> & Partial<Pick<Member, 'manifestId'>>,
): Grant[] {
  if (m.role === 'full') {
    return [{ itemId: homeOf(v), role: v.driveId === null ? 'writer' : 'fileOrganizer' }];
  }
  if (m.role !== 'partial') return [];
  const roles = new Map<string, Grant['role']>();
  for (const part of m.scope) {
    const isNeedless = m.scope.some(
      (wide) => contains(v, wide, part) && (wide.access === 'edit' || part.access === 'view'),
    );
    const itemId = itemOf(v, part);
    if (isNeedless || itemId === undefined) continue;
    if (part.access === 'edit' || !roles.has(itemId)) {
      roles.set(itemId, part.access === 'edit' ? 'writer' : 'reader');
    }
  }
  // Their app writes to it what they add.
  if (m.manifestId && v.model.item(m.manifestId)) roles.set(m.manifestId, 'writer');
  return [...roles].map(([itemId, role]) => ({ itemId, role }));
}

export interface GrantChanges {
  remove: string[];
  change: Grant[];
  add: Grant[];
}

/** One that is there, although nobody may know with which role. */
export type Known = Pick<Grant, 'itemId'> & { role: Grant['role'] | null };

/** What turns the permissions of `from` into those of `to`. */
export function diffGrants(from: readonly Known[], to: readonly Grant[]): GrantChanges {
  const before = new Map(from.map(({ itemId, role }) => [itemId, role]));
  const after = new Set(to.map(({ itemId }) => itemId));
  return {
    remove: [...before.keys()].filter((itemId) => !after.has(itemId)),
    change: to.filter(({ itemId, role }) => before.has(itemId) && before.get(itemId) !== role),
    add: to.filter(({ itemId }) => !before.has(itemId)),
  };
}
