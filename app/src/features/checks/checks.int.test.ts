import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import { allProbes } from '../../checks/all.ts';
import { createChecks, FOLDER_NAME } from '../../checks/runner.ts';
import { launch } from '../../shell/launch.ts';
import { navigate } from '../../shell/router.ts';
import { findVaults, openVault } from '../../vault/open.ts';
import feature from './feature.ts';

vi.mock('../../shell/router.ts', () => ({ navigate: vi.fn<typeof navigate>() }));

let w: World;
let sam: FakeUser;
beforeEach(() => {
  w = world();
  sam = w.person('sam');
});
afterEach(() => {
  launch.value = null;
  vi.clearAllMocks();
});

const opened = (ids: string[]) => ({ action: 'open', ids, resourceKeys: {}, userId: 'u' }) as const;

it('goes to the checks when Drive hands over their files, and leaves others alone', async () => {
  const app = await w.app(sam);
  const checks = createChecks(app, allProbes);
  await checks.run('open-with');
  const state = checks.state.value.rows['open-with']?.state as { fileIds: string[] } | undefined;
  const fileIds = state?.fileIds ?? [];
  const stop = feature.start?.(app);
  launch.value = opened(['a-document']);
  await w.clock.advance(1000);
  expect(navigate).not.toHaveBeenCalled();
  expect(launch.value).not.toBeNull();

  launch.value = opened(fileIds);
  await expect.poll(() => launch.value).toBeNull();
  expect(navigate).toHaveBeenCalledWith('/checks');
  expect(checks.state.value.rows['open-with']?.outcome).toBe('confirmed');
  stop?.();
});

it.each<SeedRole>(['full', 'partial-view', 'partial-edit'])(
  '%s can run the checks without touching the household',
  async (as) => {
    await seedVault(
      w.google,
      sam,
      { name: 'Rivers household', pages: [{ type: 'family.person', title: 'Ann' }] },
      { as },
    );
    const app = await w.app(sam);
    const [ref] = await findVaults(app);
    if (!ref) throw new Error('no household');
    app.vault.value = await openVault(app, ref);
    await w.clock.advance(60_000);
    const before = w.tree();
    const checks = createChecks(app, allProbes);
    await checks.runAll();
    const added = w.tree().filter((path) => !before.includes(path));
    expect(added.length).toBeGreaterThan(0);
    expect(added.every((path) => path.includes(FOLDER_NAME))).toBe(true);
    await checks.cleanUpAll();
    expect(w.tree()).toEqual(before);
  },
);
