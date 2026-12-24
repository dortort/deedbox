import type { VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../app.ts';
import { panelsFor } from '../features.ts';
import { fence } from '../sync/migrate.ts';
import { Banner } from '../ui/Banner.tsx';
import { Button } from '../ui/Button.tsx';
import { explainSignIn, googleLibrary, loadGoogle } from './google.ts';
import { Lazy } from './Lazy.tsx';
import { t } from './strings.ts';
import { applyUpdate, updateReady } from './updates.ts';
import styles from './Banners.module.css';

const WARN_BEFORE = 5 * 60_000;

/** Google ends a session after an hour, and only a click may start the next one. */
function SessionBanner(): VNode | null {
  const { auth, clock } = useApp();
  const state = auth.state.value;
  const expiresAt = state.status === 'active' ? state.expiresAt : null;
  const [soon, setSoon] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    setSoon(false);
    if (expiresAt === null) return;
    setProblem(null);
    const stopped = new AbortController();
    const left = Math.max(0, expiresAt - WARN_BEFORE - clock.now());
    clock.sleep(left, stopped.signal).then(
      () => setSoon(true),
      () => {},
    );
    return () => stopped.abort();
  }, [expiresAt, clock]);

  if (state.status === 'signed-out' || (state.status === 'active' && !soon)) return null;
  const expired = state.status === 'expired';
  const unreachable = googleLibrary.value === 'failed';

  const renew = () => {
    if (unreachable) {
      void loadGoogle();
      return;
    }
    setProblem(null);
    setWaiting(true);
    auth
      .renew()
      .catch((error: unknown) => setProblem(explainSignIn(error, state.account.email)))
      .finally(() => setWaiting(false));
  };
  const label = unreachable ? t('tryAgain') : expired ? t('reconnect') : t('keepWorking');
  return (
    <Banner
      tone={expired ? 'warn' : 'accent'}
      action={
        <Button
          variant={expired ? 'primary' : 'secondary'}
          busy={waiting || googleLibrary.value === 'loading'}
          onClick={renew}
        >
          {label}
        </Button>
      }
    >
      <p>{expired ? t('expired') : t('expiresSoon')}</p>
      {unreachable && <p>{t('googleUnreachable')}</p>}
      {problem && (
        <p role="alert">
          <strong>{problem}</strong>
        </p>
      )}
    </Banner>
  );
}

function JobsBanner(): VNode | null {
  const app = useApp();
  const jobs = app.jobs.value;
  const failed = Object.entries(jobs?.state.value ?? {})
    .filter(([, job]) => job.status === 'failed')
    .map(([id]) => id);
  // Without a connection or a token every job fails, and the other banners already say why.
  if (!jobs || failed.length === 0 || !navigator.onLine) return null;
  if (app.auth.state.value.status !== 'active') return null;
  return (
    <Banner
      tone="warn"
      action={
        <Button
          variant="quiet"
          onClick={() => {
            // A run that fails again brings the banner back.
            for (const id of failed) jobs.request(id).catch(() => {});
          }}
        >
          {t('tryAgain')}
        </Button>
      }
    >
      {t('jobsFailed')}
    </Banner>
  );
}

function ReloadBanner(p: { text: string; tone: 'accent' | 'warn' }): VNode {
  return (
    <Banner
      tone={p.tone}
      action={
        <Button
          variant="secondary"
          onClick={() => void applyUpdate(navigator.serviceWorker, () => location.reload())}
        >
          {t('reload')}
        </Button>
      }
    >
      {p.text}
    </Banner>
  );
}

export function Banners(): VNode {
  return (
    <div class={styles.banners}>
      <SessionBanner />
      {fence.value ? (
        <ReloadBanner tone="warn" text={t('newVersion')} />
      ) : (
        updateReady.value && <ReloadBanner tone="accent" text={t('updateReady')} />
      )}
      <JobsBanner />
      <FeatureBanners />
    </div>
  );
}

function FeatureBanners(): VNode {
  const props = { vault: useApp().vault.value };
  return (
    <>
      {panelsFor('banner', props).map((panel) => (
        <Lazy key={panel.id} load={panel.load} props={props} fallback={<></>} />
      ))}
    </>
  );
}

/** For somebody who is signed in but has no household open. */
export function EntranceBanners(): VNode {
  return (
    <div class={styles.banners}>
      <FeatureBanners />
    </div>
  );
}
