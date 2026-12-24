import type { FakeGoogle, FakeUser } from '@deedbox/fake-google';
import { createApp } from '../src/app.ts';
import type { App } from '../src/app.ts';
import { readConfig } from '../src/config.ts';
import type { Locks } from '../src/core/locks.ts';
import { testLocks } from '../src/core/testing.ts';
import type { TestClock } from '../src/core/testing.ts';
import type { JobDef } from '../src/feature.ts';
import { createAuth } from '../src/google/auth.ts';
import { createDrive } from '../src/google/drive.ts';
import type { Gis } from '../src/google/gis.ts';
import { createHttp } from '../src/google/http.ts';
import type { Fetch } from '../src/google/http.ts';
import { fetchPut } from '../src/google/upload.ts';
import type { UploadDeps } from '../src/google/upload.ts';
import { openCache } from '../src/store/cache.ts';
import type { Cache } from '../src/store/cache.ts';
import type { SyncDeps } from '../src/sync/docs.ts';

let devices = 0;

export interface Device extends SyncDeps {
  clock: TestClock;
  upload: UploadDeps;
}

export interface DeviceOptions {
  clock: TestClock;
  /** The same name and locks make a second tab of the same browser. */
  name?: string;
  locks?: SyncDeps['locks'];
  /** Runs before each request, for example to let another person write in between. */
  before?: (r: Request) => Promise<void> | void;
  /** Runs once a request was carried out. When it throws, the answer is lost. */
  after?: (r: Request) => Promise<void> | void;
  /** As when a content blocker stops the request while the library reports success. */
  blockRevoke?: boolean;
  removeAppData?: () => Promise<void>;
  /** Who is chosen in the popup. Default: the person who opened the device. */
  account?: () => FakeUser;
  /** For `openApp` on a browser that was used before: starts without a token. */
  stayExpired?: boolean;
}

interface Browser {
  fetch: Fetch;
  gis: Gis;
  cache: Cache;
  locks: Locks;
}

async function openBrowser(
  google: FakeGoogle,
  user: FakeUser,
  { before, after, ...o }: DeviceOptions,
): Promise<Browser> {
  const carryOut = async (request: Request) => {
    await before?.(request);
    const response = await google.handle(request);
    await after?.(request);
    return response;
  };
  /** Like the one of a browser, it stops waiting when it is aborted, whatever Google does then. */
  const fetch: Fetch = (input, init) =>
    new Promise((resolve, reject) => {
      const { signal } = init ?? {};
      if (signal?.aborted) return reject(signal.reason);
      signal?.addEventListener('abort', () => reject(signal.reason));
      carryOut(new Request(input, init)).then(resolve, reject);
    });
  const gis: Gis = {
    loadGis: async () => {},
    async requestToken({ scope }) {
      const scopes = scope.split(' ');
      const chosen = o.account?.() ?? user;
      return { token: google.token(chosen, scopes, 3600), expiresIn: 3600, scopes };
    },
    async revokeToken(token) {
      if (o.blockRevoke) return;
      const url = `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`;
      await google.handle(new Request(url, { method: 'POST' }));
    },
  };
  const cache = await openCache(o.name ?? `device-${(devices += 1)}`);
  return { fetch, gis, cache, locks: o.locks ?? testLocks() };
}

/** The real clients and cache of one signed-in person, against the fake. */
export async function openDevice(
  google: FakeGoogle,
  user: FakeUser,
  o: DeviceOptions,
): Promise<Device> {
  const { clock } = o;
  const { fetch, gis, cache, locks } = await openBrowser(google, user, o);
  const http = createHttp({
    fetch,
    clock,
    token: (signal) => auth.token(signal),
    invalidate: (token) => auth.invalidate(token),
    session: () => auth.session(),
  });
  const auth: SyncDeps['auth'] = createAuth({
    config: readConfig({}),
    gis,
    http,
    cache,
    clock,
    account: null,
    removeAppData: o.removeAppData ?? (async () => {}),
  });
  await auth.signIn(user.email);
  const upload = { http, auth, clock, put: fetchPut(fetch) };
  return { auth, cache, clock, drive: createDrive(http), http, locks, upload };
}

/** The whole app of one signed-in person, without its screens. */
export async function openApp(
  google: FakeGoogle,
  user: FakeUser,
  o: Omit<DeviceOptions, 'removeAppData'> & { jobs?: JobDef[] },
): Promise<App> {
  const browser = await openBrowser(google, user, o);
  const session = await browser.cache.session.get();
  const app = createApp({
    ...browser,
    config: readConfig({}),
    clock: o.clock,
    put: fetchPut(browser.fetch),
    picker: () => ({ pick: async () => [] }),
    account: session?.account ?? null,
    jobs: o.jobs ?? [],
  });
  if (!o.stayExpired) await app.auth.signIn(user.email);
  return app;
}
