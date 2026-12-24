import { expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { panelsFor } from '../../features.ts';
import { createJobs } from '../../jobs/runner.ts';
import { snapshotsOf } from '../../score/household.ts';
import { navFor } from '../../shell/Frame.tsx';
import feature from './feature.ts';

it.each<[SeedRole, boolean]>([
  ['full', true],
  ['partial-edit', false],
  ['partial-view', false],
])('%s', async (as, isFull) => {
  const w = world();
  const person = w.person('ann');
  const pages = [{ type: 'family.person', title: 'Ann', id: 'ann' }];
  const v = await w.open(
    person,
    await seedVault(w.google, person, { name: 'Rivers', pages }, { as }),
  );

  const { jobs = [], nav = [], routes = [] } = feature;
  // The shell keeps such a route from partial members.
  expect(routes.map(({ path, needs }) => [path, needs])).toEqual([['/readiness', 'full']]);
  expect(navFor(v, nav, routes).map(({ id }) => id)).toEqual(isFull ? ['readiness'] : []);
  const cards = panelsFor('home.card', { vault: v }, [feature]).map(({ id }) => id);
  expect(cards).toEqual(isFull ? ['readiness'] : []);

  const running = createJobs(v, jobs);
  await w.clock.advance(0);
  await running.request('score').catch(() => {});
  running.stop();
  expect(snapshotsOf(v)).toHaveLength(isFull ? 1 : 0);
});
