import { signal } from '@preact/signals';
import type { Signal } from '@preact/signals';
import type { App } from '../app.ts';
import { AccountMismatch, SignInError } from '../core/errors.ts';
import { requestToken } from './gis.ts';
import type { Gis } from './gis.ts';
import { createGmail } from './gmail.ts';

const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

interface Session {
  token: string;
  expiresAt: number;
}

type Client = Pick<App, 'auth' | 'clock' | 'http'>;

/** By address. In memory only, as every token, so a reload needs another click. */
const open = new WeakMap<Client['auth'], Signal<ReadonlyMap<string, Session>>>();

function sessionsOf({ auth }: Pick<App, 'auth'>): Signal<ReadonlyMap<string, Session>> {
  let sessions = open.get(auth);
  if (!sessions) open.set(auth, (sessions = signal(new Map())));
  return sessions;
}

/** Null when a click has to open Google's window first. */
export function gmailToken(app: Pick<App, 'auth' | 'clock'>, email: string): string | null {
  const session = sessionsOf(app).value.get(email);
  return session && app.clock.now() < session.expiresAt ? session.token : null;
}

export function endGmailSession(app: Pick<App, 'auth'>, email: string): void {
  const sessions = sessionsOf(app);
  sessions.value = new Map([...sessions.peek()].filter(([other]) => other !== email));
}

/**
 * Asks for the mailbox of one account and gives its address. Call it straight from a click. The
 * token has nothing to do with the one for Drive, which may belong to somebody else.
 */
export async function connectGmail(
  app: Client,
  hint?: string,
  ask: Gis['requestToken'] = requestToken,
): Promise<string> {
  const { auth, clock, http } = app;
  const person = auth.session();
  const asked = hint === undefined ? { prompt: 'select_account' as const } : { hint };
  const result = await ask({ prompt: '', ...asked, scope: SCOPE, only: true });
  if (!result.scopes.includes(SCOPE)) throw new SignInError('scope-missing');
  const { token, expiresIn } = result;
  const email = await createGmail({ http, token, signal: person }).address();
  person.throwIfAborted();
  if (hint !== undefined && email !== hint) throw new AccountMismatch();
  const sessions = sessionsOf(app);
  const expiresAt = clock.now() + expiresIn * 1000;
  sessions.value = new Map([...sessions.peek(), [email, { token, expiresAt }]]);
  person.addEventListener('abort', () => endGmailSession(app, email), { once: true });
  return email;
}
