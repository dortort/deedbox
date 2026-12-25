import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { testFieldLock } from '../../../test/fieldLock.ts';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import { fieldLock, readAccountNumber } from '../fieldLock.ts';
import type { Page } from '../model.ts';
import type { VaultRef } from '../open.ts';
import { createVault } from '../open.ts';
import type { OpenVault } from '../open.ts';
import { trashFolder, uploadTo } from './files.ts';
import { createPage, editPage } from './pages.ts';
import {
  accountsOf,
  billsFolderOf,
  ensureBillsFolder,
  filesIn,
  looseFiles,
  moveBills,
  removeAccount,
  saveAccount,
  seesBillsOf,
} from './accounts.ts';

const ID = 'account-1';
const ENTRY = { name: 'Electricity', serviceType: 'Electricity', notes: '' };
const INPUT = { ...ENTRY, number: '99 1234' };

let w: World;
let ann: FakeUser;
let ref: VaultRef;
let v: OpenVault;
let kent: string;
const pageOf = (at = v, id = kent) => {
  const page = at.model.pages.value.get(id);
  if (!page) throw new Error('no page');
  return page;
};
const accountIn = (page: Page, id = ID) => {
  const account = accountsOf(page).find((found) => found.id === id);
  if (!account) throw new Error('no account');
  return account;
};
const saved = () => w.clock.advance(120_000);
const upload = (name: string, dest: object = {}) =>
  uploadTo(v, { to: 'page', pageId: kent, ...dest }, new File([name], name), { source: 'upload' });
const inside = () => w.tree('Home/Contacts/Kent Energy').map((path) => path.slice(26));

beforeEach(async () => {
  w = world();
  ann = w.person('ann');
  ref = await createVault(await w.app(ann), { name: 'Home' });
  v = await w.open(ann, ref);
  kent = await createPage(v, { type: 'contacts.company', title: 'Kent Energy' });
  await saved();
});
afterEach(() => {
  fieldLock.value = null;
});

describe('saveAccount', () => {
  it('writes the entry, its number and a folder for its bills', async () => {
    await saveAccount(v, kent, ID, INPUT);
    await saved();
    const account = accountIn(pageOf());
    expect(account).toMatchObject({ id: ID, name: 'Electricity', serviceType: 'Electricity' });
    expect(readAccountNumber(pageOf(), ID)).toEqual({ state: 'value', v: '99 1234' });
    expect(pageOf().doc.accountNumbers[ID]?.sensitive).toBe(true);
    expect(inside()).toEqual(['', 'Electricity', 'page.json']);
    expect(billsFolderOf(v, kent, account)).toMatchObject({ accountId: ID, name: 'Electricity' });
  });

  it('forgets which bill the account was made from once somebody edits it', async () => {
    const [folderId = ''] = await v.app.drive.ids(1);
    const made = { ...ENTRY, folderId, from: 'may' };
    await editPage(v, kent, (e) => e.account(ID, made));
    // The folder is made with the first bill, and somebody else may have trashed it.
    await ensureBillsFolder(v, kent, ID);
    await trashFolder(v, folderId);
    await ensureBillsFolder(v, kent, ID);
    expect(accountIn(pageOf()).folderId).not.toBe(folderId);
    expect(accountIn(pageOf()).from).toBe('may');
    await saveAccount(v, kent, ID, { ...ENTRY, notes: 'Paperless' });
    expect(accountIn(pageOf())).not.toHaveProperty('from');
  });

  it('keeps the number that was not changed, and clears one that was emptied', async () => {
    await saveAccount(v, kent, ID, INPUT);
    await saveAccount(v, kent, ID, { ...ENTRY, notes: 'Paperless' });
    expect(accountsOf(pageOf())[0]?.notes).toBe('Paperless');
    expect(readAccountNumber(pageOf(), ID)).toMatchObject({ v: '99 1234' });
    await saveAccount(v, kent, ID, { ...INPUT, number: '' });
    expect(readAccountNumber(pageOf(), ID)).toEqual({ state: 'empty' });
  });

  it('renames the folder with the account, but not one with a name of its own', async () => {
    await saveAccount(v, kent, ID, INPUT);
    await saveAccount(v, kent, ID, { ...INPUT, name: 'Power' });
    expect(inside()).toContain('Power');
    const [account] = accountsOf(pageOf());
    await v.app.drive.update(account?.folderId ?? '', { name: 'Old bills' });
    await v.feed.poll();
    await saveAccount(v, kent, ID, { ...INPUT, name: 'Electricity' });
    expect(inside()).toContain('Old bills');
  });

  it.each([true, false])(
    'makes the folder once when it is repeated after any lost request (answered: %s)',
    async (answered) => {
      let isDead = true;
      for (let n = 1; isDead; n++) {
        const id = `${ID}-${n}`;
        const input = { ...INPUT, name: `Account ${n}` };
        const connection = w.dying(n, answered);
        connection.state.armed = false;
        const broken = await w.open(ann, ref, connection);
        await broken.feed.poll();
        connection.state.armed = true;
        await saveAccount(broken, kent, id, input).catch(() => {});
        isDead = connection.state.dead;
        connection.state.armed = connection.state.dead = false;
        await saveAccount(broken, kent, id, input);
        await saved();
        broken.feed.stop();
        await v.feed.poll();
        expect(inside().filter((name) => name === `Account ${n}`)).toHaveLength(1);
        const account = accountIn(pageOf(), id);
        expect(billsFolderOf(v, kent, account)?.id).toBe(account.folderId);
      }
    },
    60_000,
  );
});

describe('bills', () => {
  beforeEach(() => saveAccount(v, kent, ID, INPUT));

  it('move from the record into the folder, once', async () => {
    const may = await upload('May.pdf');
    await w.clock.advance(1000);
    const june = await upload('June.pdf');
    expect(looseFiles(v, pageOf()).map(({ id }) => id)).toEqual([june, may]);
    await moveBills(v, kent, ID, [may, june]);
    await moveBills(v, kent, ID, [may]);
    await saved();
    expect(inside()).toEqual([
      '',
      'Electricity',
      'Electricity/June.pdf',
      'Electricity/May.pdf',
      'page.json',
    ]);
    const folderId = accountsOf(pageOf())[0]?.folderId ?? '';
    expect(filesIn(v, folderId).map(({ id }) => id)).toEqual([june, may]);
    expect(looseFiles(v, pageOf())).toEqual([]);
    expect(pageOf().doc.files[may]?.v?.source).toBe('upload');
  });

  it('get a new folder when the old one is in the trash or deleted for good', async () => {
    const first = accountsOf(pageOf())[0]?.folderId ?? '';
    await trashFolder(v, first);
    await saved();
    const second = await ensureBillsFolder(v, kent, ID);
    expect(second).not.toBe(first);
    await v.app.drive.delete(second);
    await v.feed.poll();
    const may = await upload('May.pdf');
    await moveBills(v, kent, ID, [may]);
    const third = accountsOf(pageOf())[0]?.folderId ?? '';
    expect(new Set([first, second, third]).size).toBe(3);
    expect(filesIn(v, third).map(({ id }) => id)).toEqual([may]);
    await expect(ensureBillsFolder(v, kent, 'gone')).rejects.toMatchObject({ kind: 'no-access' });
  });

  it('are all in view, also when somebody has put one in the trash in Google Drive', async () => {
    const may = await upload('May.pdf');
    const [account] = accountsOf(pageOf());
    const isSeen = () => account && seesBillsOf(v, pageOf(), account);
    expect(isSeen()).toBe(true);
    await v.app.drive.update(may, { trashed: true });
    await v.feed.poll();
    expect(v.model.files.value.has(may)).toBe(false);
    expect(isSeen()).toBe(true);
    await editPage(v, kent, (e) => e.file('unpicked', { addedBy: 'bob' }));
    expect(isSeen()).toBe(false);
  });

  it('stay when the account is removed', async () => {
    const may = await upload('May.pdf');
    await moveBills(v, kent, ID, [may]);
    const folderId = accountsOf(pageOf())[0]?.folderId ?? '';
    await removeAccount(v, kent, ID);
    await saved();
    expect(accountsOf(pageOf())).toEqual([]);
    expect(readAccountNumber(pageOf(), ID)).toEqual({ state: 'empty' });
    expect(inside()).toContain('Electricity/May.pdf');
    expect(v.model.folders.value.get(folderId)?.accountId).toBeNull();
    expect(looseFiles(v, pageOf()).map(({ id }) => id)).toEqual([may]);
  });
});

it('a number is sealed when sensitive details are locked', async () => {
  const [vaultDoc] = v.model.items('vaultdoc');
  await v.docs.edit({ fileId: vaultDoc?.id ?? '' }, (e) => e.set(['locks'], { v: 1, kid: 'k1' }));
  await expect(saveAccount(v, kent, ID, INPUT)).rejects.toMatchObject({ name: 'LockedFields' });
  fieldLock.value = testFieldLock();
  await saveAccount(v, kent, ID, INPUT);
  await saved();
  expect(JSON.stringify(w.json('Home/Contacts/Kent Energy/page.json'))).not.toContain('99 1234');
  fieldLock.value = null;
  expect(readAccountNumber(pageOf(), ID)).toEqual({ state: 'locked' });
  await saveAccount(v, kent, ID, { ...ENTRY, notes: 'Paperless' });
  expect(accountsOf(pageOf())[0]?.notes).toBe('Paperless');
});

describe('as a member', () => {
  const spec = { name: 'Home', pages: [{ type: 'contacts.company', title: 'Kent', id: 'kent' }] };
  const openAs = async (as: SeedRole) => {
    w = world();
    const bob = w.person('bob');
    return w.open(bob, await seedVault(w.google, bob, spec, { as }));
  };

  it.each(['full', 'partial-edit'] as const)('%s can keep accounts', async (as) => {
    const at = await openAs(as);
    await saveAccount(at, 'kent', ID, INPUT);
    await saved();
    const account = accountIn(pageOf(at, 'kent'));
    expect(billsFolderOf(at, 'kent', account)?.name).toBe('Electricity');
    expect(readAccountNumber(pageOf(at, 'kent'), ID)).toMatchObject({ v: '99 1234' });
  });

  it('partial-view sees them and changes nothing', async () => {
    w = world();
    const bob = w.person('bob');
    const shared = await seedVault(w.google, bob, spec, { as: 'partial-view' });
    const owner = await w.open(w.google.user('owner@example.com'), { ...shared, role: 'owner' });
    await saveAccount(owner, 'kent', ID, INPUT);
    await saved();
    const at = await w.open(bob, shared);
    await w.clock.advance(5000);
    expect(accountIn(pageOf(at, 'kent')).name).toBe('Electricity');
    const before = w.tree();
    await expect(saveAccount(at, 'kent', ID, INPUT)).rejects.toMatchObject({ kind: 'no-access' });
    await expect(removeAccount(at, 'kent', ID)).rejects.toMatchObject({ kind: 'no-access' });
    expect(w.tree()).toEqual(before);
  });
});
