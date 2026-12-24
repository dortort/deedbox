import type { ReadonlySignal } from '@preact/signals';
import type { Clock } from '../app.ts';
import type { Config } from '../config.ts';
import type { Cache } from '../store/cache.ts';
import type { Gis } from './gis.ts';
import type { Http } from './http.ts';

export type AuthState =
  | { status: 'signed-out' }
  | { status: 'expired'; account: Account }
  | { status: 'active'; account: Account; expiresAt: number };

export interface Account {
  memberId: string;
  email: string;
  name: string;
  photoUrl: string | null;
}

export interface Auth {
  state: ReadonlySignal<AuthState>;
  signIn(hint?: string): Promise<Account>;
  renew(): Promise<void>;
  requestScope(scope: 'calendar'): Promise<boolean>;
  hasScope(scope: 'calendar'): boolean;
  token(signal?: AbortSignal): Promise<string>;
  invalidate(token: string): void;
  signOut(): Promise<void>;
  disconnect(): Promise<'revoked' | 'unconfirmed'>;
}

export interface AuthDeps {
  config: Config;
  gis: Gis;
  http: Http;
  cache: Cache;
  clock: Clock;
  /** Who used this device last. The state starts as 'expired' for them. */
  account: Account | null;
  removeAppData(): Promise<void>;
}

export function createAuth(d: AuthDeps): Auth {
  throw new Error('not implemented');
}
