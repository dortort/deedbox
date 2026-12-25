import { signal } from '@preact/signals';
import { expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { actionsFor } from '../../features.ts';
import type { GoogleError } from '../../google/http.ts';
import { createJobs } from '../../jobs/runner.ts';
import { createLink, linksOf, linkState } from '../../sharing/links.ts';
import { navFor } from '../../shell/Frame.tsx';
import type { OpenVault } from '../../vault/open.ts';
import feature from './feature.ts';

it.each<[SeedRole, boolean]>([
  ['full', true],
  ['partial-edit', false],
  ['partial-view', false],
])('%s', async (as, isFull) => {
  const w = world();
  const ann = w.person('ann');
  const pages = [
    { type: 'insurance.home', title: 'Home', id: 'home', files: [{ name: 'Policy.pdf' }] },
  ];
  const v = await w.open(ann, await seedVault(w.google, ann, { name: 'Rivers', pages }, { as }));

  const { commands = [], jobs = [], nav = [], routes = [], start } = feature;
  expect(routes.map(({ path, needs }) => [path, needs])).toEqual([['/links', 'full']]);
  expect(navFor(v, nav, routes).map(({ id }) => id)).toEqual(isFull ? ['links'] : []);
  const stop = start?.({ ...v.app, vault: signal<OpenVault | null>(v) });
  const shown = commands.filter(({ when }) => when?.('') ?? true).map(({ id }) => id);
  expect(shown).toEqual(isFull ? ['links'] : []);
  stop?.();
  const [file] = v.model.files.value.values();
  const page = v.model.pages.value.get('home') ?? null;
  if (!file) throw new Error('There is no file');
  const offered = actionsFor('file', { vault: v, file, page }, [feature]).map(({ id }) => id);
  expect(offered).toEqual(isFull ? ['share-link'] : []);

  const wanted = { fileId: file.id, recipient: null, lasts: 'hour', locked: false } as const;
  const made = await createLink(v, { ...wanted, message: () => '' }).then(
    () => 'made',
    (error: GoogleError) => error.kind,
  );
  expect(made).toBe(isFull ? 'made' : 'no-access');

  await w.clock.advance(3_600_000);
  await v.app.auth.renew();
  const running = createJobs(v, jobs);
  await w.clock.advance(0);
  await running.request('links-expiry').catch(() => {});
  running.stop();
  const states = linksOf(v).map(([, link]) => linkState(link, w.clock.now()));
  expect(states).toEqual(isFull ? ['ended'] : []);
});
