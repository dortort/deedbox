import { describe, expect, it } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import { world } from '../../test/world.ts';

import type { AccessDoc, Member } from '../vault/formats.ts';
import { dropMember, editRoster, putMember, rekeyMember, rosterOf } from './roster.ts';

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
  return { w, v, roster };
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
