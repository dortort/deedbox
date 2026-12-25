import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { appLock } from '../../lock/appLock.ts';
import type { AppLock } from '../../lock/appLock.ts';
import { t } from '../../lock/strings.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import type { LockRecord } from '../../store/cacheKey.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Select } from '../../ui/Select.tsx';
import styles from './AppLockPanel.module.css';

const MINUTES = [1, 5, 15, 30, 60];

export default function AppLockPanel(): VNode | null {
  const lock = appLock.value;
  if (!lock) return null;
  return <Panel lock={lock} />;
}

function Panel({ lock }: { lock: AppLock }): VNode {
  const { auth } = useApp();
  const record = lock.record.value;
  const [available, setAvailable] = useState<boolean | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const isOn = record !== null;
  const [shown, setShown] = useState(isOn);
  const [hasChanged, setHasChanged] = useState(false);
  if (shown !== isOn) {
    setShown(isOn);
    setHasChanged(true);
  }

  useEffect(() => {
    void lock.passkeys.available().then(setAvailable);
  }, [lock]);
  useEffect(() => {
    // The button that did it is gone.
    if (hasChanged && document.activeElement === document.body) {
      panelRef.current?.querySelector<HTMLElement>('[data-state]')?.focus();
    }
  }, [isOn, hasChanged]);

  const turnOn = async () => {
    const state = auth.state.peek();
    if (state.status === 'signed-out') return;
    const { account } = state;
    await openDialog(() => import('./TurnOnDialog.tsx'), { lock, account });
  };

  return (
    <div ref={panelRef} class={styles.panel}>
      {record ? (
        <On lock={lock} record={record} />
      ) : (
        <>
          {hasChanged && (
            <p data-state tabIndex={-1} class={styles.on}>
              {t('turnedOff')}
            </p>
          )}
          <p>{t('offIntro')}</p>
          <p class={styles.muted}>{t(available === false ? 'unavailable' : 'offNow')}</p>
          {available && (
            <Button icon="lock" onClick={() => void turnOn()}>
              {t('turnOn')}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function On({ lock, record }: { lock: AppLock; record: LockRecord }): VNode {
  const { minutes, away } = record;
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);

  const turnOff = async () => {
    setFailed(false);
    setAsking(true);
    try {
      await lock.turnOff();
    } catch (error) {
      console.warn(error);
      setFailed(true);
      setAsking(false);
    }
  };

  return (
    <>
      <p data-state tabIndex={-1} class={styles.on}>
        <Icon name="check" />
        {t('on')}
      </p>
      <p>{t(record.kind === 'key' ? 'onKey' : 'onScreen')}</p>
      <Select
        label={t('minutes')}
        required
        value={String(minutes)}
        options={MINUTES.map((n) => ({ value: String(n), label: t('minutesOption', { n }) }))}
        onChange={(value) => void lock.change({ minutes: Number(value), away })}
      />
      <Checkbox
        label={t('away')}
        help={t('awayHelp')}
        checked={away}
        onChange={(checked) => void lock.change({ minutes, away: checked })}
      />
      <div class={styles.buttons}>
        <Button icon="lock" onClick={() => lock.lock()}>
          {t('lockNow')}
        </Button>
        <Button variant="quiet" busy={asking} onClick={() => void turnOff()}>
          {asking ? t('unlocking') : t('turnOff')}
        </Button>
      </div>
      {failed && <Banner tone="danger">{t('turnOffFailed')}</Banner>}
    </>
  );
}
