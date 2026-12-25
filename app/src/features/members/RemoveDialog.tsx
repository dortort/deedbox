import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { FromAround } from '../../sharing/FromAround.tsx';
import { openLinks } from '../../sharing/links.ts';
import { missingOf } from '../../sharing/manifests.ts';
import { t as tSharing } from '../../sharing/strings.ts';
import { isPending, manageUrl, ownedBy, removeMember } from '../../sharing/members.ts';
import { toast } from '../../shell/toasts.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { Icon } from '../../ui/Icon.tsx';
import type { Member } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { failureOf } from './failure.ts';
import type { Failure } from './failure.ts';
import { t } from './strings.ts';
import styles from './members.module.css';

const SHOWN = 5;

export default function RemoveDialog(p: {
  vault: OpenVault;
  memberId: string;
  member: Member;
  /** True: to give access to what is missing first. */
  close: (result: true | null) => void;
}): VNode {
  const { vault: v, memberId } = p;
  const [member] = useState(p.member);
  const [owned] = useState(() => namesOf(v, ownedBy(v, memberId)));
  const [missing] = useState(() => missingOf(v, memberId).length);
  const [links] = useState(() => linksOf(v, memberId));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const name = member.name || member.email;
  const isIn = !isPending(memberId);

  const run = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await removeMember(v, memberId);
    } catch (error) {
      console.warn(error);
      setFailure(failureOf(v, error, t('removeFailed')));
      setBusy(false);
      return;
    }
    toast(t('removed', { name }));
    p.close(null);
  };
  return (
    <Dialog
      title={t('removeTitle', { name })}
      onClose={() => {
        if (!busy) p.close(null);
      }}
      actions={
        <>
          {!busy && (
            <Button autofocus onClick={() => p.close(null)}>
              {t('cancel')}
            </Button>
          )}
          <Button variant="danger" busy={busy} onClick={() => void run()}>
            {t('remove')}
          </Button>
        </>
      }
    >
      <div class={styles.stack}>
        {isIn ? (
          <ul class={styles.facts}>
            <li>{t('removeNow')}</li>
            <li>{t('removeStays')}</li>
            {links.end > 0 && <li>{t('removeLinks', { n: links.end })}</li>}
            {links.stay > 0 && <li>{t('removeLinksStay', { n: links.stay })}</li>}
            <li>{t('removeCopies')}</li>
            {member.role === 'full' && v.app.config.calendar && <li>{t('calendarNote')}</li>}
          </ul>
        ) : (
          <p>{t('removePending')}</p>
        )}
        {missing > 0 && (
          <Banner
            tone="warn"
            action={
              !busy && <Button onClick={() => p.close(true)}>{tSharing('giveAccess')}</Button>
            }
          >
            <p>{t('removeMissing', { name, n: missing })}</p>
          </Banner>
        )}
        {member.legacy && <p>{t('removeLegacy')}</p>}
        {owned.length > 0 && (
          <div>
            <p>{t('owned', { name, n: owned.length })}</p>
            <ul class={styles.facts}>
              {owned.slice(0, SHOWN).map(([id, title]) => (
                <li key={id}>{title}</li>
              ))}
              {owned.length > SHOWN && <li>{t('ownedMore', { n: owned.length - SHOWN })}</li>}
            </ul>
          </div>
        )}
        {failure && (
          <Banner
            tone="danger"
            action={
              failure.isDenied &&
              !failure.isFromAround && (
                <a class={buttonClass()} href={manageUrl(v)} target="_blank" rel="noreferrer">
                  <Icon name="external" />
                  {t('openDrive')}
                </a>
              )
            }
          >
            {failure.isFromAround ? (
              <FromAround vault={v} />
            ) : (
              <p>{failure.isDenied ? t('removeDenied') : failure.text}</p>
            )}
          </Banner>
        )}
      </div>
    </Dialog>
  );
}

/** The open links that somebody has made: those that end with them, and those out of reach. */
function linksOf(v: OpenVault, memberId: string): { end: number; stay: number } {
  const theirs = openLinks(v).filter(([, { createdBy }]) => createdBy === memberId);
  const end = theirs.filter(([, { copyFileId }]) => v.model.item(copyFileId)).length;
  return { end, stay: theirs.length - end };
}

const namesOf = ({ model }: OpenVault, ids: readonly string[]) =>
  ids.map((id) => [id, model.item(id)?.name ?? id] as const);
