import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import type { SeedRole, VaultSpec } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { App } from '../app.ts';
import { settle } from '../core/testing.ts';
import { accept } from '../inbox/accept.ts';
import { decision, field } from '../inbox/testing.ts';
import type { ActivityEvent, PageDoc } from '../vault/formats.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { connect, disconnect } from '../vault/ops/connections.ts';
import { createFolder, moveFile, renameFile, setFileType, uploadTo } from '../vault/ops/files.ts';
import { createPage, editPage } from '../vault/ops/pages.ts';
import { flushWhenHidden, householdHistory } from './household.ts';

const MINUTE = 60_000;
const HOUSE: VaultSpec = {
  name: 'Rivers',
  pages: [
    {
      type: 'insurance.vehicle',
      title: 'Family car',
      id: 'car',
      fields: { insurer: 'Harbour Mutual' },
      files: [{ name: 'policy.pdf' }],
    },
    { type: 'family.person', title: 'Sam Rivers', id: 'sam' },
  ],
};

let w: World;
let sam: FakeUser;
beforeEach(() => {
  w = world();
  sam = w.person('sam');
});

async function told(v: OpenVault): Promise<ActivityEvent[]> {
  const history = householdHistory(v);
  await history.refresh();
  expect(history.error.value).toBeNull();
  return (history.entries.value ?? []).map(({ event }) => event);
}

/** What somebody does to `page.json` with a program of their own. */
async function editInDrive(user: FakeUser, v: OpenVault, insurer: string): Promise<void> {
  const { drive } = await w.app(user);
  const { recordId } = v.model.pages.value.get('car') ?? { recordId: '' };
  const doc = JSON.parse(await (await drive.content(recordId)).text()) as PageDoc;
  const t = new Date(w.clock.now()).toISOString();
  doc.fields['insurer'] = { v: insurer, t, by: user.permissionId };
  await drive.replaceText(recordId, JSON.stringify(doc), 'application/json');
}

it('joins the logs of two members and an edit made in Drive', async () => {
  const ref = await seedVault(w.google, sam, HOUSE, { as: 'full' });
  const olive = w.google.user('owner@example.com');
  await w.clock.advance(10 * MINUTE);
  const mine = await w.open(sam, ref);
  const hers = await w.open(olive, { ...ref, role: 'owner' });
  await editPage(mine, 'sam', (e) => e.notes('Hello'));
  await w.clock.advance(MINUTE);
  await createPage(hers, { type: 'property.real-estate', title: 'Lake house', id: 'lake' });
  await w.clock.advance(5 * MINUTE);
  await editInDrive(olive, hers, 'Northwind');
  await w.clock.advance(6 * MINUTE);

  await mine.feed.poll();
  const events = await told(mine);
  expect(events.slice(0, 3)).toMatchObject([
    { type: 'outside.change', page: 'car', by: olive.permissionId },
    { type: 'page.create', page: 'lake', by: olive.permissionId, title: 'Lake house' },
    { type: 'page.update', page: 'sam', by: sam.permissionId, data: { keys: ['notes'] } },
  ]);
  expect(events.filter(({ type }) => type.startsWith('outside.'))).toHaveLength(1);
  await hers.feed.poll();
  expect(await told(hers)).toEqual(events);
});

it('knows an edit again that reached Drive long after it was made', async () => {
  const ref = await seedVault(w.google, sam, HOUSE);
  await w.clock.advance(10 * MINUTE);
  const phone = await w.open(sam, ref);
  // As when the session has ended while somebody was writing.
  let isDown = false;
  const laptop = await w.open(sam, ref, {
    before(r) {
      if (isDown && r.url.includes('/upload/')) throw new TypeError('fetch failed');
    },
  });
  isDown = true;
  await editPage(laptop, 'sam', (e) => e.notes('Hello'));
  await w.clock.advance(15 * MINUTE);
  isDown = false;
  await laptop.docs.flush();
  await w.clock.advance(6 * MINUTE);
  for (const v of [laptop, phone]) {
    await v.feed.poll();
    const events = await told(v);
    expect(events[0]).toMatchObject({
      type: 'page.update',
      page: 'sam',
      data: { keys: ['notes'] },
    });
    expect(events.map(({ type }) => type)).not.toContain('outside.change');
  }

  // What is changed in Drive afterwards still shows.
  await editInDrive(sam, laptop, 'Northwind');
  await w.clock.advance(6 * MINUTE);
  await phone.feed.poll();
  expect((await told(phone))[0]).toMatchObject({ type: 'outside.change', page: 'car' });
});

it('takes nothing that the app itself does for an edit in Drive', async () => {
  const v = await w.open(
    sam,
    await seedVault(w.google, sam, { ...HOUSE, inbox: [{ name: 's.pdf' }] }),
  );
  const [policy, scan] = ['policy.pdf', 's.pdf'].map(
    (name) => [...v.model.files.value.values()].find(({ item }) => item.name === name)?.id ?? '',
  );
  const steps: (() => Promise<unknown>)[] = [
    () => connect(v, 'car', 'sam'),
    () => createFolder(v, 'car', 'Claims'),
    () => moveFile(v, policy ?? '', { to: 'page', pageId: 'sam' }),
    () => setFileType(v, policy ?? '', 'insurance.policy'),
    () => renameFile(v, policy ?? '', 'Old policy.pdf'),
    () =>
      uploadTo(v, { to: 'page', pageId: 'car' }, new File(['x'], 'x.pdf'), { source: 'upload' }),
    () => editPage(v, 'car', (e) => e.title('The car')),
    () => disconnect(v, 'car', 'sam'),
    () => createPage(v, { type: 'family.pet', title: 'Rex' }),
    () =>
      accept(
        v,
        scan ?? '',
        decision({
          place: { create: { type: 'insurance.home', title: 'Home' }, slot: 'policy' },
          company: 'Allianz',
          connections: ['sam'],
          fields: [field('renewalDate', '2028-03-11')],
          reminders: [{ ruleId: 'renewal', title: 'Policy renewal', due: '2028-03-11' }],
        }),
      ),
  ];
  for (const step of steps) {
    await w.clock.advance(4 * MINUTE);
    const state = { isDone: false };
    const done = step().finally(() => (state.isDone = true));
    while (!state.isDone) await w.clock.advance(1000);
    await done;
  }
  await w.clock.advance(6 * MINUTE);
  await v.feed.poll();
  const events = await told(v);
  expect(events.map(({ type }) => type).filter((type) => type.startsWith('outside.'))).toEqual([]);
  // The document is one entry, not one for each step.
  expect(events.slice(0, 2).map(({ type }) => type)).toEqual(['inbox.accept', 'page.create']);
}, 30_000);

describe.each<SeedRole>(['partial-view', 'partial-edit'])('for a member with %s', (as) => {
  it('comes from what Drive says about the items they see', async () => {
    const ref = await seedVault(w.google, sam, HOUSE, { as });
    const olive = w.google.user('owner@example.com').permissionId;
    await w.clock.advance(10 * MINUTE);
    const v = await w.open(sam, ref);
    if (as === 'partial-edit') {
      await editPage(v, 'car', (e) => e.notes('Hello'));
      await w.clock.advance(MINUTE);
      await v.feed.poll();
    }
    const events = await told(v);
    expect(events).toHaveLength(3);
    const byWhom = events.filter(({ page, file }) => page === 'car' && file === undefined);
    expect(byWhom).toMatchObject([
      as === 'partial-edit'
        ? { type: 'outside.change', by: sam.permissionId }
        : { type: 'outside.add', by: olive },
    ]);
  });
});

it('shows a partial member’s edits to a full one', async () => {
  const ref = await seedVault(w.google, sam, HOUSE, { as: 'partial-edit' });
  const olive = w.google.user('owner@example.com');
  await w.clock.advance(10 * MINUTE);
  const mine = await w.open(sam, ref);
  await editPage(mine, 'car', (e) => e.notes('Hello'));
  await w.clock.advance(MINUTE);
  const hers = await w.open(olive, { ...ref, role: 'owner' });
  expect((await told(hers))[0]).toMatchObject({
    type: 'outside.change',
    page: 'car',
    by: sam.permissionId,
  });
});

describe('a long log', () => {
  const many = (by: string, n: number, title: string) =>
    Array.from({ length: n }, (_, i): ActivityEvent => ({
      id: `${title}/${i}`,
      t: new Date(w.clock.now() + i).toISOString(),
      by,
      type: 'page.archive',
      page: 'car',
      title: title.repeat(12_000),
    }));

  it('loses and repeats nothing when it is split while another device appends', async () => {
    const ref = await seedVault(w.google, sam, HOUSE);
    const [phone, laptop] = [await w.open(sam, ref), await w.open(sam, ref)];
    await w.clock.advance(10 * MINUTE);
    const before = (await told(phone)).length;
    const add = (v: OpenVault, title: string) =>
      v.app.cache.apply(v.id, { put: [], remove: [], events: many(v.me, 30, title) });
    await add(phone, 'p');
    await w.clock.advance(1000);
    await add(laptop, 'q');
    phone.log({ type: 'page.restore', page: 'car' });
    laptop.log({ type: 'page.restore', page: 'car' });
    for (let i = 0; i < 20 && phone.model.items('activity').length < 2; i++) {
      await w.clock.advance(MINUTE);
      await phone.feed.poll();
    }
    expect(phone.model.items('activity')).toHaveLength(2);
    await w.clock.advance(5 * MINUTE);
    await phone.feed.poll();
    const events = await told(phone);
    expect(events).toHaveLength(before + 62);
    expect(new Set(events.map(({ id }) => id)).size).toBe(events.length);
  });
});

it('follows what this device does before it is on Drive', async () => {
  const v = await w.open(sam, await seedVault(w.google, sam, HOUSE));
  const history = householdHistory(v);
  const stop = history.follow();
  await w.clock.advance(MINUTE);
  await editPage(v, 'sam', (e) => e.notes('Hello'));
  await w.clock.advance(1000);
  expect(history.entries.value?.[0]?.event).toMatchObject({ type: 'page.update', page: 'sam' });
  stop();
});

it('is sent when the tab is hidden', async () => {
  const ref: VaultRef = await seedVault(w.google, sam, HOUSE);
  const v = await w.open(sam, ref);
  v.app.vault.value = v;
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const app: App = v.app;
  const stop = flushWhenHidden(app, page as unknown as Document);
  await editPage(v, 'sam', (e) => e.notes('Hello'));
  await app.private.log('views.jsonl').append({ id: 'a', t: '2027', by: v.me, type: 'view' });
  await settle();
  const stored = (type: string) =>
    [...w.google.files.values()].some(({ content, name }) => {
      const text = new TextDecoder().decode(content ?? undefined);
      return name.endsWith('.jsonl') && text.includes(`"type":"${type}"`);
    });
  page.dispatchEvent(new Event('visibilitychange'));
  await settle();
  expect([stored('page.update'), stored('view')]).toEqual([false, false]);
  page.visibilityState = 'hidden';
  page.dispatchEvent(new Event('visibilitychange'));
  await settle(200);
  expect([stored('page.update'), stored('view')]).toEqual([true, true]);
  stop();
});
