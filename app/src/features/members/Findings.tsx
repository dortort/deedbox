import type { VNode } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { accept, acceptedAs, endOutside } from '../../sharing/drift.ts';
import { driftOf } from '../../sharing/drift/state.ts';
import type { Finding } from '../../sharing/drift/state.ts';
import { changeMember, removeMember } from '../../sharing/members.ts';
import { rosterOf } from '../../sharing/roster.ts';
import { focusHeading } from '../../shell/Screen.tsx';
import { toast } from '../../shell/toasts.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Icon } from '../../ui/Icon.tsx';
import type { DriveItem } from '../../google/drive.ts';
import type { OpenVault } from '../../vault/open.ts';
import { readTags } from '../../vault/tags.ts';
import { failureOf } from './failure.ts';
import { partName } from './parts.ts';
import { t } from './strings.ts';
import styles from './members.module.css';

const FOLDER = 'application/vnd.google-apps.folder';

const driveUrl = ({ id, mimeType }: Pick<DriveItem, 'id' | 'mimeType'>) =>
  mimeType === FOLDER
    ? `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`
    : `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;

/** The item as the app calls it, else by its name in Google Drive. */
function placeOf(v: OpenVault, itemId: string): string {
  const item = v.model.item(itemId);
  const tags = readTags(item?.appProperties);
  if (itemId === v.id) return t(v.driveId === null ? 'placeAll' : 'placeDrive');
  const part =
    tags?.kind === 'category' && tags.cat
      ? partName(v, { kind: 'category', id: tags.cat })
      : tags?.kind === 'page' && tags.id
        ? partName(v, { kind: 'page', id: tags.id })
        : null;
  return t('placeNamed', { name: part ?? item?.name ?? itemId });
}

function whoIs(finding: Extract<Finding, { kind: 'outside' }>): string {
  const { who } = finding;
  const name = who?.displayName ?? who?.emailAddress ?? '';
  switch (who?.type) {
    case 'anyone':
      return t('whoAnyone');
    case 'domain':
      return t('whoDomain', { name });
    case 'group':
      return t('whoGroup', { name });
    case 'user':
    case undefined:
      if (!name) return t('whoUnknown');
      return who?.emailAddress && who.emailAddress !== name
        ? t('whoNamed', { name, email: who.emailAddress })
        : name;
  }
}

export function Findings({ vault: v }: { vault: OpenVault }): VNode | null {
  const findings = driftOf(v).value;
  const listRef = useRef<HTMLUListElement>(null);
  if (findings.length === 0) return null;
  // The button that had the focus goes with its finding, and the card with the last one.
  const onDone = (id: string) => {
    const left = driftOf(v).peek();
    if (left.length === 0) focusHeading(document.querySelector('main h1'));
    else if (!left.some((finding) => finding.id === id)) listRef.current?.focus();
  };
  return (
    <Card title={t('findings')}>
      <p class={styles.muted}>{t('findingsHelp')}</p>
      <ul ref={listRef} tabIndex={-1} class={styles.findings}>
        {findings.map((finding) => (
          <li key={finding.id}>
            <Row vault={v} finding={finding} onDone={() => onDone(finding.id)} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Row(p: { vault: OpenVault; finding: Finding; onDone: () => void }): VNode {
  const { finding, vault: v } = p;
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const item = v.model.item(finding.itemId);
  const canShare = v.editable.value && item?.capabilities.canShare === true;
  const place = placeOf(v, finding.itemId);

  const run = async (label: string, work: () => Promise<unknown>, done: string, denied: string) => {
    setBusy(label);
    setProblem(null);
    try {
      await work();
      toast(done);
      p.onDone();
    } catch (error) {
      console.warn(error);
      const { isDenied, text } = failureOf(v, error, t('didNotWork'));
      setProblem(isDenied ? denied : text);
    }
    setBusy(null);
  };
  const button = (label: string, work: () => Promise<unknown>, done: string, denied: string) => (
    <Button
      busy={busy === label}
      disabled={busy !== null && busy !== label}
      onClick={() => void run(label, work, done, denied)}
    >
      {label}
    </Button>
  );

  const member = finding.kind === 'missing' ? rosterOf(v)[finding.memberId] : undefined;
  const name = member?.name || member?.email || t('somebody');
  let title: string;
  let help: string;
  let buttons: VNode;
  if (finding.kind === 'outside') {
    const who = whoIs(finding);
    const as = acceptedAs(v, finding);
    title = t('outside', { who, place });
    help = as ? t(as.role === 'full' ? 'acceptFull' : 'acceptPartial') : t('acceptOnly');
    buttons = (
      <>
        {button(t('endAccess'), () => endOutside(v, finding), t('ended', { who }), t('endDenied'))}
        {finding.who && button(t('accept'), () => accept(v, finding), t('accepted'), t('denied'))}
      </>
    );
  } else if (finding.kind === 'limited') {
    title = t('limited', { place });
    help = t('limitedHelp');
    buttons = button(t('accept'), () => accept(v, finding), t('accepted'), t('denied'));
  } else {
    const { memberId } = finding;
    title = t('missing', { name, place });
    help = t('missingHelp');
    const giveBack = async () => {
      if (member) await changeMember(v, memberId, member);
    };
    buttons = (
      <>
        {button(t('giveBack'), giveBack, t('changed', { name }), t('denied'))}
        {button(t('takeOff'), () => removeMember(v, memberId), t('removed', { name }), t('denied'))}
      </>
    );
  }
  return (
    <div class={styles.finding}>
      <p>
        <strong>{title}</strong>
      </p>
      <p class={styles.muted}>{help}</p>
      <div class={styles.buttons}>
        {canShare && buttons}
        {item && (
          <a
            class={buttonClass('quiet')}
            href={driveUrl(
              finding.itemId === v.id && v.driveId ? { id: v.driveId, mimeType: FOLDER } : item,
            )}
            target="_blank"
            rel="noreferrer"
          >
            <Icon name="external" />
            {t('openDrive')}
          </a>
        )}
      </div>
      {!canShare && <p class={styles.muted}>{t('findingReadOnly')}</p>}
      {problem !== null && <Banner tone="danger">{problem}</Banner>}
    </div>
  );
}
