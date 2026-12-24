import type { FakeGoogle, FakeUser } from '@deedbox/fake-google';
import { readConfig } from '../src/config.ts';
import { testLocks } from '../src/core/testing.ts';
import type { TestClock } from '../src/core/testing.ts';
import { createAuth } from '../src/google/auth.ts';
import { createDrive } from '../src/google/drive.ts';
import type { Gis } from '../src/google/gis.ts';
import { createHttp } from '../src/google/http.ts';
import type { Fetch } from '../src/google/http.ts';
import { fetchPut } from '../src/google/upload.ts';
import type { UploadDeps } from '../src/google/upload.ts';
import { openCache } from '../src/store/cache.ts';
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
  /** As when a content blocker stops the request while the library reports success. */
  blockRevoke?: boolean;
  removeAppData?: () => Promise<void>;
}

/** The real clients and cache of one signed-in person, against the fake. */
export async function openDevice(
  google: FakeGoogle,
  user: FakeUser,
  { clock, before, ...o }: DeviceOptions,
): Promise<Device> {
  const send: Fetch = async (input, init) => {
    init?.signal?.throwIfAborted();
    const request = new Request(input, init);
    await before?.(request);
    return google.handle(request);
  };
  const gis: Gis = {
    loadGis: async () => {},
    async requestToken({ scope }) {
      const scopes = scope.split(' ');
      return { token: google.token(user, scopes, 3600), expiresIn: 3600, scopes };
    },
    async revokeToken(token) {
      if (o.blockRevoke) return;
      const url = `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`;
      await google.handle(new Request(url, { method: 'POST' }));
    },
  };
  const cache = await openCache(o.name ?? `device-${(devices += 1)}`);
  const http = createHttp({
    fetch: send,
    clock,
    token: (signal) => auth.token(signal),
    invalidate: (token) => auth.invalidate(token),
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
  const upload = { http, auth, clock, put: fetchPut(send) };
  return {
    auth,
    cache,
    clock,
    drive: createDrive(http),
    http,
    locks: o.locks ?? testLocks(),
    upload,
  };
}
