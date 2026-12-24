import { expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { householdHistory } from '../../activity/household.ts';
import { actionsFor } from '../../features.ts';
import { editPage } from '../../vault/ops/pages.ts';
import { actorName, applyFilters, describeEvent } from './list.ts';

const MINUTE = 60_000;

it.each<[SeedRole, string[], boolean]>([
  // Only a full member reads who created what. The others learn from Drive who changed it last.
  ['full', ['You updated Insurer of “Car”', 'Olive Owner created “Car”'], true],
  ['partial-edit', ['You changed “Car”'], true],
  ['partial-view', ['Olive Owner added “Car”'], false],
])('%s', async (as, expected, seesVersions) => {
  const w = world();
  const sam = w.person('sam');
  const spec = {
    name: 'Rivers',
    pages: [
      { type: 'insurance.vehicle', title: 'Car', id: 'car', fields: { insurer: 'Allianz' } },
      { type: 'family.person', title: 'Sam', id: 'sam' },
    ],
  };
  const ref = await seedVault(w.google, sam, spec, { as });
  await w.clock.advance(20 * MINUTE);
  const v = await w.open(sam, ref);
  if (seesVersions) {
    await editPage(v, 'car', (e) => e.field('insurer', 'Harbour Mutual'));
    await w.clock.advance(MINUTE);
    await v.feed.poll();
  }
  const history = householdHistory(v);
  await history.refresh();
  const filters = { by: '', kind: '', page: 'car' } as const;
  const found = applyFilters(history.entries.value ?? [], filters, v);
  expect(found.map(({ event }) => `${actorName(v, event.by)} ${describeEvent(event, v)}`)).toEqual(
    expected,
  );
  const page = v.model.pages.value.get('car');
  if (!page) throw new Error('There is no such record');
  const actions = actionsFor('page', { vault: v, page }).map(({ id }) => id);
  expect(actions.includes('history')).toBe(seesVersions);
});
