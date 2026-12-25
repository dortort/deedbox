import { signal } from '@preact/signals';
import { accountsOf } from '../../gmail/rules.ts';
import type { GmailAccount } from '../../gmail/rules.ts';
import { gmailToken } from '../../google/gmailSessions.ts';
import type { OpenVault } from '../../vault/open.ts';
import { prefsOf } from '../../vault/privateStore.ts';

/** About as long as Google leaves a mailbox open. */
const FRESH_MS = 60 * 60_000;

/** The Inbox belongs to people who share the whole household. */
export const isOffered = (vault: OpenVault | null): vault is OpenVault =>
  vault !== null && vault.role !== 'partial';

/** Households whose card the person has put away in this tab. */
export const putAway = /* @__PURE__ */ signal<readonly string[]>([]);

/** The accounts that nothing is imported from until somebody clicks. */
export function dueAccounts({ app, id }: OpenVault): GmailAccount[] {
  return accountsOf(prefsOf(app).value.value, id).filter(({ email, run, settings }) => {
    if (gmailToken(app, email) !== null) return false;
    const isDone = run?.version === settings.version && run.stopped === null && run.left === 0;
    return !isDone || app.clock.now() - Date.parse(run.at) > FRESH_MS;
  });
}

/** An import would wait without a word while the session has ended, and the shell asks to reconnect. */
export const canImport = ({ app, editable }: OpenVault): boolean =>
  editable.value && app.auth.state.value.status === 'active';

export const isDue = (vault: OpenVault): boolean =>
  canImport(vault) && !putAway.value.includes(vault.id) && dueAccounts(vault).length > 0;
