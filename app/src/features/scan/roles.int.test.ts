import { expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { panelsFor } from '../../features.ts';
import feature from './feature.ts';
import { isAllowed, targetOf } from './target.ts';

it.each<[SeedRole, Record<'inbox' | 'record' | 'replace', boolean>]>([
  ['full', { inbox: true, record: true, replace: true }],
  ['partial-edit', { inbox: false, record: true, replace: false }],
  ['partial-view', { inbox: false, record: false, replace: false }],
])('%s', async (as, may) => {
  const w = world();
  const person = w.person('ann');
  const pages = [
    { type: 'insurance.home', title: 'Home', id: 'home', files: [{ name: 'policy.pdf' }] },
  ];
  const v = await w.open(
    person,
    await seedVault(w.google, person, { name: 'Rivers', pages }, { as }),
  );
  const [file] = v.model.files.value.values();
  const allowed = (query: string) => isAllowed(v, targetOf(v, new URLSearchParams(query)));
  expect({
    inbox: allowed(''),
    record: allowed('page=home'),
    replace: allowed(`replace=${file?.id}`),
  }).toEqual(may);

  const onDone = () => {};
  const offered = (dest: { to: 'inbox' } | { to: 'page'; pageId: string }) =>
    panelsFor('add.source', { vault: v, dest, onDone }, [feature]).length > 0;
  expect(offered({ to: 'inbox' })).toBe(may.inbox);
  expect(offered({ to: 'page', pageId: 'home' })).toBe(may.record);
});
