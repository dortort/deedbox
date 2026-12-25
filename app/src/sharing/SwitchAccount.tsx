import type { VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../app.ts';
import { explainSignIn, googleLibrary } from '../shell/google.ts';
import { useHouseholds } from '../shell/households.ts';
import { Banner } from '../ui/Banner.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from './strings.ts';
import styles from './sharing.module.css';

/** For somebody who is signed in, but not as the person that a link is for. */
export function SwitchAccount(p: {
  /** The address that is needed, if it is known. */
  email?: string | undefined;
  /** What tells Google which account to suggest. Default: the address. */
  hint?: string | undefined;
  /** Default: 'primary'. */
  variant?: 'secondary';
}): VNode {
  const { auth } = useApp();
  const households = useHouseholds();
  const [unsaved, setUnsaved] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => void households.unsaved().then(setUnsaved, () => {}), [households]);

  // The window must open straight from the click, so nothing may be awaited before `signIn`.
  const change = () => {
    setProblem(null);
    setWaiting(true);
    auth
      .signIn(p.hint ?? p.email)
      .catch((error: unknown) => setProblem(explainSignIn(error)))
      .finally(() => setWaiting(false));
  };
  return (
    <div class={styles.switch}>
      {unsaved > 0 && <Banner tone="warn">{t('switchLoses', { n: unsaved })}</Banner>}
      {problem && <Banner tone="danger">{problem}</Banner>}
      <Button
        variant={p.variant ?? 'primary'}
        busy={waiting || googleLibrary.value === 'loading'}
        disabled={googleLibrary.value === 'failed'}
        onClick={change}
      >
        {p.email ? t('signInAs', { email: p.email }) : t('signInOther')}
      </Button>
    </div>
  );
}
