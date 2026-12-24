import { describe, expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { createJobs } from '../../jobs/runner.ts';
import type { ActivityEvent } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { connect, disconnect } from '../../vault/ops/connections.ts';
import { canDismiss, dismiss } from '../../vault/ops/dismiss.ts';
import { archivePage, createPage, trashPage } from '../../vault/ops/pages.ts';
import feature from './feature.ts';
import { linkedPages, openProposals, suggestionId } from './listing.ts';

const SPEC = {
  name: 'Home',
  pages: [
    {
      id: 'house',
      type: 'insurance.home',
      title: 'House',
      fields: { insurer: 'Aviva', policyholder: 'Sam' },
    },
    { id: 'aviva', type: 'contacts.company', title: 'Aviva plc' },
    { id: 'sam', type: 'family.person', title: 'Sam' },
  ],
};

async function open(as?: SeedRole) {
  const w = world();
  const user = w.person('kim');
  const v = await w.open(user, await seedVault(w.google, user, SPEC, as ? { as } : {}));
  await w.clock.advance(5000);
  return { w, v };
}

const linked = (v: OpenVault, id: string) => linkedPages(v, id).map(({ page }) => page?.title);
const proposed = (v: OpenVault, id: string) => openProposals(v, id).map(({ page }) => page.title);

describe.each([undefined, 'full', 'partial-edit'] as const)('as %s', (as) => {
  it('connects from either side, and takes up suggestions', async () => {
    const { v } = await open(as);
    expect(proposed(v, 'house')).toEqual(['Aviva plc', 'Sam']);
    await connect(v, 'aviva', 'house', { auto: true, label: 'Insurer' });
    expect([linked(v, 'house'), linked(v, 'aviva')]).toEqual([['Aviva plc'], ['House']]);
    expect(proposed(v, 'house')).toEqual(['Sam']);
    await disconnect(v, 'house', 'aviva');
    expect([linked(v, 'house'), linked(v, 'aviva')]).toEqual([[], []]);
    expect(proposed(v, 'house')).toEqual(['Sam']);
    expect(canDismiss(v)).toBe(as !== 'partial-edit');
  });
});

it('a partial viewer sees connections and can change none', async () => {
  const w = world();
  const user = w.person('kim');
  const ref = await seedVault(w.google, user, SPEC, { as: 'partial-view' });
  const owner = await w.open(w.google.user('owner@example.com'), { ...ref, role: 'owner' });
  await connect(owner, 'house', 'sam', { label: 'Policyholder' });
  await w.clock.advance(120_000);
  const v = await w.open(user, ref);
  await w.clock.advance(5000);
  expect([linked(v, 'house'), linked(v, 'sam')]).toEqual([['Sam'], ['House']]);
  await expect(connect(v, 'house', 'aviva')).rejects.toMatchObject({ kind: 'no-access' });
  await expect(disconnect(v, 'house', 'sam')).rejects.toMatchObject({ kind: 'no-access' });
});

it('dismissing a suggestion on one record dismisses it on both', async () => {
  const { v } = await open();
  await dismiss(v, suggestionId('sam', 'house'));
  expect([proposed(v, 'house'), proposed(v, 'sam')]).toEqual([['Aviva plc'], []]);
});

it('lists by title, with what is hidden at the end', async () => {
  const { v } = await open();
  const zoe = await createPage(v, { type: 'family.person', title: 'Zoe' });
  const ann = await createPage(v, { type: 'family.person', title: 'Ann' });
  for (const id of [zoe, 'aviva', ann]) await connect(v, 'sam', id);
  await archivePage(v, ann, true);
  await trashPage(v, 'aviva');
  expect(linked(v, 'sam')).toEqual(['Ann', 'Zoe', undefined]);
});

it('the job completes what somebody else has started', async () => {
  const { w, v } = await open('full');
  const record = v.model.pages.value.get('sam')?.recordId ?? '';
  await v.docs.edit({ fileId: record }, (e) => e.set(['connections', 'house'], { auto: false }));
  await w.clock.advance(120_000);
  const jobs = createJobs(v, feature.jobs ?? []);
  await w.clock.advance(0);
  await jobs.request('connections-repair');
  jobs.stop();
  expect(v.model.pages.value.get('house')?.doc.connections['sam']?.v).toEqual({ auto: false });
});

it('activity names both records, as far as they are known', async () => {
  const { v } = await open();
  const event = (o: Partial<ActivityEvent>): ActivityEvent => ({
    id: '1',
    t: '',
    by: v.me,
    type: 'connection.add',
    page: 'house',
    ...o,
  });
  const { 'connection.add': add, 'connection.remove': remove } = feature.activity ?? {};
  expect(add?.(event({ title: 'Old name', data: { id: 'sam' } }), v)).toBe(
    'connected “Old name” to “Sam”',
  );
  expect(remove?.(event({ data: { id: 'gone' } }), v)).toBe('disconnected “House” from a record');
  expect(add?.(event({ page: 'gone' }), v)).toBe('connected a record to a record');
});
