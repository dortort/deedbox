import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { trashRemoved } from '../vault/cleanup.ts';
import type { LinksDoc, ManifestDoc, ScopeItem, ShareLink, VaultDoc } from '../vault/formats.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { createPage } from '../vault/ops/pages.ts';
import { TAG } from '../vault/tags.ts';
import { expireLinks } from './links.ts';
import { listed, reconcileManifests } from './manifests.ts';
import { invite, removeMember } from './members.ts';
import { rosterOf } from './roster.ts';

/**
 * Whoever may edit one shared item can write its content, its tags and its age with their own
 * token of Deedbox. None of that may lead the app of the owner to give or to delete anything else.
 */
const DAY = 86_400_000;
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

it('is no copy of a link, which the job of the owner would delete for good', async () => {
  await inviteBob('partial', HOUSE);
  const { retag } = await asBob();
  const [folder, policy] = [idOf('Insurance/House'), idOf('Insurance/House/policy.pdf')];
  const tags = { [TAG.kind]: 'linkcopy', [TAG.id]: 'x', [TAG.cat]: '', [TAG.type]: '' };
  for (const id of [policy, folder]) await retag(id, tags);
  await w.clock.advance(2 * DAY);
  const later = await w.open(ann, ref);
  await expireLinks(later, new AbortController().signal);
  expect(w.google.files.has(folder)).toBe(true);
  expect(w.google.files.has(policy)).toBe(true);
});

it.each(['as it is', 'tagged as a copy'])(
  'is no copy of a link because the list says so: %s',
  async (how) => {
    await inviteBob('full');
    const { drive, retag } = await asBob();
    const codes = idOf('Passwords/Safe/codes.pdf');
    if (how !== 'as it is') await retag(codes, { [TAG.kind]: 'linkcopy', [TAG.id]: 'x' });
    const forged: ShareLink = {
      sourceFileId: codes,
      name: '',
      copyFileId: codes,
      permissionId: 'none',
      url: '',
      recipient: null,
      passphrase: false,
      createdAt: OLD,
      createdBy: ann.permissionId,
      expiresAt: OLD,
      enforcedBy: 'app',
      status: 'active',
    };
    const register = { v: forged, t: '2027-01-02T00:00:00.000Z', by: ann.permissionId };
    const doc = { ...w.json<LinksDoc>('Home/_system/links.json'), links: { x: register } };
    await drive.replaceText(idOf('_system/links.json'), JSON.stringify(doc), 'application/json');
    const later = await w.open(ann, ref);
    await expireLinks(later, new AbortController().signal);
    await later.docs.flush();
    expect(w.file('Home/Passwords/Safe/codes.pdf')?.id).toBe(codes);
    expect(await w.canOpen(bob, codes)).toBe(true);
    expect(w.json<LinksDoc>('Home/_system/links.json').links['x']?.v?.status).toBe('ended');
  },
);

it.each(['beside the record', 'without the record'])(
  'is no record that has its folder trashed: %s',
  async (how) => {
    const policy = idOf('Insurance/House/policy.pdf');
    await inviteBob('partial', { kind: 'file', id: policy, access: 'edit' });
    if (how === 'without the record') {
      await v.app.drive.delete(idOf('Insurance/House/page.json'));
    }
    const { retag } = await asBob();
    const folder = idOf('Insurance/House');
    const removed = { [folder]: { v: true, t: OLD, by: bob.permissionId } };
    const tags = { [TAG.kind]: 'record', [TAG.id]: 'house' };
    await retag(policy, tags, { schema: 1, kind: 'page', id: 'house', removed });
    const later = await w.open(ann, ref);
    await trashRemoved(later, new AbortController().signal);
    expect(w.google.files.get(folder)?.trashed).toBe(false);
  },
);

describe('the list of a member, in which they have written that it is of somebody else', () => {
  /** What Bob's list says after the app of the owner has brought all of them up to date. */
  async function listAfter(claimed: string): Promise<string[]> {
    const cleo = w.person('cleo');
    await inviteBob('partial', HOUSE);
    const { email } = cleo;
    await invite(v, { email, role: 'full', scope: [], expiresAt: null, pageId: null });
    const { drive } = await asBob();
    const path = `Home/_system/access/${bob.permissionId}.json`;
    const id = w.file(path)?.id ?? '';
    const memberId = claimed === 'cleo' ? cleo.permissionId : claimed;
    const doc = { ...w.json<ManifestDoc>(path), memberId };
    await drive.replaceText(id, JSON.stringify(doc), 'application/json');
    const later = await w.open(ann, ref);
    await reconcileManifests(later);
    await later.docs.flush();
    const listedNow = listed(w.json<ManifestDoc>(path)).map(([item]) => item);
    await removeMember(later, bob.permissionId);
    expect(w.google.files.get(id)?.trashed).toBe(true);
    expect(w.file(`Home/_system/access/${cleo.permissionId}.json`)).toBeDefined();
    return listedNow;
  }

  it.each(['cleo', 'constructor'])(
    'gets nothing more and ends with their access: %s',
    async (as) => {
      const ids = await listAfter(as);
      expect(ids).toContain(idOf('Insurance/House/policy.pdf'));
      expect(ids).not.toContain(idOf('Passwords/Safe'));
      expect(ids).not.toContain(ref.id);
    },
  );
});
