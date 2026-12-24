import { expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { createVault } from '../open.ts';
import { bringBack, canDismiss, dismiss, isDismissed } from './dismiss.ts';

it('a suggestion that one person turned down is gone for the whole household', async () => {
  const w = world();
  const ann = w.person('ann');
  const app = await w.app(ann);
  const ref = await createVault(app, { name: 'Home' });
  const v = await w.open(ann, ref);
  expect(canDismiss(v)).toBe(true);
  expect(isDismissed(v, 'folders:x')).toBe(false);
  await dismiss(v, 'folders:x');
  expect(isDismissed(v, 'folders:x')).toBe(true);
  await w.clock.advance(5000);
  expect(isDismissed(await w.open(ann, ref), 'folders:x')).toBe(true);
});

it('a suggestion comes back on every device', async () => {
  const w = world();
  const ann = w.person('ann');
  const ref = await createVault(await w.app(ann), { name: 'Home' });
  const v = await w.open(ann, ref);
  await dismiss(v, 'folders:x');
  await bringBack(v, 'folders:x');
  expect(isDismissed(v, 'folders:x')).toBe(false);
  await w.clock.advance(5000);
  expect(isDismissed(await w.open(ann, ref), 'folders:x')).toBe(false);
});

it('a partial member cannot turn anything down', async () => {
  const w = world();
  const bob = w.person('bob');
  const page = { type: 'family.person', title: 'Bee' };
  const ref = await seedVault(
    w.google,
    bob,
    { name: 'Home', pages: [page] },
    { as: 'partial-edit' },
  );
  const v = await w.open(bob, ref);
  expect(canDismiss(v)).toBe(false);
  await expect(dismiss(v, 'x')).rejects.toMatchObject({ kind: 'no-access' });
  await expect(bringBack(v, 'x')).rejects.toMatchObject({ kind: 'no-access' });
});
