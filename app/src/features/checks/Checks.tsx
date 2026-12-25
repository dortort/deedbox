import type { VNode } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import type { App } from '../../app.ts';
import { allProbes } from '../../checks/all.ts';
import type { Probe } from '../../checks/probe.ts';
import { report } from '../../checks/report.ts';
import { createChecks, isAutomatic, personalWords } from '../../checks/runner.ts';
import { t } from '../../checks/strings.ts';
import { SignedIn } from '../../shell/SignedIn.tsx';
import { toast } from '../../shell/toasts.tsx';
import { Button } from '../../ui/Button.tsx';
import { copy } from '../../shell/clipboard.ts';
import { ProbeRow } from './ProbeRow.tsx';
import styles from './Checks.module.css';

/** Whoever came through another person's link has nothing to do with the other checks. */
function probesFor(app: App, shared: string): Probe[] {
  return allProbes.filter(({ needs = {} }) => {
    if (shared !== '') return needs.shared === true;
    if (needs.shared || (needs.calendar && !app.config.calendar)) return false;
    return !needs.vault || app.vault.value !== null;
  });
}

function List(p: { shared: string }): VNode {
  const { shared } = p;
  const app = useApp();
  const checks = useMemo(() => createChecks(app, allProbes, shared), [app, shared]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [running, setRunning] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  useEffect(() => {
    checks.load().catch((error: unknown) => {
      console.warn(error);
      setLoadFailed(true);
    });
    return () => checks.stop();
  }, [checks]);

  const probes = probesFor(app, shared);
  const state = checks.state.value;
  const rows = Object.values(state.rows);
  const cleanUpAll = () => {
    setCleaning(true);
    checks
      .cleanUpAll()
      .catch((error: unknown) => {
        console.warn(error);
        toast(t('cleanUpFailed'));
      })
      .finally(() => setCleaning(false));
  };
  const copyReport = () =>
    copy(
      report(allProbes, state, {
        version: app.config.version,
        browser: navigator.userAgent,
        at: new Date(app.clock.now()).toISOString(),
        personal: personalWords(app),
      }),
      { done: t('copied') },
    );
  return (
    <div class={styles.screen}>
      <h1>{shared === '' ? t('title') : t('sharedTitle')}</h1>
      <p>{shared === '' ? t('intro') : t('sharedIntro')}</p>
      <div class={styles.actions}>
        {probes.some(isAutomatic) && (
          <Button
            variant="primary"
            busy={running}
            onClick={() => {
              setRunning(true);
              void checks.runAll().finally(() => setRunning(false));
            }}
          >
            {t('runAll')}
          </Button>
        )}
        {rows.length > 0 && (
          <Button icon="copy" onClick={() => void copyReport()}>
            {t('copyReport')}
          </Button>
        )}
        {rows.some(({ left }) => left) && (
          <Button icon="trash" busy={cleaning} onClick={cleanUpAll}>
            {t('cleanUpAll')}
          </Button>
        )}
      </div>
      {rows.length > 0 && <p class={styles.muted}>{t('resultsNotShared')}</p>}
      {loadFailed && <p role="alert">{t('loadFailed')}</p>}
      <ul class={styles.list}>
        {probes.map((probe) => (
          <li key={probe.id}>
            <ProbeRow probe={probe} checks={checks} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Checks(p: { query: URLSearchParams }): VNode {
  return (
    <SignedIn>
      <List shared={p.query.get('shared') ?? ''} />
    </SignedIn>
  );
}
