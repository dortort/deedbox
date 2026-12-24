import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readConfig } from '../config.ts';
import { AccountMismatch, SignInError } from '../core/errors.ts';
import { settle, testClock } from '../core/testing.ts';
import type { Cache, Session } from '../store/cache.ts';
import { createAuth } from './auth.ts';
import type { Account } from './auth.ts';
import type { TokenRequest, TokenResult } from './gis.ts';
import { GoogleError } from './http.ts';
import type { GoogleRequest, Http } from './http.ts';

const S = 'https://www.googleapis.com/auth/';
const BASE = [`${S}drive.file`, `${S}drive.appdata`, `${S}drive.install`];
const CALENDAR = `${S}calendar.app.created`;
const ANN: Account = { memberId: 'ann', email: 'ann@example.com', name: 'Ann', photoUrl: null };

let clock = testClock();
beforeEach(() => {
  clock = testClock();
});

function setup(o: { account?: Account | null; session?: Session | null } = {}) {
  const people: Record<string, string> = { 'ann-1': 'ann', 'ann-2': 'ann', 'bob-1': 'bob' };
  const revoked = new Set<string>();
  const answers: (Partial<TokenResult> | Error)[] = [];
  const asked: TokenRequest[] = [];
  const gis = {
    loadGis: async () => {},
    requestToken(r: TokenRequest) {
      asked.push(r);
      const answer = answers.shift() ?? { token: 'ann-1' };
      return answer instanceof Error
        ? Promise.reject(answer)
        : Promise.resolve({ token: 'ann-1', expiresIn: 3600, scopes: BASE, ...answer });
    },
    revokeToken: vi.fn(async (token: string) => void revoked.add(token)),
  };
  const json = vi.fn(async (r: GoogleRequest) => {
    if (revoked.has(r.token ?? '')) throw new GoogleError('unauthorized', 401, '');
    const id = people[r.token ?? ''] ?? '';
    return {
      user: {
        permissionId: id,
        emailAddress: `${id}@example.com`,
        displayName: id,
        photoLink: 'p',
      },
    };
  });
  let session = o.session ?? null;
  const cache = {
    name: crypto.randomUUID(),
    session: {
      get: async () => session,
      start: vi.fn(async (s: Session) => void (session = s)),
    },
    wipe: vi.fn(async () => void (session = null)),
  };
  const removeAppData = vi.fn(async () => {});
  const auth = createAuth({
    config: readConfig({}),
    gis,
    http: { json } as unknown as Http,
    cache: cache as unknown as Cache,
    clock,
    account: o.account ?? null,
    removeAppData,
  });
  return { auth, answers, asked, gis, json, cache, removeAppData, session: () => session };
}

describe('signIn', () => {
  it('opens the popup before any await, asks for the base scopes and learns who it is', async () => {
    const { auth, asked, session } = setup();
    const done = auth.signIn();
    expect(asked).toEqual([{ scope: BASE.join(' '), prompt: 'select_account' }]);
    const account = { memberId: 'ann', email: 'ann@example.com', name: 'ann', photoUrl: 'p' };
    expect(await done).toEqual(account);
    expect(auth.state.value).toEqual({
      status: 'active',
      account,
      expiresAt: clock.now() + 3_600_000,
    });
    expect(session()).toEqual({ account, vaultId: null });
    expect(await auth.token()).toBe('ann-1');
  });

  it('skips the account list when it knows the person', async () => {
    const { auth, asked } = setup();
    await auth.signIn('ann@example.com');
    expect(asked[0]).toMatchObject({ prompt: '', hint: 'ann@example.com' });
  });

  it('keeps the cache for the same person and wipes it for another', async () => {
    const same = setup({ account: ANN, session: { account: ANN, vaultId: 'v' } });
    await same.auth.signIn();
    expect(same.cache.wipe).not.toHaveBeenCalled();
    expect(same.session()?.vaultId).toBe('v');

    const other = setup({ account: ANN, session: { account: ANN, vaultId: 'v' } });
    other.answers.push({ token: 'bob-1' });
    await other.auth.signIn();
    expect(other.cache.wipe).toHaveBeenCalledOnce();
    expect(other.session()).toMatchObject({ account: { memberId: 'bob' }, vaultId: null });
  });

  it('of another person ends everything of the one before', async () => {
    const { auth, answers, session } = setup({
      account: ANN,
      session: { account: ANN, vaultId: 'v' },
    });
    const seen: string[] = [];
    auth.state.subscribe(({ status }) => void seen.push(status));
    const [waiting, before] = [auth.token(), auth.session()];
    const refused = waiting.catch((error: unknown) => error);
    answers.push({ token: 'bob-1' });
    await auth.signIn();
    expect(await refused).toMatchObject({ reason: 'signed-out' });
    expect(before.aborted).toBe(true);
    expect(auth.session().aborted).toBe(false);
    expect(await auth.token()).toBe('bob-1');
    // Whatever belongs to the first is closed before the second is there.
    expect(seen).toEqual(['expired', 'signed-out', 'active']);
    expect(session()?.account.memberId).toBe('bob');
  });

  it.each(['drive.file', 'drive.appdata'])('refuses a grant without %s', async (missing) => {
    const { auth, answers, session } = setup();
    answers.push({ scopes: BASE.filter((scope) => scope !== S + missing) });
    await expect(auth.signIn()).rejects.toMatchObject({ kind: 'scope-missing' });
    expect(auth.state.value.status).toBe('signed-out');
    expect(session()).toBeNull();
  });

  it('works without the "Open with" scope', async () => {
    const { auth, answers } = setup();
    answers.push({ scopes: BASE.slice(0, 2) });
    await auth.signIn();
    expect(auth.state.value.status).toBe('active');
  });

  it('passes on why the popup failed', async () => {
    const { auth, answers } = setup();
    answers.push(new SignInError('popup-blocked'));
    await expect(auth.signIn()).rejects.toMatchObject({ kind: 'popup-blocked' });
  });
});

describe('expiry and renewal', () => {
  it('starts expired for the cached account, and requests wait for the renewal', async () => {
    const { auth, asked } = setup({ account: ANN });
    expect(auth.state.value).toEqual({ status: 'expired', account: ANN });
    const waiting = [auth.token(), auth.token()];
    const renewed = auth.renew();
    expect(asked[0]).toMatchObject({ prompt: '', hint: 'ann@example.com' });
    await renewed;
    expect(await Promise.all(waiting)).toEqual(['ann-1', 'ann-1']);
  });

  it('expires by the clock, also when the timer slept through it', async () => {
    const { auth } = setup();
    await auth.signIn();
    await clock.advance(3_599_000);
    expect(auth.state.value.status).toBe('active');
    await clock.advance(1000);
    expect(auth.state.value.status).toBe('expired');

    const late = setup();
    await late.auth.signIn();
    vi.spyOn(clock, 'now').mockReturnValue(clock.now() + 3_600_000);
    void late.auth.token();
    expect(late.auth.state.value.status).toBe('expired');
    vi.restoreAllMocks();
  });

  it('an early renewal outlives the timer of the first token', async () => {
    const { auth, answers } = setup();
    await auth.signIn();
    await clock.advance(3_400_000);
    answers.push({ token: 'ann-2' });
    await auth.renew();
    await clock.advance(300_000);
    expect(await auth.token()).toBe('ann-2');
  });

  it('invalidate drops only the token it names', async () => {
    const { auth } = setup();
    await auth.signIn();
    auth.invalidate('older');
    expect(auth.state.value.status).toBe('active');
    auth.invalidate('ann-1');
    expect(auth.state.value.status).toBe('expired');
  });

  it('rejects a renewal by another account and keeps waiting', async () => {
    const { auth, answers, cache } = setup({ account: ANN });
    answers.push({ token: 'bob-1' });
    await expect(auth.renew()).rejects.toBeInstanceOf(AccountMismatch);
    expect(auth.state.value).toEqual({ status: 'expired', account: ANN });
    expect(cache.wipe).not.toHaveBeenCalled();
  });

  it('an aborted request stops waiting', async () => {
    const { auth } = setup({ account: ANN });
    const abort = new AbortController();
    const waiting = auth.token(abort.signal);
    abort.abort(new Error('stop'));
    await expect(waiting).rejects.toThrow('stop');
    await expect(auth.token(abort.signal)).rejects.toThrow('stop');
  });

  it('needs somebody to renew', async () => {
    await expect(setup().auth.renew()).rejects.toMatchObject({ kind: 'failed' });
  });
});

describe('calendar scope', () => {
  it('is asked for together with the base scopes and kept through renewals', async () => {
    const { auth, answers, asked } = setup();
    await auth.signIn();
    expect(auth.hasScope('calendar')).toBe(false);
    answers.push({ token: 'ann-2', scopes: [...BASE, CALENDAR] });
    expect(await auth.requestScope('calendar')).toBe(true);
    expect(asked[1]?.scope).toBe([...BASE, CALENDAR].join(' '));
    expect(auth.hasScope('calendar')).toBe(true);
    await auth.renew();
    expect(asked[2]?.scope).toContain(CALENDAR);
  });

  it('is false when unticked or cancelled', async () => {
    const { auth, answers } = setup();
    await auth.signIn();
    answers.push({}, new SignInError('cancelled'), new SignInError('popup-blocked'));
    expect(await auth.requestScope('calendar')).toBe(false);
    expect(await auth.requestScope('calendar')).toBe(false);
    await expect(auth.requestScope('calendar')).rejects.toMatchObject({ kind: 'popup-blocked' });
  });
});

it('signOut forgets the token, refuses waiting requests and wipes the cache', async () => {
  const { auth, cache } = setup({ account: ANN });
  const waiting = auth.token();
  await auth.signOut();
  await expect(waiting).rejects.toMatchObject({ kind: 'unauthorized' });
  await expect(auth.token()).rejects.toMatchObject({ kind: 'unauthorized' });
  expect(auth.state.value).toEqual({ status: 'signed-out' });
  expect(cache.wipe).toHaveBeenCalledOnce();
});

describe('disconnect', () => {
  it('empties app data, revokes, confirms with the old token and wipes', async () => {
    const { auth, removeAppData, gis, cache, json } = setup();
    await auth.signIn();
    expect(await auth.disconnect()).toBe('revoked');
    expect(removeAppData).toHaveBeenCalledOnce();
    expect(removeAppData.mock.invocationCallOrder[0]).toBeLessThan(
      gis.revokeToken.mock.invocationCallOrder[0] ?? 0,
    );
    expect(json).toHaveBeenLastCalledWith(expect.objectContaining({ token: 'ann-1' }));
    expect(cache.wipe).toHaveBeenCalledOnce();
    expect(auth.state.value.status).toBe('signed-out');
  });

  it('is unconfirmed after three checks when the revoke never arrived, and still wipes', async () => {
    const { auth, gis, cache, json } = setup();
    await auth.signIn();
    gis.revokeToken.mockImplementation(async () => {});
    json.mockClear();
    const done = auth.disconnect();
    await clock.advance(10_000);
    expect(await done).toBe('unconfirmed');
    expect(json).toHaveBeenCalledTimes(3);
    expect(cache.wipe).toHaveBeenCalledOnce();
  });

  it('does not claim success when app data stayed behind', async () => {
    const { auth, removeAppData, gis } = setup();
    await auth.signIn();
    removeAppData.mockRejectedValue(new GoogleError('offline', 0, 'network'));
    expect(await auth.disconnect()).toBe('unconfirmed');
    expect(gis.revokeToken).toHaveBeenCalledOnce();
  });

  it('does not hang when the token dies or the library never answers', async () => {
    const { auth, removeAppData, gis, cache } = setup();
    await auth.signIn();
    removeAppData.mockReturnValue(new Promise(() => {}));
    gis.revokeToken.mockReturnValue(new Promise(() => {}));
    const done = auth.disconnect();
    await settle();
    auth.invalidate('ann-1');
    await clock.advance(20_000);
    expect(await done).toBe('unconfirmed');
    expect(cache.wipe).toHaveBeenCalledOnce();
  });

  it('asks for a token first when the old one expired; cancelling changes nothing', async () => {
    const { auth, answers, asked, cache, removeAppData } = setup({ account: ANN });
    answers.push(new SignInError('cancelled'));
    const cancelled = auth.disconnect();
    expect(asked).toHaveLength(1);
    await expect(cancelled).rejects.toMatchObject({ kind: 'cancelled' });
    expect(cache.wipe).not.toHaveBeenCalled();
    expect(await auth.disconnect()).toBe('revoked');
    expect(removeAppData).toHaveBeenCalledOnce();
  });
});
