import type { VNode } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { formatDate } from '../../i18n/format.ts';
import { checkDrift } from '../../sharing/drift.ts';
import { driftOf } from '../../sharing/drift/state.ts';
import { ownerOf } from '../../sharing/members/access.ts';
import { isPending, joinUrlOf, manageUrl } from '../../sharing/members.ts';
import { giveAccess } from '../../sharing/giving.ts';
import { missingOf } from '../../sharing/manifests.ts';
import { rosterOf } from '../../sharing/roster.ts';
import { copy } from '../../shell/clipboard.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { Link, navigate } from '../../shell/router.ts';
import { Avatar } from '../../ui/Avatar.tsx';
import { Badge } from '../../ui/Badge.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Menu } from '../../ui/Menu.tsx';
import type { MenuItem } from '../../ui/Menu.tsx';
import type { Member } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { Findings } from './Findings.tsx';
import { dayOf, scopeText } from './parts.ts';
import { t } from './strings.ts';
import styles from './members.module.css';

/** Whether Google lets this person decide who else has access. */
const canManage = (v: OpenVault) =>
  v.editable.value && v.model.item(v.id)?.capabilities.canShare === true;

const openInvite = (vault: OpenVault, email?: string) =>
  openDialog(() => import('./InviteDialog.tsx'), { vault, ...(email && { email }) });

export default function MembersScreen(p: { query: URLSearchParams }): VNode {
  const vault = useApp().vault.value;
  const wantsInvite = p.query.has('invite');

  // The job runs in one tab only.
  useEffect(() => {
    if (vault) checkDrift(vault).catch(console.warn);
  }, [vault]);
  useEffect(() => {
    if (!vault || !wantsInvite) return;
    navigate('/people', { replace: true });
    if (canManage(vault)) void openInvite(vault);
  }, [vault, wantsInvite]);

  return (
    <div class={styles.screen}>
      <header class={styles.header}>
        <h1>{t('title')}</h1>
        <p class={styles.muted}>{t('intro')}</p>
      </header>
      {vault && (
        <>
          <Findings vault={vault} />
          <Members vault={vault} />
        </>
      )}
    </div>
  );
}

const RANK: Record<Member['role'], number> = { owner: 0, full: 1, partial: 2, legacy: 3 };

function Members({ vault: v }: { vault: OpenVault }): VNode {
  const canInvite = canManage(v);
  const listRef = useRef<HTMLUListElement>(null);
  const members = Object.entries(rosterOf(v)).toSorted(
    ([, a], [, b]) => RANK[a.role] - RANK[b.role] || nameOf(a).localeCompare(nameOf(b)),
  );
  const whyNot = !v.editable.value
    ? 'readOnly'
    : v.driveId === null
      ? 'cannotShare'
      : 'cannotShareDrive';
  const remove = async (memberId: string, member: Member) => {
    const props = { vault: v, memberId, member };
    // Google's window cannot open above a dialog.
    while (await openDialog(() => import('./RemoveDialog.tsx'), props)) {
      await giveAccess(v, missingOf(v, memberId));
    }
    if (!rosterOf(v)[memberId]) listRef.current?.focus();
  };
  return (
    <Card
      title={t('members')}
      actions={
        canInvite && (
          <Button variant="primary" icon="add" onClick={() => void openInvite(v)}>
            {t('invite')}
          </Button>
        )
      }
    >
      <ul ref={listRef} tabIndex={-1} class={styles.members}>
        {members.map(([id, member]) => (
          <Row
            key={id}
            vault={v}
            memberId={id}
            member={member}
            canManage={canInvite}
            onRemove={() => void remove(id, member)}
          />
        ))}
      </ul>
      {members.length === 1 && canInvite && <p class={styles.muted}>{t('alone')}</p>}
      {!canInvite && (
        <div class={styles.stack}>
          <p class={styles.muted}>{t(whyNot)}</p>
          {v.editable.value && (
            <p>
              <a class={buttonClass()} href={manageUrl(v)} target="_blank" rel="noreferrer">
                <Icon name="external" />
                {t('openDrive')}
              </a>
            </p>
          )}
        </div>
      )}
    </Card>
  );
}

const nameOf = ({ name, email }: Member) => name || email;

/** Whether they were seen here: Google tells who has added or changed something. */
function hasTakenPart({ model }: OpenVault, memberId: string): boolean {
  const kinds = ['record', 'file', 'activity', 'manifest', 'vaultdoc'] as const;
  return kinds
    .flatMap((kind) => model.items(kind))
    .some(
      (item) => item.lastModifyingUser?.permissionId === memberId || ownerOf(item) === memberId,
    );
}

function Status(p: { vault: OpenVault; memberId: string; member: Member }): VNode | null {
  const { member, memberId, vault: v } = p;
  const { enforcedBy, expiresAt, invitedAt, role } = member;
  if (role === 'owner' || role === 'legacy') return null;
  const since = formatDate(dayOf(invitedAt));
  if (isPending(memberId)) return <span class={styles.muted}>{t('waitingHelp')}</span>;
  return (
    <>
      <span class={styles.muted}>
        {t(hasTakenPart(v, memberId) ? 'since' : 'invitedOn', { date: since })}
      </span>
      {expiresAt !== null && (
        <span class={styles.muted}>
          {t(enforcedBy === 'drive' ? 'endsByGoogle' : 'endsByApp', {
            date: formatDate(dayOf(expiresAt)),
          })}
        </span>
      )}
    </>
  );
}

function Row(p: {
  vault: OpenVault;
  memberId: string;
  member: Member;
  canManage: boolean;
  onRemove: () => void;
}): VNode {
  const { member, memberId, vault: v } = p;
  const { email, expiresAt, legacy, manifestId, pageId, role } = member;
  const name = nameOf(member);
  const isMe = memberId === v.me;
  const person = v.model.pages.value.get(pageId ?? '');
  const hasEnded = expiresAt !== null && Date.parse(expiresAt) <= v.app.clock.now();
  const isMissing = driftOf(v).value.some(
    (finding) => finding.kind === 'missing' && finding.memberId === memberId,
  );
  const isWaiting = isPending(memberId);

  const copyInvitation = () => void copy(joinUrlOf(manifestId ?? '', email));
  const props = { vault: v, memberId, member };
  const items: MenuItem[] = [
    ...(role === 'legacy' || !manifestId
      ? []
      : [
          {
            id: 'copy',
            label: t('copyInvitation'),
            icon: 'copy' as const,
            onSelect: copyInvitation,
          },
        ]),
    ...(role === 'legacy' || isWaiting
      ? [
          {
            id: 'invite',
            label: t(isWaiting ? 'inviteAgain' : 'invite'),
            icon: 'add' as const,
            onSelect: () => void openInvite(v, email),
          },
        ]
      : [
          {
            id: 'change',
            label: t('change'),
            icon: 'edit' as const,
            onSelect: () => void openDialog(() => import('./ChangeDialog.tsx'), props),
          },
        ]),
    ...(role === 'legacy'
      ? []
      : [
          {
            id: 'remove',
            label: t(isWaiting ? 'takeOff' : 'remove'),
            icon: 'trash' as const,
            danger: true,
            onSelect: p.onRemove,
          },
        ]),
  ];
  return (
    <li class={styles.member}>
      <Avatar name={name} />
      <div class={styles.who}>
        <span class={styles.name}>
          <strong>{name}</strong>
          {isMe && <span class={styles.muted}>{t('you')}</span>}
          <Badge tone={role === 'owner' || role === 'full' ? 'accent' : 'neutral'}>
            {t(`role_${role}`)}
          </Badge>
          {isWaiting && <Badge tone="warn">{t('waiting')}</Badge>}
          {hasEnded && <Badge tone="danger">{t('overdue')}</Badge>}
          {isMissing && <Badge tone="warn">{t('noAccess')}</Badge>}
        </span>
        {email !== name && <span class={styles.muted}>{email}</span>}
        {role !== 'legacy' && <span>{scopeText(v, member)}</span>}
        <Status vault={v} memberId={memberId} member={member} />
        {person && (
          <span>
            <Link href={`/p/${person.id}`}>{t('record', { title: person.title })}</Link>
          </span>
        )}
        {(legacy || role === 'legacy') && (
          <span>
            <Link href="/legacy">{t('legacy')}</Link>
          </span>
        )}
      </div>
      {p.canManage && !isMe && role !== 'owner' && (
        <Menu label={t('menu', { name })} icon="more" iconOnly items={items} />
      )}
    </li>
  );
}
