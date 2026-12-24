import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { testFieldLock } from '../../test/fieldLock.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { settle } from '../core/testing.ts';
import { LockedFields } from '../core/errors.ts';
import { fieldLock, readField } from './fieldLock.ts';
import type { PageDoc } from './formats.ts';
import {
  compareVersion,
  isValuePath,
  listVersions,
  openVersion,
  readPast,
  restoreValues,
} from './history.ts';
import type { Page } from './model.ts';
import { createVault, openVault } from './open.ts';
import type { OpenVault, VaultRef } from './open.ts';
import { changeType, createPage, editPage } from './ops/pages.ts';

const MINUTE = 60_000;
const DAY = 86_400_000;

let w: World;
let ann: FakeUser;
let bob: FakeUser;
let ref: VaultRef;
let v: OpenVault;
let rex: string;
beforeEach(async () => {
  w = world();
  ann = w.person('ann', { name: 'Ann' });
  bob = w.person('bob', { name: 'Bob' });
  const app = await w.app(ann);
  ref = await createVault(app, { name: 'Home' });
  v = await openVault(app, ref);
  await w.clock.advance(2 * MINUTE);
  const fields = { species: 'dog', breed: 'Beagle' };
  rex = await createPage(v, { type: 'family.pet', title: 'Rex', fields });
  await w.clock.advance(5 * MINUTE);
});
afterEach(() => {
  fieldLock.value = null;
});

const page = (at = v) => at.model.pages.value.get(rex) as Page;
const onDrive = () => w.google.files.get(page().recordId);
const edit = async (change: Parameters<typeof editPage>[2], at = v) => {
  await editPage(at, rex, change);
  await w.clock.advance(5 * MINUTE);
};
const paths = (past: PageDoc) => compareVersion(page(), past).map(({ path }) => path.join('.'));
/** As if Google let everybody read every version. */
const freely = async (id: string) => {
  const content = JSON.stringify({ id: rex, title: { v: 'Rex', t: '2027', by: 'ann' } });
  w.google.fail((r) => r.url.includes(`/revisions/${id}?alt=media`), new Response(content));
};

describe('listVersions', () => {
  it('gives earlier versions with their authors, newest first, without the present one', async () => {
    await edit((e) => e.field('breed', 'Boxer'));
    await w.share(v.app, ref.id, 'writer', bob);
    const other = await openVault(await w.app(bob), { ...ref, role: 'full' });
    await edit((e) => e.notes('Bites.'), other);
    const versions = await listVersions(v, rex);
    expect(versions.map(({ by }) => by?.name)).toEqual(['Ann', 'Ann']);
    expect(versions.map(({ at }) => at)).toEqual(
      versions.map(({ at }) => at).toSorted((a, b) => (a > b ? -1 : 1)),
    );
    await edit((e) => e.notes('Barks.'));
    expect((await listVersions(v, rex))[0]?.by).toEqual({ id: bob.permissionId, name: 'Bob' });
  });

  it('a record that never changed has none', async () => {
    expect(await listVersions(v, rex)).toEqual([]);
  });

  it('deletes versions that were kept for reading once their time is over', async () => {
    await edit((e) => e.field('breed', 'Boxer'));
    await edit((e) => e.field('breed', 'Poodle'));
    const [boxer, beagle] = await listVersions(v, rex);
    await openVersion(v, rex, boxer?.id ?? '');
    await openVersion(v, rex, beagle?.id ?? '');
    const kept = async () =>
      (await v.app.drive.revisions(page().recordId)).filter((r) => r.keepForever).length;
    await w.clock.advance(20 * DAY);
    await v.app.auth.renew();
    expect(await listVersions(v, rex)).toHaveLength(2);
    expect(await kept()).toBe(2);
    await w.clock.advance(11 * DAY);
    await v.app.auth.renew();
    w.google.fail((r) => r.method === 'DELETE', new Response('{}', { status: 403 }));
    expect(await listVersions(v, rex)).toEqual([]);
    expect(await kept()).toBe(1);
    expect(await listVersions(v, rex)).toEqual([]);
    expect(await kept()).toBe(0);
    // The record itself is older than that, too.
    const doc = JSON.parse(new TextDecoder().decode(onDrive()?.content)) as PageDoc;
    expect(doc.fields['breed']?.v).toBe('Poodle');
  });
});

it('keeps what a record said for a long time, for 30 days after it was changed', async () => {
  const wait = async (days: number) => {
    await w.clock.advance(days * DAY);
    await v.app.auth.renew();
  };
  await wait(40);
  await edit((e) => e.field('breed', 'WRONG'));
  const [good] = await listVersions(v, rex);
  expect((await openVersion(v, rex, good?.id ?? '')).fields['breed']?.v).toBe('Beagle');
  await edit((e) => e.notes('Bites.'));
  await wait(20);
  expect((await listVersions(v, rex)).map(({ id }) => id)).toContain(good?.id);
  await wait(11);
  await listVersions(v, rex);
  const ids = (await v.app.drive.revisions(page().recordId)).map(({ id }) => id);
  expect(ids).not.toContain(good?.id);
});

describe('openVersion', () => {
  beforeEach(() => edit((e) => e.field('breed', 'Boxer')));

  it('keeps a version forever only when Google asks for that', async () => {
    const [version] = await listVersions(v, rex);
    const id = version?.id ?? '';
    w.google.requests.length = 0;
    expect((await openVersion(v, rex, id)).fields['breed']?.v).toBe('Beagle');
    const methods = () => w.google.requests.map(({ method }) => method);
    expect(methods()).toEqual(['GET', 'PATCH', 'GET']);
    w.google.requests.length = 0;
    await openVersion(v, rex, id);
    expect(methods()).toEqual(['GET']);
  });

  it('leaves the version alone when Google does not', async () => {
    const [version] = await listVersions(v, rex);
    await freely(version?.id ?? '');
    const past = await openVersion(v, rex, version?.id ?? '');
    expect(past).toMatchObject({ title: { v: 'Rex' }, fields: {} });
    const [oldest] = await v.app.drive.revisions(page().recordId);
    expect(oldest?.keepForever).toBe(false);
  });

  it('says when the version is gone', async () => {
    const opened = openVersion(v, rex, 'nowhere');
    await expect(opened).rejects.toMatchObject({ kind: 'no-access', status: 404 });
  });
});

describe('compareVersion and restoreValues', () => {
  const past = async (n = 0) => {
    const versions = await listVersions(v, rex);
    return openVersion(v, rex, versions[n]?.id ?? '');
  };

  it('shows values that were changed, removed or added since, and brings back the chosen ones', async () => {
    await edit((e) => {
      e.title('Rexy');
      e.type('family.person');
      e.notes('Bites.');
      e.field('breed', null);
      e.field('phone', '123');
    });
    const before = await past();
    expect(compareVersion(page(), before)).toMatchObject([
      { path: ['title'], was: { v: 'Rex' }, now: { v: 'Rexy' } },
      { path: ['type'], was: { v: 'family.pet' }, now: { v: 'family.person' } },
      { path: ['fields', 'breed'], was: { v: 'Beagle' }, now: { state: 'empty' } },
      { path: ['fields', 'phone'], was: { state: 'empty' }, now: { v: '123' } },
      { path: ['notes'], was: { state: 'empty' }, now: { v: 'Bites.' } },
    ]);
    const [title, , breed] = compareVersion(page(), before);
    if (!title || !breed) throw new Error('differences expected');
    await restoreValues(v, rex, [title, breed]);
    expect(paths(before)).toEqual(['type', 'fields.phone', 'notes']);
    expect(page().title).toBe('Rex');
    expect(w.file('Home/Family/Rex')).toBeDefined();
    await restoreValues(v, rex, compareVersion(page(), before));
    expect(paths(before)).toEqual([]);
    expect(page().type?.id).toBe('family.pet');
  });

  it('says where a value came from, as before', async () => {
    await edit((e) => e.field('breed', 'Boxer', { src: 'file-1' }));
    await edit((e) => e.field('breed', 'Poodle'));
    await restoreValues(v, rex, compareVersion(page(), await past()));
    expect(page().doc.fields['breed']).toMatchObject({ v: 'Boxer', src: 'file-1' });
  });

  it('brings back a value that its field cannot hold, and keeps it sensitive', async () => {
    await v.docs.edit({ fileId: page().recordId }, (e) =>
      e.set(['fields', 'birthDate'], 'spring 2020', { sensitive: true }),
    );
    await edit((e) => e.field('birthDate', null));
    await edit((e) => e.field('birthDate', '2020-04-01'));
    await restoreValues(v, rex, compareVersion(page(), await past(1)));
    expect(page().doc.fields['birthDate']).toMatchObject({ v: 'spring 2020', sensitive: true });
  });

  it('opens sealed values with the key, and refuses without it', async () => {
    await changeType(v, rex, 'family.person');
    const [vaultDoc] = v.model.items('vaultdoc');
    await v.docs.edit({ fileId: vaultDoc?.id ?? '' }, (e) => e.set(['locks'], { v: 1 }));
    fieldLock.value = testFieldLock();
    await edit((e) => e.field('passportNumber', 'X1'));
    await edit((e) => e.field('passportNumber', 'X2'));
    await edit((e) => e.notes('Travels a lot.'));
    const [older, newer] = [await past(1), await past(0)];
    fieldLock.value = null;
    expect(paths(newer)).toEqual(['notes']);
    const [locked] = compareVersion(page(), older);
    if (!locked) throw new Error('a difference expected');
    expect(locked).toMatchObject({ was: { state: 'locked' }, now: { state: 'locked' } });
    await expect(restoreValues(v, rex, [locked])).rejects.toBeInstanceOf(LockedFields);
    fieldLock.value = testFieldLock();
    await restoreValues(v, rex, [locked]);
    const number = () => readField(page(), 'passportNumber');
    paths(older);
    number();
    await settle();
    expect(number()).toEqual({ state: 'value', v: 'X1' });
    expect(page().doc.fields['passportNumber']?.v).toBeNull();
    // Sealed anew, so it is another text, but it says the same.
    expect(paths(older)).toEqual(['notes']);
  });
});

describe('two people edit one record', () => {
  let other: OpenVault;
  beforeEach(async () => {
    await w.share(v.app, ref.id, 'writer', bob);
    other = await openVault(await w.app(bob), { ...ref, role: 'full' });
  });
  const everywhere = async () => {
    await w.clock.advance(2 * MINUTE);
    await Promise.all([v.feed.poll(), other.feed.poll()]);
  };

  it('in different fields, and keep both', async () => {
    await Promise.all([
      editPage(v, rex, (e) => e.field('breed', 'Boxer')),
      editPage(other, rex, (e) => e.field('colour', 'Brown')),
    ]);
    await everywhere();
    for (const at of [v, other]) {
      expect(page(at).doc.fields).toMatchObject({ breed: { v: 'Boxer' }, colour: { v: 'Brown' } });
      expect(at.docs.overruled.value).toEqual([]);
    }
  });

  it('in the same field: the one who lost is told, and can bring the value back', async () => {
    await editPage(v, rex, (e) => e.field('breed', 'Boxer'));
    await w.clock.advance(1000);
    await editPage(other, rex, (e) => e.field('breed', 'Poodle'));
    await everywhere();
    expect(page().doc.fields['breed']?.v).toBe('Poodle');
    expect(other.docs.overruled.value).toEqual([]);
    const [lost] = v.docs.overruled.value;
    if (!lost || !isValuePath(lost.path)) throw new Error('a lost value expected');
    expect(lost).toMatchObject({ path: ['fields', 'breed'], theirs: { by: bob.permissionId } });
    const mine = { path: lost.path, register: lost.mine };
    expect(readPast(page(), mine)).toEqual({ state: 'value', v: 'Boxer' });
    await restoreValues(v, rex, [mine]);
    expect(v.docs.overruled.value).toEqual([]);
    await everywhere();
    expect(page(other).doc.fields['breed']?.v).toBe('Boxer');
  });
});

it('knows the values that people see', () => {
  const known = [['title'], ['type'], ['notes'], ['fields', 'breed']];
  expect(known.every(isValuePath)).toBe(true);
  expect([['archived'], ['order', 'x'], ['fields'], []].some(isValuePath)).toBe(false);
});
