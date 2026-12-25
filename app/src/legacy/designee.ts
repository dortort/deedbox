import { addMonths, today } from '../core/dates.ts';
import { uuid } from '../core/ids.ts';
import type { Json } from '../core/json.ts';
import { editRoster, rosterOf } from '../sharing/roster.ts';
import type { Editor } from '../sync/docs.ts';
import type { Member } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';

export type Agreement = NonNullable<Member['legacy']>;

/** Who should get the household's documents one day, and how far that has been arranged. */
export interface Designee {
  /** Their key in the roster. */
  id: string;
  member: Member;
  agreement: Agreement;
}

const NOTHING_YET: Agreement = { waitMonths: null, confirmedAt: null, kitPrintedAt: null };

export const isSameAddress = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** The longest known first: two devices can each have named somebody. */
function designeesIn(members: Record<string, Member>): Designee[] {
  return Object.entries(members)
    .filter(([, member]) => member.legacy || member.role === 'legacy')
    .map(([id, member]) => ({ id, member, agreement: member.legacy ?? NOTHING_YET }))
    .toSorted((a, b) =>
      `${a.member.invitedAt} ${a.id}`.localeCompare(`${b.member.invitedAt} ${b.id}`),
    );
}

export const designeeOf = (v: OpenVault): Designee | null => designeesIn(rosterOf(v))[0] ?? null;

/** Whether they can open the household already, because somebody has invited them. */
export const hasAccess = ({ member }: Designee): boolean => member.role !== 'legacy';

/** The day from which somebody should look at it again. */
export const reviewDay = (confirmedAt: string): string =>
  addMonths(today(Date.parse(confirmedAt)), 12);

export function reviewIsDue(v: OpenVault): boolean {
  const confirmedAt = designeeOf(v)?.agreement.confirmedAt;
  return Boolean(confirmedAt) && reviewDay(confirmedAt ?? '') <= today(v.app.clock.now());
}

export const nowOf = ({ app }: OpenVault): string =>
  new Date(app.clock.now() + app.http.serverOffset()).toISOString();

const put = (e: Editor, id: string, member: Member) =>
  e.set(['members', id], member as unknown as Json);

/** Whoever has access keeps it, and only what was agreed goes. */
function release(e: Editor, { id, member }: Designee): void {
  if (member.role === 'legacy') {
    e.del(['members', id]);
    return;
  }
  const rest = { ...member };
  delete rest.legacy;
  put(e, id, rest);
}

export interface Named {
  name: string;
  email: string;
  pageId: string | null;
}

/**
 * Names somebody, in place of whoever was named before. It gives them no access, and somebody who
 * has access already keeps theirs.
 */
export async function nameDesignee(v: OpenVault, named: Named): Promise<void> {
  const { email, name, pageId } = named;
  const freshId = `legacy:${uuid()}`;
  const invitedAt = nowOf(v);
  await editRoster(v, (e, members) => {
    const all = designeesIn(members);
    const before = all.find(({ member }) => isSameAddress(member.email, email));
    const known = Object.entries(members).find(
      ([, member]) => member.role !== 'legacy' && isSameAddress(member.email, email),
    );
    const id = known?.[0] ?? before?.id ?? freshId;
    for (const other of all) if (other.id !== id) release(e, other);
    if (known) {
      const [, member] = known;
      put(e, id, { ...member, pageId, legacy: before?.agreement ?? NOTHING_YET });
      return;
    }
    const agreement = before?.agreement ?? NOTHING_YET;
    // Google has the address and not the name, but the kit has both.
    const isRenamed = before !== undefined && before.member.name !== name;
    put(e, id, {
      email,
      name,
      pageId,
      role: 'legacy',
      scope: [],
      grants: [],
      manifestId: null,
      invitedAt: before?.member.invitedAt ?? invitedAt,
      expiresAt: null,
      enforcedBy: null,
      legacy: isRenamed ? { ...agreement, kitPrintedAt: null } : agreement,
    });
  });
}

export function removeDesignee(v: OpenVault): Promise<void> {
  return editRoster(v, (e, members) => {
    for (const designee of designeesIn(members)) release(e, designee);
  });
}

/** Nothing happens when another device has just removed them. */
export function agree(v: OpenVault, change: (now: Agreement) => Partial<Agreement>): Promise<void> {
  return editRoster(v, (e, members) => {
    const [designee] = designeesIn(members);
    if (!designee) return;
    const { agreement, id, member } = designee;
    put(e, id, { ...member, legacy: { ...agreement, ...change(agreement) } });
  });
}
