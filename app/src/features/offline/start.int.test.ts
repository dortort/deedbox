import { signal } from '@preact/signals';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { settle } from '../../core/testing.ts';
import { seedVault } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import type { FakeUser } from '@deedbox/fake-google';
import type { Jobs, JobState } from '../../jobs/runner.ts';
import { onDevice } from '../../offline/copies.ts';
import type { OpenVault } from '../../vault/open.ts';
import { createPage } from '../../vault/ops/pages.ts';
import type { App } from '../../app.ts';
import feature from './feature.ts';
import { askToKeep, catchUp, followCopies } from './start.ts';

let w: World;
let ann: FakeUser;
let v: OpenVault;
let app: App;

const click = (page: EventTarget) => page.dispatchEvent(new Event('click'));

beforeEach(async () => {
  w = world();
  ann = w.person('ann');
  v = await w.open(ann, await seedVault(w.google, ann, { name: 'Home' }));
  app = v.app;
});

describe('askToKeep', () => {
  const storage = (persisted = false) => ({
    persisted: vi.fn(async () => persisted),
    persist: vi.fn(async () => true),
  });
  const start = (kept: ReturnType<typeof storage>) => {
    const page = new EventTarget();
    return { page, stop: askToKeep(app, page, kept as unknown as StorageManager) };
  };

  it('asks once, from the first click after something was saved', async () => {
    const kept = storage();
    const { page } = start(kept);
    click(page);
    app.vault.value = v;
    click(page);
    expect(kept.persisted).not.toHaveBeenCalled();
    await createPage(v, { type: 'family.person', title: 'Ann' });
    expect(kept.persist).not.toHaveBeenCalled();
    click(page);
    click(page);
    await settle();
    expect(kept.persist).toHaveBeenCalledOnce();
  });

  it('does not ask when the browser has agreed before, or after it was stopped', async () => {
    app.vault.value = v;
    await createPage(v, { type: 'family.person', title: 'Ann' });
    const agreed = storage(true);
    click(start(agreed).page);
    await settle();
    expect(agreed.persisted).toHaveBeenCalledOnce();
    expect(agreed.persist).not.toHaveBeenCalled();
    const kept = storage();
    const { page, stop } = start(kept);
    stop();
    click(page);
    await settle();
    expect(kept.persisted).not.toHaveBeenCalled();
    expect(() => askToKeep(app, page, undefined)()).not.toThrow();
  });
});

describe('with the job', () => {
  const lastRun = '2027-01-01T00:00:00.000Z';
  const running = () => {
    const state = signal<Record<string, JobState>>({ offline: { status: 'idle', lastRun: null } });
    const request = vi.fn(async () => {});
    const jobs: Jobs = { state, request, stop: () => {} };
    return { state, request, app: { ...app, vault: signal(v), jobs: signal(jobs) } as App };
  };

  it('catches up when the connection is back, and keeps the screens', async () => {
    const job = running();
    const postMessage = vi.fn();
    const ready = Promise.resolve({ active: { postMessage } });
    const stop = catchUp(job.app, { ready } as unknown as ServiceWorkerContainer);
    await settle();
    expect(postMessage).toHaveBeenCalledWith({ type: 'keep' });
    expect(job.request).not.toHaveBeenCalled();

    w.google.fail((r) => r.url.includes('/changes'), 'network');
    await v.feed.poll();
    expect(job.request).not.toHaveBeenCalled();
    await v.feed.poll();
    expect(job.request).toHaveBeenCalledExactlyOnceWith('offline');
    stop();
  });

  it('learns of the copies that another tab has made', async () => {
    const job = running();
    const stop = followCopies(job.app);
    const meta = { vaultId: v.id, md5: 'x', size: 1, usedAt: lastRun, critical: true };
    await app.cache.sealBlob('passport', new Blob(['x']), meta);
    expect(onDevice.value.has('passport')).toBe(false);
    job.state.value = { offline: { status: 'idle', lastRun } };
    await vi.waitFor(() => expect(onDevice.value.has('passport')).toBe(true));
    stop();
  });
});

it('every member runs the job', () => {
  expect(feature.jobs).toMatchObject([{ id: 'offline', on: ['open', 'change'], needs: 'any' }]);
});
