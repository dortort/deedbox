import { describe, expect, it } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import { world } from '../../test/world.ts';

import type { AccessDoc, Member } from '../vault/formats.ts';
import { agree, designeeOf, nameDesignee } from '../legacy/designee.ts';
import { dropMember, editRoster, patchMember, putMember, rekeyMember, rosterOf } from './roster.ts';

const ROSTER = 'Moss household/_system/access.json';
const legacy = { waitMonths: 6, confirmedAt: null, kitPrintedAt: null };

async function setup() {
  const w = world();
  const ann = w.person('ann');
  const ref = await seedVault(w.google, ann, { name: 'Moss household' });
  const v = await w.open(ann, ref);
  const roster = async () => {
    await v.docs.flush();
    return w.json<AccessDoc>(ROSTER).members;
  };
  /** The same person on another device, which has not heard of any change since. */
  const other = () => w.open(ann, ref);
  return { w, v, roster, other };
}

describe('putMember', () => {
  it('adds somebody, then changes only what is given', async () => {
    const { v, roster } = await setup();
    await putMember(v, 'bob', { email: 'bob@example.com', name: 'Bob', role: 'full' });
    await putMember(v, 'bob', { pageId: 'page-bob' });
    const expected: Partial<Member> = {
      email: 'bob@example.com',
      name: 'Bob',
      role: 'full',
      pageId: 'page-bob',
      scope: [],
      invitedAt: new Date(v.app.clock.now()).toISOString(),
    };
    expect((await roster())['bob']?.v).toMatchObject(expected);
    expect(rosterOf(v)['bob']).toMatchObject(expected);
    expect(rosterOf(v)[v.me]?.role).toBe('owner');
  });

  it('writes nothing when nothing changes', async () => {
    const { w, v, roster } = await setup();
    await putMember(v, 'bob', { name: 'Bob' });
    const before = await roster();
    await w.clock.advance(5000);
    await putMember(v, 'bob', { name: 'Bob' });

    expect(await roster()).toEqual(before);
  });

  it('refuses where the roster cannot be seen', async () => {
    const w = world();
    const bob = w.person('bob');
    const ref = await seedVault(w.google, bob, { name: 'Moss household' }, { as: 'partial-edit' });
    const v = await w.open(bob, ref);
    expect(rosterOf(v)).toEqual({});
    await expect(putMember(v, 'x', {})).rejects.toMatchObject({ kind: 'no-access' });
  });
});

describe('dropMember', () => {
  it('takes one person off the roster, once', async () => {
    const { w, v, roster } = await setup();
    await putMember(v, 'bob', { name: 'Bob' });
    await putMember(v, 'cleo', { name: 'Cleo' });
    await dropMember(v, 'bob');
    const before = await roster();
    expect(before['bob']).toMatchObject({ v: null, del: true });
    expect(Object.keys(rosterOf(v)).toSorted()).toEqual([v.me, 'cleo'].toSorted());
    await w.clock.advance(5000);
    await dropMember(v, 'bob');
    expect(await roster()).toEqual(before);
  });
});

it('editRoster changes several people at once', async () => {
  const { v, roster } = await setup();
  await putMember(v, 'bob', { name: 'Bob' });
  await editRoster(v, (e, members) => {
    expect(Object.keys(members).toSorted()).toEqual([v.me, 'bob'].toSorted());
    e.del(['members', 'bob']);
    e.set(['members', 'cleo'], { name: 'Cleo' });
  });
  expect(Object.keys(rosterOf(v)).toSorted()).toEqual([v.me, 'cleo'].toSorted());
  expect((await roster())['bob']).toMatchObject({ v: null, del: true });
});

describe('rekeyMember', () => {
  it('moves a legacy contact, with what was agreed, to the key Drive knows', async () => {
    const { v, roster } = await setup();
    await putMember(v, 'legacy:1', { email: 'cleo@example.com', role: 'legacy', legacy });
    const before = rosterOf(v)['legacy:1'];
    await rekeyMember(v, 'legacy:1', 'cleo');
    const members = await roster();
    expect(members['cleo']?.v).toEqual(before);
    expect(members['legacy:1']).toMatchObject({ v: null, del: true });
    expect(Object.keys(rosterOf(v)).toSorted()).toEqual([v.me, 'cleo'].toSorted());
  });

  it('keeps the access somebody has under the new key already', async () => {
    const { v } = await setup();
    const scope = [{ kind: 'page' as const, id: 'will', access: 'view' as const }];
    await putMember(v, 'cleo', { name: 'Cleo', role: 'partial', scope });
    await putMember(v, 'legacy:1', { name: 'C.', role: 'legacy', legacy });
    await rekeyMember(v, 'legacy:1', 'cleo');
    expect(rosterOf(v)['cleo']).toMatchObject({ name: 'Cleo', role: 'partial', scope, legacy });
  });

  it('does nothing the second time', async () => {
    const { v, roster } = await setup();
    await putMember(v, 'legacy:1', { role: 'legacy', legacy });
    await rekeyMember(v, 'legacy:1', 'cleo');
    const before = await roster();
    await rekeyMember(v, 'legacy:1', 'cleo');
    await rekeyMember(v, 'cleo', 'cleo');
    expect(await roster()).toEqual(before);
  });
});

describe('a change on a device that is behind', () => {
  const cleo = { name: 'Cleo', email: 'cleo@example.com', pageId: null };

  it('keeps what another device has written about the same person', async () => {
    const { v, roster, other } = await setup();
    await nameDesignee(v, cleo);
    await roster();
    const behind = await other();
    const id = designeeOf(v)?.id ?? '';
    const expiresAt = '2027-06-01T00:00:00.000Z';
    await patchMember(v, id, { expiresAt });
    await roster();
    await agree(behind, () => ({ waitMonths: 3 }));
    await behind.docs.flush();
    expect((await roster())[id]?.v).toMatchObject({ expiresAt, legacy: { waitMonths: 3 } });
  });

  it('does not bring back somebody who was removed', async () => {
    const { v, roster, other } = await setup();
    await putMember(v, 'bob', { name: 'Bob', role: 'full' });
    await nameDesignee(v, cleo);
    const id = designeeOf(v)?.id ?? '';
    await roster();
    const behind = await other();
    await dropMember(v, 'bob');
    await dropMember(v, id);
    await roster();
    await patchMember(behind, 'bob', { pageId: 'x' });
    await agree(behind, () => ({ waitMonths: 3 }));
    await behind.docs.flush();
    expect((await roster())['bob']?.del).toBe(true);
    expect((await roster())[id]?.del).toBe(true);
  });

  it('is kept without a connection', async () => {
    const { w, v } = await setup();
    await putMember(v, 'bob', { name: 'Bob' });
    await v.docs.flush();
    w.google.fail(() => true, 'network', Infinity);
    const work = patchMember(v, 'bob', { pageId: 'x' });
    await w.clock.advance(60_000);
    await work;
    expect(rosterOf(v)['bob']?.pageId).toBe('x');
  });
});
