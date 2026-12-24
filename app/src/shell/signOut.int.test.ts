import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeviceOptions } from '../../test/device.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { App } from '../app.ts';
import { deferred, testLocks } from '../core/testing.ts';
import type { GoogleError } from '../google/http.ts';
import { uploadFile } from '../google/upload.ts';
import { openDb } from '../store/db.ts';
import { openContent } from '../vault/content.ts';
import { createVault } from '../vault/open.ts';
import type { OpenVault } from '../vault/open.ts';
import { uploadTo } from '../vault/ops/files.ts';
import { createPage, editPage } from '../vault/ops/pages.ts';
import { createHouseholds } from './households.ts';

const MINUTE = 60_000;

let w: World;
let ann: FakeUser;
let bob: FakeUser;
let names = 0;
beforeEach(() => {
  w = world();
  ann = w.person('ann');
  bob = w.person('bob');
});

/** What a promise is rejected with, for a test that has more to do before it looks. */
const reasonOf = (work: Promise<unknown>) =>
  work.then(
    () => 'nothing',
    (error: GoogleError) => error.reason,
  );

/** A tab as `boot` starts it, with its household open. */
async function tab(o: Partial<DeviceOptions> = {}) {
  const app = await w.app(ann, o);
  const households = createHouseholds(app);
  if ((await app.cache.session.get())?.vaultId === null) {
    await households.open(await createVault(app, { name: 'Home' }));
  }
  await w.clock.advance(MINUTE);
  const v = app.vault.peek();
  if (!v) throw new Error('no household is open');
  return { app, households, v };
}

async function page(v: OpenVault): Promise<string> {
  const id = await createPage(v, { type: 'family.person', title: 'Bee' });
  await w.clock.advance(3 * MINUTE);
  return id;
}

async function left(app: App): Promise<string[]> {
  const db = await openDb(app.cache.name);
  const found: string[] = [];
  for (const store of db.objectStoreNames) if (await db.count(store)) found.push(store);
  db.close();
  return found;
}

/** Holds back the requests that match, until the test lets them go. */
function gate(matches: (r: Request) => boolean) {
  const { promise, resolve } = deferred();
  let isOn = false;
  let count = 0;
  return {
    on: () => void (isOn = true),
    open: resolve,
    waiting: () => count,
    hold: async (r: Request) => {
      if (!isOn || !matches(r)) return;
      count += 1;
      await promise;
    },
  };
}

describe('signing out in one tab', () => {
  it('signs out the others, which keep and write nothing', async () => {
    const o = { name: `out-${(names += 1)}`, locks: testLocks() };
    const [one, two] = [await tab(o), await tab(o)];
    const bee = await page(two.v);
    two.app.auth.invalidate(await two.app.auth.token());
    const waiting = reasonOf(two.app.auth.token());
    await one.households.signOut();
    await w.clock.advance(0);
    expect(await waiting).toBe('signed-out');
    expect(two.app.auth.state.value.status).toBe('signed-out');
    expect(two.app.vault.value).toBeNull();
    expect(two.households.phase.value.kind).toBe('closed');
    await editPage(two.v, bee, (e) => e.notes('late')).catch(() => {});
    await two.v.feed.rebuild().catch(() => {});
    await w.clock.advance(5 * MINUTE);
    expect(await left(two.app)).toEqual([]);
  });

  it('leaves the others usable for the next person', async () => {
    const who = [ann];
    const o = { name: `out-${(names += 1)}`, locks: testLocks(), account: () => who[0] ?? bob };
    const [one, two] = [await tab(o), await tab(o)];
    await one.households.signOut();
    await w.clock.advance(0);
    who.shift();
    await two.app.auth.signIn();
    await w.clock.advance(0);
    expect(two.households.phase.value).toEqual({ kind: 'create', vaults: [] });
    expect(two.app.auth.state.value).toMatchObject({ account: { memberId: bob.permissionId } });
    expect(one.app.auth.state.value.status).toBe('signed-out');
  });
});

describe('work that is under way at the sign-out', () => {
  it('a document that is being opened does not reach the device', async () => {
    const held = gate((r) => r.url.includes('alt=media'));
    const { app, households, v } = await tab({ after: held.hold });
    const o = { source: 'upload' } as const;
    const id = await uploadTo(v, { to: 'inbox' }, new File(['secret'], 'a.pdf'), o);
    held.on();
    const opening = reasonOf(openContent(v, id));
    await w.clock.advance(0);
    expect(held.waiting()).toBe(1);
    await households.signOut();
    held.open();
    expect(await opening).toBe('signed-out');
    await w.clock.advance(MINUTE);
    expect(await left(app)).toEqual([]);
  });

  it('an edit that is being saved does not either', async () => {
    const held = gate((r) => r.url.includes('/upload/'));
    const { app, households, v } = await tab({ after: held.hold });
    const bee = await page(v);
    held.on();
    await editPage(v, bee, (e) => e.notes('x'));
    await w.clock.advance(0);
    expect(held.waiting()).toBe(1);
    await households.signOut();
    held.open();
    await w.clock.advance(2 * MINUTE);
    expect(await left(app)).toEqual([]);
  });

  it('an upload stops', async () => {
    const held = gate((r) => r.method === 'PUT');
    const { app, households, v } = await tab({ before: held.hold });
    held.on();
    const parents = [v.id];
    const upload = uploadFile(app.upload, { name: 'a', parents }, new File(['x'], 'a'), {});
    const stopped = reasonOf(upload);
    await w.clock.advance(0);
    await households.signOut();
    held.open();
    expect(await stopped).toBe('signed-out');
  });

  it('nothing of one person is sent or kept as the next', async () => {
    const who = [ann];
    const sent: string[] = [];
    const held = gate((r) => r.url.includes('alt=media'));
    const { app, v } = await tab({
      account: () => who[0] ?? bob,
      before: (r) => void sent.push(`${r.method} ${r.headers.get('Authorization') ?? ''}`),
      after: held.hold,
    });
    const id = await page(v);
    const record = v.model.pages.value.get(id)?.recordId ?? '';
    held.on();
    const reading = reasonOf(app.drive.content(record));
    await w.clock.advance(0);
    app.auth.invalidate(await app.auth.token());
    const waiting = reasonOf(app.drive.get(record));
    who.shift();
    await app.auth.signIn();
    held.open();
    expect(await Promise.all([reading, waiting])).toEqual(['signed-out', 'signed-out']);
    await editPage(v, id, (e) => e.notes('late')).catch(() => {});
    await w.clock.advance(2 * MINUTE);
    expect(await app.cache.loadVault(v.id)).toEqual([]);
    expect(await app.cache.outbox(v.id)).toEqual([]);
  });
});

it('counts the edits that wait in a household the person has left, too', async () => {
  let isRefused = false;
  const { app, households, v } = await tab({
    before() {
      if (isRefused) throw new TypeError('fetch failed');
    },
  });
  const bee = await page(v);
  const lake = await createVault(app, { name: 'Lake house' });
  await w.clock.advance(3 * MINUTE);
  expect(await households.unsaved()).toBe(0);
  isRefused = true;
  await editPage(v, bee, (e) => e.notes('Not sent'));
  await w.clock.advance(0);
  expect(await households.unsaved()).toBe(1);
  await households.open(lake);
  expect(app.vault.peek()?.id).toBe(lake.id);
  expect(await households.unsaved()).toBe(1);
});
