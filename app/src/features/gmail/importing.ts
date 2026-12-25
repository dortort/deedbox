import { useState } from 'preact/hooks';
import type { App } from '../../app.ts';
import { AccountMismatch, SignInError } from '../../core/errors.ts';
import { importMail } from '../../gmail/import.ts';
import { t } from '../../gmail/strings.ts';
import { connectGmail, gmailToken } from '../../google/gmailSessions.ts';
import { GoogleError } from '../../google/http.ts';
import { attempt } from '../../shell/attempt.ts';
import { explainSignIn } from '../../shell/google.ts';
import type { OpenVault } from '../../vault/open.ts';

export const rulesDialog = () => import('./RulesDialog.tsx');

/** Goes on when the person leaves the screen, until the household is closed. */
export async function startImport(v: OpenVault, email: string): Promise<void> {
  const closed = new AbortController();
  const unwatch = v.app.vault.subscribe((open) => {
    if (open !== v) closed.abort();
  });
  const run = async () => {
    try {
      await importMail(v, closed.signal, email);
    } catch (error) {
      if (!closed.signal.aborted && !v.app.auth.session().aborted) throw error;
    } finally {
      unwatch();
    }
  };
  await attempt(run, t('stoppedFailed'));
}

function explain(error: unknown, email: string | undefined): string {
  if (error instanceof SignInError && error.kind === 'scope-missing') return t('scopeMissing');
  if (error instanceof AccountMismatch) return t('wrongAccount', { email: email ?? '' });
  const isRefused = error instanceof GoogleError && ['policy', 'scope'].includes(error.kind);
  return isRefused ? t('notConfigured') : explainSignIn(error);
}

/** Opens a mailbox from a click, and says what went wrong with the last one. */
export function useConnect(app: App) {
  const [state, setState] = useState<{ busy: boolean; problem: string | null }>({
    busy: false,
    problem: null,
  });
  /** Gives the address, or null after a failure. */
  const connect = async (email?: string): Promise<string | null> => {
    setState({ busy: true, problem: null });
    try {
      // Without an await before it, or the browser would block Google's window.
      const address =
        email !== undefined && gmailToken(app, email) !== null
          ? email
          : await connectGmail(app, email);
      setState({ busy: false, problem: null });
      return address;
    } catch (error) {
      console.warn(error);
      setState({ busy: false, problem: explain(error, email) });
      return null;
    }
  };
  return { ...state, connect };
}
