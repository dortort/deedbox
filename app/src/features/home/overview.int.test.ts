import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole, VaultSpec } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import type { PrefsDoc } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { archivePage } from '../../vault/ops/pages.ts';
import { prefKey, stepsOf, tilesOf } from './overview.ts';
import type { StepId } from './overview.ts';

const RIVERS: VaultSpec = {
  name: 'Rivers household',
  pages: [
    { type: 'family.person', title: 'Sam Rivers', id: 'page-sam' },
    { type: 'family.person', title: 'Robin Rivers' },
    { type: 'insurance.home', title: 'Home insurance', files: [{ name: 'Policy.pdf' }] },
  ],
};

let w: World;
let sam: FakeUser;
beforeEach(() => {
  w = world();
  sam = w.person('sam');
});

const counts = (v: OpenVault) =>
  Object.fromEntries(tilesOf(v).map(({ category, count }) => [category.id, count]));

const prefsWith = (...what: (StepId | 'hidden')[]) => {
  const ui = Object.fromEntries(what.map((id) => [prefKey(id), { v: true, t: '1', by: 'sam' }]));
  return { schema: 1, kind: 'prefs', ui } as PrefsDoc;
};

describe('the category tiles', () => {
  it('show every category to whoever can add to it, and count what is in use', async () => {
    const v = await w.open(sam, await seedVault(w.google, sam, RIVERS));
    expect(counts(v)).toMatchObject({ family: 2, finance: 0, insurance: 1, resources: 0 });
    expect(tilesOf(v)).toHaveLength(11);
    await archivePage(v, 'page-sam', true);
    expect(counts(v)).toMatchObject({ family: 1 });
  });

  it.each<[SeedRole, number]>([
    ['full', 11],
    ['partial-view', 2],
    ['partial-edit', 2],
  ])('as %s there are %i', async (as, n) => {
    const v = await w.open(sam, await seedVault(w.google, sam, RIVERS, { as }));
    expect(tilesOf(v)).toHaveLength(n);
    expect(counts(v)).toMatchObject({ family: 2, insurance: 1 });
  });
});

describe('getting started', () => {
  const done = (v: OpenVault, prefs?: PrefsDoc, canInvite = true) =>
    stepsOf(v, prefs, { canInvite })
      .filter((step) => step.done)
      .map(({ id }) => id);

  it('ticks off what Deedbox can see', async () => {
    const empty = await w.open(sam, await seedVault(w.google, sam, { name: 'Empty' }));
    expect(stepsOf(empty, undefined, { canInvite: true })).toHaveLength(5);
    expect(done(empty)).toEqual([]);
    const v = await w.open(sam, await seedVault(w.google, sam, RIVERS));
    expect(done(v)).toEqual(['record', 'file']);
    expect(done(v, prefsWith('twoStep'))).toEqual(['record', 'file', 'twoStep']);
  });

  it('goes away when everything is done, or when the person hides it', async () => {
    const v = await w.open(sam, await seedVault(w.google, sam, RIVERS));
    const both = prefsWith('twoStep', 'install');
    expect(stepsOf(v, both, { canInvite: false })).toEqual([]);
    expect(stepsOf(v, both, { canInvite: true })).toHaveLength(5);
    expect(stepsOf(v, prefsWith('hidden'), { canInvite: true })).toEqual([]);
  });

  it.each<[SeedRole, StepId[]]>([
    ['full', ['record', 'file', 'invite']],
    ['partial-view', []],
    ['partial-edit', []],
  ])('is for those who run the household: %s', async (as, expected) => {
    const v = await w.open(sam, await seedVault(w.google, sam, RIVERS, { as }));
    expect(done(v)).toEqual(expected);
    expect(stepsOf(v, undefined, { canInvite: true })).toHaveLength(as === 'full' ? 5 : 0);
  });
});
