import { signal } from '@preact/signals';
import { progress } from '../../gmail/progress.ts';
import type { Progress } from '../../gmail/progress.ts';
import { accountsOf, periodOf } from '../../gmail/rules.ts';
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

/** What somebody has begun on the card, which stays until that is done. */
export const begun = /* @__PURE__ */ signal<{ vaultId: string; email: string } | null>(null);

/** The accounts that nothing is imported from until somebody clicks. */
export function dueAccounts({ app, id }: OpenVault): GmailAccount[] {
  return accountsOf(prefsOf(app).value.value, id).filter(({ email, run, settings }) => {
    if (gmailToken(app, email) !== null) return false;
    const isDone = run?.version === settings.version && run.stopped === null && run.left === 0;
    if (!isDone) return true;
    const doneAt = Date.parse(run.at);
    const { before } = periodOf(settings, app.clock.now());
    // Mail that arrives now is not of that time any more.
    if (before !== null && doneAt >= before) return false;
    return app.clock.now() - doneAt > FRESH_MS;
  });
}

/** An import would wait without a word while the session has ended, and the shell asks to reconnect. */
export const canImport = ({ app, editable }: OpenVault): boolean =>
  editable.value && app.auth.state.value.status === 'active';

/** What this tab is importing into this household. */
export const importingInto = ({ id }: OpenVault): Progress | null =>
  progress.value?.vaultId === id ? progress.value : null;

export const isDue = (vault: OpenVault): boolean =>
  begun.value?.vaultId === vault.id ||
  importingInto(vault) !== null ||
  (canImport(vault) && !putAway.value.includes(vault.id) && dueAccounts(vault).length > 0);
