import { FakeGoogle } from '@deedbox/fake-google';
import { expect, it, vi } from 'vitest';
import { openDevice } from '../../test/device.ts';
import type { Json } from '../core/json.ts';
import { testClock, testLocks } from '../core/testing.ts';
import { itemsSignal } from './testing.ts';

type Migrate = typeof import('./migrate.ts');
type Fields = { fields: Record<string, Json> };

/** Schema 2 of this test calls the field `plate` instead of `reg`. */
const steps = {
  1(doc: Json): Json {
    const { reg, ...fields } = (doc as Fields).fields;
    const renamed = reg === undefined ? fields : { ...fields, plate: reg };
    return { ...(doc as object), schema: 2, fields: renamed };
  },
};

/** The sync layer as a build with this schema would load it. */
async function build(schema: 1 | 2) {
  vi.resetModules();
  const real = await vi.importActual<Migrate>('./migrate.ts');
  const migrate = {
    ...real,
    CURRENT_SCHEMA: schema,
    upcast: (doc: Json) => real.upcast(doc, schema, steps),
  };
  vi.doMock('./migrate.ts', () => migrate);
  const { createDocs } = await import('./docs.ts');
  const { createFeed } = await import('./feed.ts');
  vi.doUnmock('./migrate.ts');
  return { createDocs, createFeed, fence: real.fence };
}

it('an older build stops at a migrated record, and its unsaved edit survives the update', async () => {
  const clock = testClock();
  const google = new FakeGoogle({ now: () => clock.now() });
  const ann = google.user('ann@example.com');
  const laptop = await openDevice(google, ann, { clock });
  const browser = { clock, name: 'migrating-phone', locks: testLocks() };
  const phone = await openDevice(google, ann, browser);
  const [vault = '', page = ''] = await laptop.drive.ids(2);
  const appProperties = { 'vf.kind': 'record', 'vf.vault': vault };
  const reg = { v: 'B-1', t: '2026-01-01T00:00:00.000Z', by: 'x' };
  await laptop.drive.createFolder({ id: vault, name: 'Home', parents: ['root'] });
  await laptop.drive.createText(
    { id: page, name: 'page.json', parents: [vault], mimeType: 'application/json', appProperties },
    JSON.stringify({ schema: 1, fields: { reg } }),
  );
  const ref = { id: vault, name: 'Home', driveId: null, role: 'owner' } as const;
  const stored = async () =>
    JSON.parse(await (await laptop.drive.content(page)).text()) as { schema: number } & Fields;

  const [older, newer] = [await build(1), await build(2)];
  const phoneItems = itemsSignal();
  const feed = older.createFeed(phone, ref, phoneItems);
  const phoneDocs = older.createDocs(phone, vault, phoneItems);
  await feed.rebuild();
  phone.drive.replaceText = () => Promise.reject(new Error('the phone never gets this far'));
  await phoneDocs.edit({ fileId: page }, (e) => e.set(['fields', 'reg'], 'B-2'));
  await clock.advance(0);
  expect(older.fence.value).toBe(false);

  const laptopItems = itemsSignal();
  await newer.createFeed(laptop, ref, laptopItems).rebuild();
  const laptopDocs = newer.createDocs(laptop, vault, laptopItems);
  expect(laptopDocs.get<Fields>(page)?.fields).toEqual({ plate: reg });
  await laptopDocs.edit({ fileId: page }, (e) => e.set(['fields', 'colour'], 'red'));
  await clock.advance(0);
  expect(await stored()).toMatchObject({ schema: 2, fields: { plate: reg } });

  await feed.poll();
  expect(older.fence.value).toBe(true);
  const edit = phoneDocs.edit({ fileId: page }, (e) => e.set(['fields', 'reg'], 'B-3'));
  await expect(edit).rejects.toMatchObject({ name: 'NewerSchema' });
  await phoneDocs.flush();
  expect(phoneDocs.state(page).value).toBe('waiting');

  const updated = await build(2);
  const updatedPhone = await openDevice(google, ann, browser);
  await updated.createDocs(updatedPhone, vault, itemsSignal()).flush();
  expect((await stored()).fields).toMatchObject({ plate: { v: 'B-2' }, colour: { v: 'red' } });
  expect((await stored()).fields).not.toHaveProperty('reg');
});
