import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { putMember, rekeyMember, rosterOf } from '../sharing/roster.ts';
import type { OpenVault } from '../vault/open.ts';
import {
  agree,
  designeeOf,
  hasAccess,
  nameDesignee,
  removeDesignee,
  reviewIsDue,
} from './designee.ts';

const DAY = 86_400_000;
const cleo = { name: 'Cleo Rivers', email: 'cleo@example.com', pageId: null };
const dana = { name: 'Dana Lee', email: 'dana@example.com', pageId: null };

let w: World;
let ann: FakeUser;
let v: OpenVault;
beforeEach(async () => {
  w = world();
  ann = w.person('ann');
  v = await w.open(ann, await seedVault(w.google, ann, { name: 'Home' }));
});

const permissions = () =>
  w.google.requests.filter(({ method, url }) => method !== 'GET' && url.includes('/permissions'))
    .length;

it('names somebody in the roster, who gets no permission in Drive and no mail', async () => {
  const user = w.person('cleo');
  const before = permissions();
  await nameDesignee(v, cleo);
  await v.docs.flush();
  const designee = designeeOf(v);
  expect(designee?.id).toMatch(/^legacy:[\da-f-]{36}$/);
  expect(designee?.member).toMatchObject({ ...cleo, role: 'legacy', scope: [], grants: [] });
  expect(designee?.agreement).toEqual({ waitMonths: null, confirmedAt: null, kitPrintedAt: null });
  expect(designee && hasAccess(designee)).toBe(false);
  expect(permissions()).toBe(before);
  expect(w.google.outbox).toEqual([]);
  const root = await w.google.fetchFor(user, ['drive'])(
    `https://www.googleapis.com/drive/v3/files/${v.id}`,
  );
  expect(root.status).toBe(404);
});

describe('another choice', () => {
  const agreed = { waitMonths: 6, confirmedAt: '2027-01-01T00:00:00.000Z' };
  const printed = { kitPrintedAt: '2027-01-02T00:00:00.000Z' };
  beforeEach(async () => {
    await nameDesignee(v, cleo);
    await agree(v, () => ({ ...agreed, ...printed }));
  });

  it('starts from the beginning for another address', async () => {
    await nameDesignee(v, dana);
    expect(designeeOf(v)?.member).toMatchObject(dana);
    expect(designeeOf(v)?.agreement.confirmedAt).toBeNull();
    expect(Object.keys(rosterOf(v))).toHaveLength(2);
  });

  it('keeps what was set up for the same address, but not the kit with the old name', async () => {
    await nameDesignee(v, { ...cleo, email: 'CLEO@example.com', pageId: 'cleo' });
    expect(designeeOf(v)?.agreement).toEqual({ ...agreed, ...printed });
    await nameDesignee(v, { ...cleo, name: 'Cleo Moss' });
    expect(designeeOf(v)?.agreement).toEqual({ ...agreed, kitPrintedAt: null });
  });

  it('leaves the access of a member as it is, also when they are not named any more', async () => {
    const scope = [{ kind: 'page' as const, id: 'will', access: 'view' as const }];
    await putMember(v, 'dana', { name: 'D. Lee', email: dana.email, role: 'partial', scope });
    await nameDesignee(v, { ...dana, email: 'Dana@example.com' });
    const designee = designeeOf(v);
    expect(designee).toMatchObject({ id: 'dana', member: { name: 'D. Lee', scope } });
    expect(designee && hasAccess(designee)).toBe(true);
    await nameDesignee(v, cleo);
    expect(rosterOf(v)['dana']).toMatchObject({ role: 'partial', scope });
    expect(rosterOf(v)['dana']).not.toHaveProperty('legacy');
    expect(designeeOf(v)?.member.name).toBe('Cleo Rivers');
  });

  it('goes on for somebody who was invited since', async () => {
    const { id } = designeeOf(v) ?? { id: '' };
    await rekeyMember(v, id, 'cleo');
    await putMember(v, 'cleo', { role: 'full' });
    expect(designeeOf(v)).toMatchObject({ id: 'cleo', agreement: agreed });
    await removeDesignee(v);
    expect(designeeOf(v)).toBeNull();
    expect(rosterOf(v)['cleo']?.role).toBe('full');
  });

  it('settles on one when two devices have each named somebody', async () => {
    await putMember(v, 'legacy:later', {
      ...dana,
      role: 'legacy',
      invitedAt: '2027-02-01T00:00:00.000Z',
    });
    expect(designeeOf(v)?.member.name).toBe('Cleo Rivers');
    await removeDesignee(v);
    expect(Object.keys(rosterOf(v))).toEqual([v.me]);
    await agree(v, () => ({ waitMonths: 3 }));
    expect(designeeOf(v)).toBeNull();
  });
});

it('asks for a review after 12 months, until it is confirmed again', async () => {
  expect(reviewIsDue(v)).toBe(false);
  await nameDesignee(v, cleo);
  expect(reviewIsDue(v)).toBe(false);
  await agree(v, () => ({ confirmedAt: new Date(w.clock.now()).toISOString() }));
  await w.clock.advance(364 * DAY);
  expect(reviewIsDue(v)).toBe(false);
  await w.clock.advance(DAY);
  expect(reviewIsDue(v)).toBe(true);
  await agree(v, () => ({ confirmedAt: new Date(w.clock.now()).toISOString() }));
  expect(reviewIsDue(v)).toBe(false);
});
