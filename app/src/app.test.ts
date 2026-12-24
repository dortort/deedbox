import { afterEach, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';
import type { AppDeps } from './app.ts';
import { readConfig } from './config.ts';
import { createAuth } from './google/auth.ts';
import { createHttp } from './google/http.ts';
import { createJobs } from './jobs/runner.ts';
import { createPrivateStore } from './vault/privateStore.ts';
import type { OpenVault } from './vault/open.ts';

vi.mock('./google/auth.ts');
vi.mock('./google/drive.ts');
vi.mock('./google/http.ts');
vi.mock('./jobs/runner.ts');
vi.mock('./vault/privateStore.ts');

afterEach(() => vi.resetAllMocks());

const deps = {
  config: readConfig({}),
  account: null,
  jobs: [],
  picker: () => ({ pick: async () => [] }),
} as unknown as AppDeps;

it('runs jobs only while a vault is open', () => {
  const runs = [1, 2].map(() => ({ stop: vi.fn(), request: vi.fn(), state: vi.fn() }));
  for (const run of runs) vi.mocked(createJobs).mockReturnValueOnce(run as never);
  const app = createApp(deps);
  expect(app.jobs.value).toBeNull();

  const first = { id: 'first' } as OpenVault;
  app.vault.value = first;
  expect(createJobs).toHaveBeenLastCalledWith(first, deps.jobs);
  expect(app.jobs.value).toBe(runs[0]);

  app.vault.value = { id: 'second' } as OpenVault;
  expect(runs[0]?.stop).toHaveBeenCalledOnce();
  expect(app.jobs.value).toBe(runs[1]);

  app.vault.value = null;
  expect(runs[1]?.stop).toHaveBeenCalledOnce();
  expect(app.jobs.value).toBeNull();
});

it('joins the clients that need each other', async () => {
  const auth = { token: vi.fn(async () => 'token'), invalidate: vi.fn() };
  const removeAll = vi.fn(async () => {});
  vi.mocked(createAuth).mockReturnValue(auth as never);
  vi.mocked(createPrivateStore).mockReturnValue({ removeAll } as never);
  const picker = vi.fn<AppDeps['picker']>(() => ({ pick: async () => [] }));
  const app = createApp({ ...deps, picker });

  const httpDeps = vi.mocked(createHttp).mock.calls[0]?.[0];
  expect(await httpDeps?.token()).toBe('token');
  httpDeps?.invalidate('token');
  expect(auth.invalidate).toHaveBeenCalledWith('token');

  const pickerDeps = picker.mock.calls[0]?.[0];
  expect(await pickerDeps?.token()).toBe('token');
  expect(app.upload.auth).toBe(auth);

  const authDeps = vi.mocked(createAuth).mock.calls[0]?.[0];
  await authDeps?.removeAppData();
  expect(removeAll).toHaveBeenCalledOnce();
});
