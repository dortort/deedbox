import { effect, signal, untracked } from '@preact/signals';
import type { ReadonlySignal, Signal } from '@preact/signals';
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { Config } from './config.ts';
import type { Locks } from './core/locks.ts';
import type { JobDef } from './feature.ts';
import { createAuth } from './google/auth.ts';
import type { Account, Auth } from './google/auth.ts';
import { createDrive } from './google/drive.ts';
import type { Drive } from './google/drive.ts';
import type { Gis } from './google/gis.ts';
import { createHttp } from './google/http.ts';
import type { Fetch, Http } from './google/http.ts';
import type { Picker, PickerDeps } from './google/picker.ts';
import type { Put, UploadDeps } from './google/upload.ts';
import { createJobs } from './jobs/runner.ts';
import type { Jobs } from './jobs/runner.ts';
import type { Cache } from './store/cache.ts';
import type { OpenVault } from './vault/open.ts';
import { createPrivateStore } from './vault/privateStore.ts';
import type { PrivateStore } from './vault/privateStore.ts';

export type { Locks };

export interface App {
  config: Config;
  auth: Auth;
  http: Http;
  drive: Drive;
  upload: UploadDeps;
  picker: Picker;
  cache: Cache;
  private: PrivateStore;
  vault: Signal<OpenVault | null>;
  jobs: ReadonlySignal<Jobs | null>;
  clock: Clock;
  locks: Locks;
}

export interface Clock {
  now(): number;
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  random(): number;
}

export interface AppDeps {
  config: Config;
  clock: Clock;
  locks: Locks;
  cache: Cache;
  fetch: Fetch;
  put: Put;
  gis: Gis;
  picker: (d: PickerDeps) => Picker;
  /** From the cached session. */
  account: Account | null;
  jobs: JobDef[];
}

export function createApp(deps: AppDeps): App {
  const { config, clock, locks, cache } = deps;
  const http = createHttp({
    fetch: deps.fetch,
    clock,
    token: (abort) => auth.token(abort),
    invalidate: (token) => auth.invalidate(token),
    session: () => auth.session(),
  });
  const auth: Auth = createAuth({
    config,
    gis: deps.gis,
    http,
    cache,
    clock,
    account: deps.account,
    removeAppData: () => privateStore.removeAll(),
  });
  const drive = createDrive(http);
  const privateStore = createPrivateStore({ auth, cache, clock, drive, http, locks });
  const vault = signal<OpenVault | null>(null);
  const jobs = signal<Jobs | null>(null);

  effect(() => {
    const open = vault.value;
    const running = open && untracked(() => createJobs(open, deps.jobs));
    jobs.value = running;
    return () => running?.stop();
  });

  return {
    config,
    auth,
    http,
    drive,
    upload: { http, auth, clock, put: deps.put },
    picker: deps.picker({ config, token: () => auth.token() }),
    cache,
    private: privateStore,
    vault,
    jobs,
    clock,
    locks,
  };
}

export const AppContext = createContext<App | null>(null);

export function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error('useApp needs an AppContext provider');
  return app;
}
