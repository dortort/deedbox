import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { Clock } from '../app.ts';
import type { Config } from '../config.ts';
import { AccountMismatch, SignInError } from '../core/errors.ts';
import type { Cache } from '../store/cache.ts';
import type { DriveUser } from './drive.ts';
import type { Gis, TokenResult } from './gis.ts';
import { GoogleError, signedOut } from './http.ts';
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
  /** Aborted when this person signs out, in whichever tab. */
  session(): AbortSignal;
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

const SCOPE = 'https://www.googleapis.com/auth/';
const CALENDAR = `${SCOPE}calendar.app.created`;
/** The tabs of a household talk over the same channel. */
export const SIGNED_OUT = 'signed-out';
const ABOUT = 'https://www.googleapis.com/drive/v3/about';

interface Waiter {
  resolve(token: string): void;
  reject(error: unknown): void;
}

export function createAuth(d: AuthDeps): Auth {
  const { gis, http, cache, clock } = d;
  const required = [`${SCOPE}${d.config.driveScope}`, `${SCOPE}drive.appdata`];
  const base = [...required, `${SCOPE}drive.install`];
  const state = signal<AuthState>(
    d.account ? { status: 'expired', account: d.account } : { status: 'signed-out' },
  );
  const waiters = new Set<Waiter>();
  let current: TokenResult | null = null;
  let scopes: string[] = [];
  let session = new AbortController();
  const tabs = new BroadcastChannel(cache.name);
  tabs.addEventListener('message', ({ data }: MessageEvent<{ type: string }>) => {
    if (data.type === SIGNED_OUT && state.value.status !== 'signed-out') leave();
  });

  /** Must reach GIS without an await, or the browser blocks the popup. */
  function ask(extra: string[] = []): Promise<TokenResult> {
    if (state.value.status === 'signed-out') return Promise.reject(new SignInError('failed'));
    const scope = [...new Set([...base, ...extra, ...(hasCalendar() ? [CALENDAR] : [])])].join(' ');
    return gis.requestToken({ scope, prompt: '', hint: state.value.account.email });
  }

  function hasCalendar(): boolean {
    return scopes.includes(CALENDAR);
  }

  async function whoIs(token: string): Promise<Account> {
    const { user } = await http.json<{ user: DriveUser }>({
      url: ABOUT,
      query: { fields: 'user(displayName,permissionId,emailAddress,photoLink)' },
      token,
    });
    return {
      memberId: user.permissionId,
      email: user.emailAddress ?? '',
      name: user.displayName,
      photoUrl: user.photoLink ?? null,
    };
  }

  async function check(result: TokenResult): Promise<Account> {
    if (!required.every((scope) => result.scopes.includes(scope))) {
      throw new SignInError('scope-missing');
    }
    return whoIs(result.token);
  }

  function activate(result: TokenResult, account: Account): void {
    current = result;
    scopes = result.scopes;
    const expiresAt = clock.now() + result.expiresIn * 1000;
    state.value = { status: 'active', account, expiresAt };
    for (const waiter of waiters) waiter.resolve(result.token);
    waiters.clear();
    void expire(result, expiresAt);
  }

  async function expire({ token, expiresIn }: TokenResult, at: number): Promise<void> {
    await clock.sleep(expiresIn * 1000);
    if (clock.now() >= at) invalidate(token);
  }

  async function adopt(result: TokenResult): Promise<void> {
    const account = await check(result);
    const before = state.value;
    if (before.status === 'signed-out') throw new SignInError('cancelled');
    if (account.memberId !== before.account.memberId) throw new AccountMismatch();
    activate(result, account);
  }

  function invalidate(token: string): void {
    if (current?.token !== token) return;
    current = null;
    if (state.value.status === 'active') {
      state.value = { status: 'expired', account: state.value.account };
    }
  }

  function usable(): string | null {
    const now = state.value;
    if (!current || now.status !== 'active') return null;
    if (clock.now() < now.expiresAt) return current.token;
    invalidate(current.token);
    return null;
  }

  /** Requests wait for a new sign-in once the token dies, and nobody will sign in to an app they are leaving. */
  function expiry(): Promise<false> {
    return new Promise((resolve) => {
      const stop = state.subscribe(({ status }) => {
        if (status === 'active') return;
        resolve(false);
        queueMicrotask(() => stop());
      });
    });
  }

  function leave(): void {
    current = null;
    scopes = [];
    session.abort(signedOut());
    session = new AbortController();
    for (const waiter of waiters) waiter.reject(signedOut());
    waiters.clear();
    state.value = { status: 'signed-out' };
  }

  async function forget(): Promise<void> {
    leave();
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a BroadcastChannel has none
    tabs.postMessage({ type: SIGNED_OUT });
    await cache.wipe();
  }

  /** The library reports success even when its request was blocked, so only a refused token counts. */
  async function isRevoked(token: string): Promise<boolean> {
    for (let tries = 1; tries <= 3; tries++) {
      try {
        await whoIs(token);
      } catch (error) {
        if (error instanceof GoogleError && error.kind === 'unauthorized') return true;
      }
      if (tries < 3) await clock.sleep(5000);
    }
    return false;
  }

  return {
    state,

    async signIn(hint) {
      const prompt = hint === undefined ? 'select_account' : '';
      const result = await gis.requestToken({
        scope: base.join(' '),
        prompt,
        ...(hint !== undefined && { hint }),
      });
      const account = await check(result);
      const last = await cache.session.get();
      const same = last?.account.memberId === account.memberId;
      if (last && !same) await forget();
      else if (state.value.status !== 'signed-out' && !same) leave();
      await cache.session.start({ account, vaultId: same ? last.vaultId : null });
      activate(result, account);
      return account;
    },

    async renew() {
      await adopt(await ask());
    },

    async requestScope() {
      try {
        const result = await ask([CALENDAR]);
        await adopt(result);
      } catch (error) {
        if (error instanceof SignInError && error.kind === 'cancelled') return false;
        throw error;
      }
      return hasCalendar();
    },

    hasScope: hasCalendar,

    async token(abort) {
      abort?.throwIfAborted();
      if (state.value.status === 'signed-out') throw signedOut();
      const token = usable();
      if (token) return token;
      return new Promise<string>((resolve, reject) => {
        const waiter = { resolve, reject };
        waiters.add(waiter);
        abort?.addEventListener('abort', () => {
          waiters.delete(waiter);
          reject(abort.reason);
        });
      });
    },

    invalidate,

    session: () => session.signal,

    signOut: forget,

    async disconnect() {
      if (!usable()) await adopt(await ask());
      const token = usable();
      if (!token) throw new SignInError('failed');
      try {
        const emptied = await Promise.race([
          d.removeAppData().then(
            () => true,
            () => false,
          ),
          expiry(),
        ]);
        await Promise.race([gis.revokeToken(token).catch(() => {}), clock.sleep(10_000)]);
        return (await isRevoked(token)) && emptied ? 'revoked' : 'unconfirmed';
      } finally {
        await forget();
      }
    },
  };
}
