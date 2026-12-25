import { expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { actionsFor } from '../../features.ts';
import { mayAdd } from '../../uploads/dest.ts';
import { openPages } from '../../vault/rights.ts';
import feature from './feature.ts';
import { listFiles } from './list.ts';

// Showing a file in a second record takes a second record.
const everything = ['download', 'print', 'rename', 'type', 'move', 'drive', 'trash'];

it.each<[SeedRole, string[], string[], string[] | null, boolean]>([
  // A full member cannot trash what the owner has, so it is marked as removed, which they may do.
  ['full', ['policy.pdf', 'scan.pdf'], everything, everything, true],
  ['partial-edit', ['policy.pdf'], everything, null, true],
  ['partial-view', ['policy.pdf'], ['download', 'print', 'drive'], null, false],
])('%s', async (as, names, onPage, inInbox, canAdd) => {
  const w = world();
  const person = w.person('ann');
  const pages = [
    { type: 'insurance.home', title: 'Home', id: 'home', files: [{ name: 'policy.pdf' }] },
  ];
  const spec = { name: 'Rivers', pages, inbox: [{ name: 'scan.pdf' }] };
  const v = await w.open(person, await seedVault(w.google, person, spec, { as }));

  const files = listFiles(v);
  expect(files.map(({ name }) => name).toSorted()).toEqual(names);
  const actions = (name: string) => {
    const file = files.find((found) => found.name === name)?.file;
    if (!file) return null;
    const page = v.model.pages.value.get(file.pageId ?? '') ?? null;
    return actionsFor('file', { vault: v, file, page }, [feature]).map(({ id }) => id);
  };
  expect(actions('policy.pdf')).toEqual(onPage);
  expect(actions('scan.pdf')).toEqual(inInbox);
  expect(openPages(v)).toHaveLength(canAdd ? 1 : 0);
  expect(mayAdd(v, { to: 'inbox' })).toBe(as === 'full');
  const nav = feature.nav?.filter(({ when }) => when?.(v) ?? true).map(({ id }) => id);
  expect(nav).toEqual(canAdd ? ['add', 'files'] : ['files']);
});
