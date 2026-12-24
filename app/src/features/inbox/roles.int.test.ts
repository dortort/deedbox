import { expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { accept } from '../../inbox/accept.ts';
import { decision, field } from '../../inbox/testing.ts';
import { actionsFor } from '../../features.ts';
import feature from './feature.ts';

const REREAD = ['read-again', 'replace-scan'];

it.each<[SeedRole, string[], boolean]>([
  ['full', REREAD, true],
  ['partial-edit', [], false],
  ['partial-view', [], false],
])('%s', async (as, actions, isFull) => {
  const w = world();
  const person = w.person('ann');
  const pages = [
    { type: 'insurance.home', title: 'Home', id: 'home', files: [{ name: 'policy.pdf' }] },
  ];
  const spec = { name: 'Rivers', pages, inbox: [{ name: 'scan.pdf' }] };
  const v = await w.open(person, await seedVault(w.google, person, spec, { as }));

  const shown = feature.panels?.filter((panel) => panel.when?.({ vault: v } as never) ?? true);
  expect(shown?.map(({ id }) => id)).toEqual(isFull ? ['inbox', 'suggestions'] : []);
  // The shell keeps these routes, and the entry that leads to one, from partial members.
  expect(feature.routes?.every(({ needs }) => needs === 'full')).toBe(true);
  const files = [...v.model.files.value.values()];
  const actionsOf = (name: string) => {
    const file = files.find(({ item }) => item.name === name);
    const page = v.model.pages.value.get('home') ?? null;
    return file && actionsFor('file', { vault: v, file, page }, [feature]).map(({ id }) => id);
  };
  expect(actionsOf('policy.pdf')).toEqual(actions);
  expect(actionsOf('scan.pdf')).toEqual(isFull ? [] : undefined);
  if (!isFull) return;

  // What the owner has put there, somebody else can file.
  expect(feature.nav?.[0]?.badge?.(v)).toBe(1);
  const scan = files.find(({ status }) => status === 'inbox')?.id ?? '';
  await accept(
    v,
    scan,
    decision({
      place: { to: 'page', pageId: 'home', slot: 'policy' },
      fields: [field('insurer', 'Aviva')],
    }),
  );
  expect(v.model.files.value.get(scan)?.pageId).toBe('home');
  expect(v.model.pages.value.get('home')?.doc.fields['insurer']?.v).toBe('Aviva');
  expect(feature.nav?.[0]?.badge?.(v)).toBe(0);
});
