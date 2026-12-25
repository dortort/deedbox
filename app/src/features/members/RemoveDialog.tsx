import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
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
  close: (result: null) => void;
}): VNode {
  const { vault: v, memberId } = p;
  const [member] = useState(p.member);
  const [owned] = useState(() => namesOf(v, ownedBy(v, memberId)));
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
      setFailure(failureOf(error, t('removeFailed')));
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
            <li>{t('removeCopies')}</li>
            {member.role === 'full' && v.app.config.calendar && <li>{t('calendarNote')}</li>}
          </ul>
        ) : (
          <p>{t('removePending')}</p>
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
              failure.isDenied && (
                <a class={buttonClass()} href={manageUrl(v)} target="_blank" rel="noreferrer">
                  <Icon name="external" />
                  {t('openDrive')}
                </a>
              )
            }
          >
            <p>{failure.isDenied ? t('removeDenied') : failure.text}</p>
          </Banner>
        )}
      </div>
    </Dialog>
  );
}

const namesOf = ({ model }: OpenVault, ids: readonly string[]) =>
  ids.map((id) => [id, model.item(id)?.name ?? id] as const);
