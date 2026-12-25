import type { ComponentChildren, VNode } from 'preact';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import type { App } from '../../app.ts';
import { SwitchAccount } from '../../sharing/SwitchAccount.tsx';
import { useHouseholds } from '../../shell/households.ts';
import type { Households } from '../../shell/households.ts';
import { launch } from '../../shell/launch.ts';
import { navigate } from '../../shell/router.ts';
import { SignedIn } from '../../shell/SignedIn.tsx';
import { toast } from '../../shell/toasts.tsx';
import { Button } from '../../ui/Button.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import { openLaunched } from './opening.ts';
import type { OpenLaunch, Outcome } from './opening.ts';
import { t } from './strings.ts';
import styles from './Open.module.css';

type Problem = Exclude<Outcome['kind'], 'opened'>;

function leave(path = '/'): void {
  // First, so that this screen does not show for a moment that there is nothing to open.
  navigate(path, { replace: true });
  launch.value = null;
}

let running: { opened: OpenLaunch; memberId: string; result: Promise<Problem | null> } | null =
  null;

/** This screen comes and goes while a household opens, but the work must happen only once. */
function openOnce(
  app: App,
  households: Households,
  opened: OpenLaunch,
  memberId: string,
): Promise<Problem | null> {
  if (running?.opened === opened && running.memberId === memberId) return running.result;
  const open = async () => {
    const outcome = await openLaunched(app, households, opened);
    if (outcome.kind !== 'opened') return outcome.kind;
    if (outcome.missing > 0) toast(t('someMissing', { n: outcome.missing }));
    leave(outcome.path);
    return null;
  };
  const result = open();
  running = { opened, memberId, result };
  // Another try starts afresh.
  result.catch(() => (running = null));
  return result;
}

function Notice(p: { title: string; help: string; children?: ComponentChildren }): VNode {
  return (
    <div class={styles.screen}>
      <h1>{p.title}</h1>
      <p>{p.help}</p>
      {p.children}
      <div>
        <Button onClick={() => leave()}>{t('goHome')}</Button>
      </div>
    </div>
  );
}

function Opening(p: { opened: OpenLaunch; memberId: string; email: string }): VNode {
  const { opened, memberId, email } = p;
  const app = useApp();
  const households = useHouseholds();
  const [problem, setProblem] = useState<Problem | 'failed' | null>(null);

  const start = useCallback(async () => {
    setProblem(null);
    try {
      setProblem(await openOnce(app, households, opened, memberId));
    } catch (error) {
      console.warn(error);
      setProblem('failed');
    }
  }, [app, households, opened, memberId]);
  useEffect(() => void start(), [start]);

  switch (problem) {
    case null:
      return (
        <div class={styles.screen}>
          <h1>{t('title')}</h1>
          <Spinner label={t('opening')} />
        </div>
      );
    case 'out-of-reach':
      return (
        <Notice title={t('outOfReach')} help={t('outOfReachHelp', { email })}>
          {/* Google knows people by this ID too, so it can suggest the account from Drive. */}
          <SwitchAccount hint={opened.userId} />
        </Notice>
      );
    case 'not-ours':
      return <Notice title={t('notOurs')} help={t('notOursHelp')} />;
    case 'not-joined':
      return <Notice title={t('notJoined')} help={t('notJoinedHelp')} />;
    case 'failed':
      return (
        <Notice title={t('openFailed')} help={t('openFailedHelp')}>
          <div>
            <Button variant="primary" onClick={() => void start()}>
              {t('tryAgain')}
            </Button>
          </div>
        </Notice>
      );
  }
}

export default function Open(): VNode {
  const state = useApp().auth.state.value;
  const opened = launch.value;
  if (opened?.action !== 'open') {
    return <Notice title={t('nothingToOpen')} help={t('nothingToOpenHelp')} />;
  }
  return (
    <SignedIn>
      {state.status !== 'signed-out' && (
        <Opening opened={opened} memberId={state.account.memberId} email={state.account.email} />
      )}
    </SignedIn>
  );
}
