import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { useApp } from '../app.ts';
import type { Account } from '../google/auth.ts';
import { Banner } from '../ui/Banner.tsx';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { explainSignIn, googleLibrary, loadGoogle } from './google.ts';
import { ScreenMark } from './Screen.tsx';
import { t } from './strings.ts';
import styles from './SignIn.module.css';

/** Google's rules ask for this list on the same screen as the button that opens the consent window. */
function Disclosure(): VNode {
  const wholeDrive = useApp().config.has('drive');
  const items = [
    wholeDrive
      ? [t('fileAccessFull'), t('fileAccessFullWhy')]
      : [t('fileAccess'), t('fileAccessWhy')],
    [t('privateData'), t('privateDataWhy')],
    [t('addsMenu'), t('addsMenuWhy')],
  ];
  return (
    <section class={styles.disclosure} aria-labelledby="permissions">
      <h2 id="permissions">{t('permissionsTitle')}</h2>
      <ul>
        {items.map(([what, why]) => (
          <li key={what}>
            <Icon name="check" />
            <span>
              <strong>{what}</strong>
              <br />
              {why}
            </span>
          </li>
        ))}
      </ul>
      <a href="/privacy/" target="_blank" rel="noopener">
        {t('privacy')}
      </a>
    </section>
  );
}

/** `account` is who used this device last, when their household is not cached here. */
export function SignIn(p: {
  account: Account | null;
  /** For a first sign-in that came from a link: what it is for, and with which address. */
  invited?: { title: string; intro: string; email: string | undefined };
}): VNode {
  const { account, invited } = p;
  const { auth } = useApp();
  const [waiting, setWaiting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const library = googleLibrary.value;
  const [title, intro] = account
    ? [t('welcomeBack', { name: account.name }), t('welcomeBackHelp')]
    : [invited?.title ?? t('signInTitle'), invited?.intro ?? t('signInIntro')];

  // The window must open straight from the click, so nothing may be awaited before `ask`.
  const connect = (ask: () => Promise<unknown>) => {
    setProblem(null);
    setWaiting(true);
    ask()
      .catch((error: unknown) => setProblem(explainSignIn(error, account?.email)))
      .finally(() => setWaiting(false));
  };

  return (
    <>
      <h1>{title}</h1>
      <p class={styles.intro}>{intro}</p>
      <Disclosure />
      {library === 'failed' && (
        <Banner
          tone="warn"
          action={
            <Button variant="quiet" onClick={() => void loadGoogle()}>
              {t('tryAgain')}
            </Button>
          }
        >
          {t('googleUnreachable')}
        </Banner>
      )}
      {problem && <Banner tone="danger">{problem}</Banner>}
      <div class={styles.buttons}>
        <Button
          variant="primary"
          busy={waiting || library === 'loading'}
          disabled={library === 'failed'}
          onClick={() => connect(() => (account ? auth.renew() : auth.signIn(invited?.email)))}
        >
          {waiting ? t('signingIn') : account ? t('reconnect') : t('continueWithGoogle')}
        </Button>
        {account && !waiting && (
          <Button
            variant="quiet"
            disabled={library !== 'ready'}
            onClick={() => connect(() => auth.signIn())}
          >
            {t('useOtherAccount')}
          </Button>
        )}
      </div>
      <ScreenMark id="sign-in" title={title} />
    </>
  );
}
