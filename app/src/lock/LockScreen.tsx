import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { hasTyped } from '../core/unsaved.ts';
import { confirm, DialogHost } from '../shell/dialogs.tsx';
import { Plain } from '../shell/Plain.tsx';
import { focusHeading, ScreenMark } from '../shell/Screen.tsx';
import { Banner } from '../ui/Banner.tsx';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import type { AppLock } from './appLock.ts';
import { t } from './strings.ts';
import styles from './LockScreen.module.css';

/** Stands in place of the whole app. It knows nothing about the household or the person. */
export function LockScreen(p: { lock: AppLock; incomingCount: () => Promise<number> }): VNode {
  const { lock, incomingCount } = p;
  const state = lock.state.value;
  const [waiting, setWaiting] = useState(0);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const isFresh = state === 'locked';

  useEffect(() => {
    incomingCount().then(setWaiting, console.warn);
  }, [incomingCount]);
  useEffect(() => {
    // What had the focus is gone.
    if (!isFresh) focusHeading(headingRef.current);
  }, [isFresh]);

  const unlock = async () => {
    setFailed(false);
    setAsking(true);
    try {
      await lock.unlock();
    } catch (error) {
      console.warn(error);
      setFailed(true);
    } finally {
      setAsking(false);
    }
  };

  const startAgain = async () => {
    const isSure = await confirm({
      title: t('lostTitle'),
      body: (
        <>
          <p>{t('lostBody')}</p>
          <p>
            {t('lostUnsaved')}
            {waiting > 0 && ` ${t('lostWaiting', { n: waiting })}`}
          </p>
        </>
      ),
      confirm: t('lostConfirm'),
      danger: true,
    });
    if (isSure) await lock.forget();
  };

  const isScreen = lock.record.value?.kind === 'screen';
  return (
    <>
      <Plain>
        <div class={styles.badge}>
          <Icon name="lock" />
        </div>
        <h1 ref={headingRef}>{t('lockedTitle')}</h1>
        {state === 'closing' ? (
          <p class={styles.text}>{t('closing')}</p>
        ) : (
          <>
            <p class={styles.text}>
              {isFresh ? t(isScreen ? 'lockedScreen' : 'locked') : t('lockedAgain')}
            </p>
            {!isFresh && <Banner>{t(hasTyped.value ? 'heldTyped' : 'held')}</Banner>}
            {waiting > 0 && <Banner>{t('waiting', { n: waiting })}</Banner>}
            {failed && <Banner tone="danger">{t('unlockFailed')}</Banner>}
            <div class={styles.buttons}>
              <Button variant="primary" busy={asking} onClick={() => void unlock()}>
                {asking ? t('unlocking') : t('unlock')}
              </Button>
              {isFresh && !asking && (
                <Button variant="quiet" onClick={() => void startAgain()}>
                  {t('lost')}
                </Button>
              )}
            </div>
          </>
        )}
        <ScreenMark id="locked" title={t('lockedTitle')} />
      </Plain>
      {/* The other dialogs show what is locked. */}
      {isFresh && <DialogHost />}
    </>
  );
}
