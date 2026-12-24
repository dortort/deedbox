import type { ComponentChildren, VNode } from 'preact';
import { useApp } from '../app.ts';
import { Spinner } from '../ui/Spinner.tsx';
import { useHouseholds } from './households.ts';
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
  if (app.vault.value) return <>{p.children}</>;
  if (state.status === 'signed-out') return <SignIn account={null} />;
  switch (kind) {
    case 'looking':
      if (state.status === 'expired') return <SignIn account={state.account} />;
      return <Spinner label={t('opening')} />;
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
