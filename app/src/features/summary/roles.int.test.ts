import { expect, it, vi } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { saveSummary } from '../../summary/save.ts';
import { savedSummary } from '../../summary/state.ts';
import feature from './feature.ts';

vi.mock('../../pdf/fonts.ts', () => import('../../../test/pdf.ts'));
vi.mock('../../pdf/draw.ts', () => import('../../../test/pdf.ts'));

it.each<[SeedRole, boolean]>([
  ['full', true],
  ['partial-edit', false],
  ['partial-view', false],
])('%s', { timeout: 60_000 }, async (as, isFull) => {
  vi.stubGlobal('document', { baseURI: 'https://deedbox.test/app/' });
  const w = world();
  const owner = w.person('ann');
  const pages = [{ type: 'insurance.home', title: 'Home', id: 'home' }];
  const ref = await seedVault(w.google, owner, { name: 'Rivers', pages }, { as });
  const v = await w.open(owner, ref);
  // The shell keeps this route, and the entry that leads to it, from partial members.
  expect(feature.routes?.map(({ needs }) => needs)).toEqual(['full']);
  expect(feature.nav?.map(({ href }) => href)).toEqual(['/summary']);
  expect(feature.commands).toBeUndefined();
  expect(v.role === 'partial').toBe(!isFull);
  if (!isFull) return;
  const id = await saveSummary(v, { sensitive: true });
  expect(savedSummary(v)?.id).toBe(id);
  expect(savedSummary(v)?.can.canEdit).toBe(true);
  const event = { id: 'e', t: '', by: '', type: 'summary.save', file: id };
  expect(feature.activity?.['summary.save']?.(event, v)).toBe('Saved the Family summary');
  vi.unstubAllGlobals();
});
