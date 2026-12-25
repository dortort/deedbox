import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { ScopeItem, VaultDoc } from '../vault/formats.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { createPage } from '../vault/ops/pages.ts';
import { TAG } from '../vault/tags.ts';
import { invite } from './members.ts';
import { rosterOf } from './roster.ts';

/**
 * Whoever may edit one shared item can write its content, its tags and its age with their own
 * token of Deedbox. None of that may lead the app of the owner to give or to delete anything else.
 */
const OLD = '2001-01-01T00:00:00.000Z';
const SPEC = {
  name: 'Home',
  pages: [
    { type: 'insurance.home', title: 'House', id: 'house', files: [{ name: 'policy.pdf' }] },
    { type: 'passwords.code', title: 'Safe', id: 'safe', files: [{ name: 'codes.pdf' }] },
  ],
};
const HOUSE: ScopeItem = { kind: 'page', id: 'house', access: 'edit' };

let w: World;
let ann: FakeUser;
let bob: FakeUser;
let ref: VaultRef;
let v: OpenVault;
beforeEach(async () => {
  vi.stubGlobal('document', { baseURI: 'https://deedbox.test/app/' });
  w = world();
  ann = w.person('ann');
  bob = w.person('bob');
  ref = await seedVault(w.google, ann, SPEC);
  v = await w.open(ann, ref);
});
afterEach(() => void vi.unstubAllGlobals());

const idOf = (path: string) => {
  const id = w.file(`Home/${path}`)?.id;
  if (id === undefined) throw new Error(`no ${path}`);
  return id;
};
const inviteBob = (role: 'full' | 'partial', ...scope: ScopeItem[]) =>
  invite(v, { email: bob.email, role, scope, expiresAt: null, pageId: null });

/** Bob with his own token, and not with what the app would let him do. */
async function asBob() {
  await w.pickAll(bob);
  const { drive } = await w.app(bob);
  const retag = async (id: string, tags: Record<string, string>, content?: object) => {
    if (content) {
      await drive.replaceText(id, JSON.stringify(content), 'application/json');
    }
    // Deedbox itself never does this, but Google takes it.
    const url = `https://www.googleapis.com/drive/v3/files/${id}`;
    const headers = { 'content-type': 'application/json' };
    const body = JSON.stringify({ createdTime: OLD, appProperties: tags });
    const answer = await w.google.fetchFor(bob, ['drive.file'])(url, {
      method: 'PATCH',
      headers,
      body,
    });
    expect(answer.ok).toBe(true);
  };
  return { drive, retag };
}

it('is no new vault.json that leads what is added to somebody else', async () => {
  await inviteBob('partial', HOUSE);
  const { retag } = await asBob();
  const real = w.json<VaultDoc>('Home/vault.json');
  const at = { v: idOf('Insurance/House'), t: '2099-01-01T00:00:00.000Z', by: ann.permissionId };
  const folders = Object.fromEntries(Object.keys(real.folders).map((key) => [key, at]));
  await retag(idOf('Insurance/House/policy.pdf'), { [TAG.kind]: 'vaultdoc' }, { ...real, folders });
  for (const device of [v, await w.open(ann, ref)]) {
    await device.feed.poll();
    const id = await createPage(device, { type: 'passwords.code', title: 'New bank PIN' });
    const { recordId } = device.model.pages.peek().get(id) ?? {};
    await device.docs.flush();
    expect(await w.canOpen(bob, recordId ?? '')).toBe(false);
  }
});

it('is no roster, no category and no other record', async () => {
  await inviteBob('partial', HOUSE);
  const { retag } = await asBob();
  const bobIsFull = { [bob.permissionId]: { v: { role: 'full' }, t: OLD, by: '' } };
  const [folder, policy] = [idOf('Insurance/House'), idOf('Insurance/House/policy.pdf')];
  await retag(policy, { [TAG.kind]: 'access' }, { kind: 'access', members: bobIsFull });
  await v.feed.poll();
  expect(rosterOf(v)[bob.permissionId]?.role).toBe('partial');

  await retag(folder, { [TAG.kind]: 'category', [TAG.cat]: 'passwords' });
  await v.feed.poll();
  const pageId = await createPage(v, { type: 'passwords.code', title: 'PIN' });
  expect(await w.canOpen(bob, v.model.pages.peek().get(pageId)?.folderId ?? '')).toBe(false);

  await retag(folder, { [TAG.kind]: 'page', [TAG.id]: 'safe' });
  await retag(policy, { [TAG.kind]: 'record', [TAG.id]: 'safe' }, { kind: 'page', id: 'safe' });
  await v.feed.poll();
  expect(v.model.pages.peek().get('safe')?.folderId).toBe(idOf('Passwords/Safe'));
  expect(v.model.pages.peek().get('safe')?.recordId).toBe(idOf('Passwords/Safe/page.json'));
});
