import type { ComponentChildren, VNode } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useApp } from '../app.ts';
import { Spinner } from '../ui/Spinner.tsx';
import { useHouseholds } from './households.ts';
import { focusHeading } from './Screen.tsx';
import { SignIn } from './SignIn.tsx';
import { t } from './strings.ts';

/**
 * Around a screen with `needs: 'none'` that is about the person: it needs a sign-in, but no
 * household. While one is still opening it waits, so that the screen is not built twice.
 */
export function SignedIn(p: { children: ComponentChildren }): VNode {
  const app = useApp();
  const state = app.auth.state.value;
  const { kind } = useHouseholds().phase.value;
  const mustSignIn =
    state.status === 'signed-out' || (state.status === 'expired' && kind === 'looking');
  const hasSignedInRef = useRef(false);
  useLayoutEffect(() => {
    if (mustSignIn) hasSignedInRef.current = true;
    // The button that had the focus went with the sign-in, and the address is still the same.
    else if (hasSignedInRef.current && document.activeElement === document.body) {
      focusHeading(document.querySelector('main h1'));
    }
  }, [mustSignIn, kind]);
  if (app.vault.value) return <>{p.children}</>;
  if (mustSignIn) return <SignIn account={state.status === 'expired' ? state.account : null} />;
  switch (kind) {
    case 'looking':
    case 'closed':
    case 'opening':
    case 'open':
      return <Spinner label={t('opening')} />;
    case 'choose':
    case 'create':
    case 'missing':
    case 'failed':
      return <>{p.children}</>;
  }
}
