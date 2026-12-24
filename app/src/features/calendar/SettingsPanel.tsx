import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { SlotProps } from '../../feature.ts';
import { formatInstant } from '../../i18n/format.ts';
import { allowCalendar, calendarName, setOffer } from '../../reminders/calendar.ts';
import { calendarOf } from '../../reminders/calendar/state.ts';
import { t } from '../../reminders/calendar/strings.ts';
import { attempt } from '../../shell/attempt.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { explainSignIn } from '../../shell/google.ts';
import { householdName } from '../../shell/households.ts';
import { toast } from '../../shell/toasts.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { prefsOf } from '../../vault/privateStore.ts';
import { TurnOn } from './TurnOn.tsx';
import styles from './calendar.module.css';

const GOOGLE_CALENDAR = 'https://calendar.google.com/';

/** A sign-in on another device may leave out the permission that was given on this one. */
function Allow(p: { vault: OpenVault }): VNode {
  const { app } = p.vault;
  const [problem, setProblem] = useState<string | null>(null);
  const allow = async () => {
    setProblem(null);
    try {
      if (!(await allowCalendar(app))) {
        setProblem(t('notWanted'));
        return;
      }
      app.jobs
        .peek()
        ?.request('calendar')
        .catch(() => {});
    } catch (error) {
      setProblem(explainSignIn(error));
    }
  };
  return (
    <div class={styles.section}>
      <p>{t('allowNeeded')}</p>
      {problem && <p role="alert">{problem}</p>}
      <Button variant="primary" onClick={() => void allow()}>
        {t('allow')}
      </Button>
    </div>
  );
}

function LastRun(p: { vault: OpenVault }): VNode | null {
  const job = p.vault.app.jobs.value?.state.value['calendar'];
  if (!job) return null;
  const { status, lastRun } = job;
  const text =
    status === 'running'
      ? t('updating')
      : status === 'failed'
        ? t('failed')
        : lastRun && t('lastRun', { time: formatInstant(lastRun) });
  return (
    <p role="status" class={styles.muted}>
      {text}
    </p>
  );
}

function On(p: { vault: OpenVault; calendar: string; onTurnedOff: () => void }): VNode {
  const { vault, calendar } = p;
  const { app } = vault;
  // The permission comes and goes with the session.
  const isAllowed = app.auth.state.value.status !== 'active' || app.auth.hasScope('calendar');
  const turnOff = async () => {
    const isOff = await openDialog(() => import('./DeleteDialog.tsx'), {
      app,
      vaultId: vault.id,
      calendar,
    });
    if (!isOff) return;
    p.onTurnedOff();
    toast(t('turnedOff'));
    // Somebody who has just said no is not asked on Home again.
    await attempt(() => setOffer(app, vault.id, 'hidden'));
  };
  return (
    <div class={styles.section}>
      <p>{t('on', { calendar })}</p>
      {isAllowed ? <LastRun vault={vault} /> : <Allow vault={vault} />}
      <ul class={styles.facts}>
        <li>{t('disclosureMail')}</li>
        <li>{t('onHelp')}</li>
        <li>{t('disclosureData')}</li>
      </ul>
      <div class={styles.buttons}>
        <a class={buttonClass()} href={GOOGLE_CALENDAR} target="_blank" rel="noreferrer">
          {t('openCalendar')}
          <Icon name="external" />
        </a>
        <Button disabled={!vault.editable.value} onClick={() => void turnOff()}>
          {t('turnOff')}
        </Button>
      </div>
    </div>
  );
}

export default function SettingsPanel(p: SlotProps['settings.section']): VNode | null {
  const { vault } = p;
  const [isLoaded, setLoaded] = useState(false);
  const app = vault?.app;
  useEffect(() => {
    if (!app) return;
    // Another device may have turned it on or off.
    prefsOf(app)
      .load()
      .catch((error: unknown) => console.warn(error))
      .finally(() => setLoaded(true));
  }, [app]);
  const ref = useRef<HTMLDivElement>(null);
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    // The button that was used has gone.
    if (changes > 0) ref.current?.querySelector('button')?.focus();
  }, [changes]);
  if (!vault) return null;
  const prefs = prefsOf(vault.app).value.value;
  if (!prefs && !isLoaded) return <Spinner label={t('title')} />;
  const onChanged = () => setChanges((n) => n + 1);
  return (
    <div ref={ref}>
      {calendarOf(prefs, vault.id) === null ? (
        <TurnOn vault={vault} onTurnedOn={onChanged} />
      ) : (
        <On vault={vault} calendar={calendarName(householdName(vault))} onTurnedOff={onChanged} />
      )}
    </div>
  );
}
