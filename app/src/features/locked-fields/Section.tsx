import type { VNode } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { SlotProps } from '../../feature.ts';
import { attempt } from '../../shell/attempt.ts';
import { confirm, openDialog } from '../../shell/dialogs.tsx';
import { toast } from '../../shell/toasts.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { fieldLock } from '../../vault/fieldLock.ts';
import { locksOf } from '../../vault/fieldLockState.ts';
import { turnOff, turnOnAgain } from '../../vault/fieldLockSetup.ts';
import type { OpenVault } from '../../vault/open.ts';
import { outstanding } from '../../vault/seal.ts';
import { ask } from './ask.ts';
import { makeNewKey, setUp } from './setup.ts';
import { t } from './strings.ts';
import { begin, IDLE_MINUTES, lock, mayHaveKey, work } from './work.ts';
import styles from './locked-fields.module.css';

export default function Section({ vault }: SlotProps['settings.section']): VNode | null {
  return mayHaveKey(vault) ? <Panel vault={vault} /> : null;
}

function Panel({ vault }: { vault: OpenVault }): VNode {
  const config = locksOf(vault.model.vault.value);
  const state = !config ? 'none' : config.off ? 'off' : fieldLock.value ? 'open' : 'locked';
  const ref = useRef<HTMLDivElement>(null);
  const seenRef = useRef(state);
  useEffect(() => {
    if (seenRef.current === state) return;
    seenRef.current = state;
    // The button that was pressed has gone with the state it belonged to.
    if (document.activeElement === document.body) ref.current?.focus();
  }, [state]);
  return (
    <div class={styles.stack} ref={ref} tabIndex={-1}>
      {state === 'none' && <None vault={vault} />}
      {state === 'off' && <Off vault={vault} />}
      {(state === 'open' || state === 'locked') && <On vault={vault} isOpen={state === 'open'} />}
    </div>
  );
}

function None({ vault }: { vault: OpenVault }): VNode {
  return (
    <>
      <p>{t('intro')}</p>
      <div class={styles.buttons}>
        <Button icon="lock" onClick={() => setUp(vault)}>
          {t('setUp')}
        </Button>
      </div>
    </>
  );
}

/** Values that this tab can only bring in line once it has the key. */
function Waiting(p: { vault: OpenVault; text: 'stillOpen' | 'stillSealed' }): VNode | null {
  const n = outstanding(p.vault).length;
  if (n === 0 || fieldLock.value || work.value) return null;
  return <Banner tone="warn">{t(p.text, { n })}</Banner>;
}

function Off({ vault }: { vault: OpenVault }): VNode {
  const isDone = outstanding(vault).length === 0;
  const again = async () => {
    if (!(await ask(vault))) return;
    await attempt(() =>
      begin(vault, async (_, onWritten) => {
        await turnOnAgain(vault);
        onWritten();
      }),
    );
  };
  return (
    <>
      <p>{t('isOff')}</p>
      <Waiting vault={vault} text="stillSealed" />
      <div class={styles.buttons}>
        <Button icon="lock" onClick={() => void again()}>
          {t('again')}
        </Button>
        {isDone ? (
          <Button variant="quiet" onClick={() => setUp(vault)}>
            {t('setUpAnew')}
          </Button>
        ) : (
          !fieldLock.value && <Button onClick={() => void ask(vault)}>{t('unlock')}</Button>
        )}
      </div>
    </>
  );
}

function On({ isOpen, vault }: { vault: OpenVault; isOpen: boolean }): VNode {
  const isBusy = work.value !== null;
  const off = async () => {
    if (!(await ask(vault))) return;
    const isSure = await confirm({
      title: t('offTitle'),
      body: t('offBody'),
      confirm: t('turnOff'),
      danger: true,
    });
    if (!isSure) return;
    const turning = begin(vault, async (_, onWritten) => {
      await turnOff(vault);
      onWritten();
    });
    if (await attempt(() => turning)) toast(t('turnedOff'));
  };
  return (
    <>
      <p class={styles.state} role="status">
        <Icon name="lock" />
        {isOpen ? t('isOpen', { n: IDLE_MINUTES }) : t('isLocked')}
      </p>
      <Waiting vault={vault} text="stillOpen" />
      <div class={styles.buttons}>
        {isOpen ? (
          <Button onClick={lock}>{t('lock')}</Button>
        ) : (
          <Button
            variant="primary"
            busy={work.value?.step === 'confirm'}
            onClick={() => void ask(vault)}
          >
            {t('unlock')}
          </Button>
        )}
        <Button onClick={() => void openDialog(() => import('./PassphraseDialog.tsx'), { vault })}>
          {t('changePassphrase')}
        </Button>
        <Button busy={isBusy} onClick={() => makeNewKey(vault)}>
          {t('keyTitle')}
        </Button>
        <Button busy={isBusy} onClick={() => void off()}>
          {t('turnOff')}
        </Button>
      </div>
      <p class={styles.muted}>{t('keyBody')}</p>
    </>
  );
}
