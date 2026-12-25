import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { panelsFor } from '../../features.ts';
import { createJobs } from '../../jobs/runner.ts';
import { driftOf } from '../../sharing/drift/state.ts';
import { rosterOf } from '../../sharing/roster.ts';
import { navFor } from '../../shell/Frame.tsx';
import feature from './feature.ts';

beforeEach(() => {
  vi.stubGlobal('document', { baseURI: 'https://deedbox.test/' });
});
afterEach(() => void vi.unstubAllGlobals());

it.each<[SeedRole, boolean]>([
  ['full', true],
  ['partial-edit', false],
  ['partial-view', false],
])('%s', async (as, isFull) => {
  const w = world();
  const person = w.person('ann');
  const stranger = w.person('stranger');
  const pages = [{ type: 'family.person', title: 'Ann', id: 'ann' }];
  const ref = await seedVault(w.google, person, { name: 'Rivers', pages }, { as });
  const owner = w.google.user('owner@example.com');
  const folder = [...w.google.files.values()].find(({ name }) => name === 'Ann')?.id ?? '';
  await w.share(await w.app(owner), folder, 'reader', stranger);
  const v = await w.open(person, ref);

  const { jobs = [], nav = [], routes = [] } = feature;
  // The shell keeps such a route from partial members.
  expect(routes.map(({ path, needs }) => [path, needs])).toEqual([['/people', 'full']]);
  expect(navFor(v, nav, routes).map(({ id }) => id)).toEqual(isFull ? ['members'] : []);

  const running = createJobs(v, jobs);
  await w.clock.advance(0);
  await running.request('drift').catch(() => {});
  running.stop();
  expect(driftOf(v).peek()).toHaveLength(isFull ? 1 : 0);
  expect(nav[0]?.badge?.(v)).toBe(isFull ? 1 : 0);
  const banners = panelsFor('banner', { vault: v }, [feature]).map(({ id }) => id);
  expect(banners).toEqual(isFull ? ['members.drift'] : []);
  // The list of members is not for them.
  expect(Object.keys(rosterOf(v))).toHaveLength(isFull ? 2 : 0);
});
