import { ACCEPTED_TYPES } from '@deedbox/registry/validators.ts';
import type { FakeGoogle, FakeUser } from '@deedbox/fake-google';
import type { FieldValue } from '@deedbox/registry/fields.ts';
import type { Json } from '../src/core/json.ts';
import { settle, testClock } from '../src/core/testing.ts';
import { createLog } from '../src/sync/log.ts';
import type { Member } from '../src/vault/formats.ts';
import { createVault, openVault } from '../src/vault/open.ts';
import type { OpenVault, VaultRef } from '../src/vault/open.ts';
import { uploadTo } from '../src/vault/ops/files.ts';
import type { FileDest } from '../src/vault/ops/files.ts';
import { createPage, editPage } from '../src/vault/ops/pages.ts';
import { writeTags } from '../src/vault/tags.ts';
import { openApp } from './device.ts';

export interface FileSpec {
  name: string;
  mimeType?: string;
  /** Default: a few bytes that differ per file. */
  content?: string | Uint8Array<ArrayBuffer>;
  docType?: string;
}

export interface PageSpec {
  type: string;
  title: string;
  id?: string;
  fields?: Record<string, FieldValue>;
  notes?: string;
  files?: FileSpec[];
}

export interface VaultSpec {
  name: string;
  pages?: PageSpec[];
  inbox?: FileSpec[];
}

export type SeedRole = 'full' | 'partial-view' | 'partial-edit';

/** Files that a spec gives no content must still differ, or they count as duplicates. */
class Seeder {
  #files = 0;
  #v: OpenVault;

  constructor(v: OpenVault) {
    this.#v = v;
  }

  async pages(pages: PageSpec[]): Promise<void> {
    for (const { type, title, id, fields, notes, files = [] } of pages) {
      const rest = { ...(id !== undefined && { id }), ...(fields && { fields }) };
      const pageId = await createPage(this.#v, { type, title, ...rest });
      if (notes !== undefined) await editPage(this.#v, pageId, (e) => e.notes(notes));
      await this.files({ to: 'page', pageId }, files);
    }
  }

  async files(dest: FileDest, files: FileSpec[]): Promise<void> {
    for (const { name, mimeType, content, docType } of files) {
      const bytes = content ?? `${name} ${(this.#files += 1)}`;
      const file = new File([bytes], name, { type: mimeType ?? typeOf(name) });
      const type = docType === undefined ? {} : { docType };
      await uploadTo(this.#v, dest, file, { source: 'upload', ...type });
    }
  }
}

function typeOf(name: string): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return ACCEPTED_TYPES.find((type) => type.ext.includes(ext))?.mime ?? 'application/octet-stream';
}

/** Gives `user` what an invitation gives, and what they would then pick. */
async function addMember(
  v: OpenVault,
  google: FakeGoogle,
  user: FakeUser,
  as: SeedRole,
): Promise<void> {
  const { drive } = v.app;
  const role = as === 'full' ? 'full' : 'partial';
  const access = as === 'partial-view' ? 'view' : 'edit';
  const folderOf = (key: string) => v.model.vault.peek()?.folders[key]?.v ?? '';
  const share = async (itemId: string, permission: 'reader' | 'writer') => {
    const { id } = await drive.permissions.create(itemId, {
      type: 'user',
      role: permission,
      emailAddress: user.email,
      notify: false,
    });
    return { itemId, permissionId: id };
  };
  const member: Member = {
    email: user.email,
    name: user.email.slice(0, user.email.indexOf('@')),
    pageId: null,
    role,
    scope: [],
    grants: [],
    manifestId: null,
    invitedAt: new Date(v.app.clock.now()).toISOString(),
    expiresAt: null,
    enforcedBy: null,
  };
  const items = new Map<string, { kind: string; pageId: string | null }>();
  if (role === 'full') {
    await drive.createText(
      {
        name: `${user.permissionId}.jsonl`,
        parents: [folderOf('system.activity')],
        mimeType: 'application/x-ndjson',
        appProperties: writeTags({ kind: 'activity', vault: v.id }),
      },
      '',
    );
    member.grants = [await share(v.id, 'writer')];
  } else {
    const { files, pages } = v.model;
    for (const page of pages.peek().values()) {
      const { id: pageId, folderId, recordId } = page;
      if (folderId === null) continue;
      member.scope.push({ kind: 'page', id: pageId, access });
      member.grants.push(await share(folderId, access === 'view' ? 'reader' : 'writer'));
      items.set(folderId, { kind: 'page', pageId });
      items.set(recordId, { kind: 'record', pageId });
    }
    for (const { id, pageId } of files.peek().values()) {
      if (pageId !== null) items.set(id, { kind: 'file', pageId });
    }
    const [manifestId = ''] = await drive.ids(1);
    member.manifestId = manifestId;
    const create = {
      name: `${user.permissionId}.json`,
      parents: [folderOf('system.access')],
      mimeType: 'application/json',
      appProperties: writeTags({ kind: 'manifest', vault: v.id }),
    };
    const base = { kind: 'manifest', vaultId: v.id, memberId: user.permissionId };
    await v.docs.edit({ fileId: manifestId, create, base }, (e) => {
      e.set(['vaultName'], v.model.vault.peek()?.name.v ?? '');
      e.set(['role'], role);
      e.set(['locked'], false);
      for (const [id, item] of items) e.set(['items', id], item);
    });
    await v.docs.flush();
    member.grants.push(await share(manifestId, 'writer'));
    items.set(manifestId, { kind: 'manifest', pageId: null });
  }
  const [roster] = v.model.items('access');
  await v.docs.edit({ fileId: roster?.id ?? '' }, (e) =>
    e.set(['members', user.permissionId], member as unknown as Json),
  );
  await v.docs.flush();
  const granted =
    role === 'partial'
      ? [...items.keys()]
      : [...google.files.values()].filter(({ space }) => space === 'drive').map(({ id }) => id);
  google.grant(user, granted);
}

/**
 * Made by the app itself, so a seed is always in the format of this build. With `as`, another person owns the vault and `user` is a member with that role.
 */
export async function seedVault(
  google: FakeGoogle,
  user: FakeUser,
  spec: VaultSpec,
  o: { as?: SeedRole } = {},
): Promise<VaultRef> {
  // Playwright and scripts run this in Node.
  // @ts-expect-error: the export map of the package hides its types.
  if (!('indexedDB' in globalThis)) await import('fake-indexeddb/auto');
  const owner = o.as ? google.user('owner@example.com', { name: 'Olive Owner' }) : user;
  // The clock of the fake, which a test may have set to any day.
  const about = await google.fetchFor(owner, ['drive.file'])(
    'https://www.googleapis.com/drive/v3/about?fields=user',
  );
  const clock = testClock(Date.parse(about.headers.get('Date') ?? ''));
  const app = await openApp(google, owner, { clock, name: `seed-${crypto.randomUUID()}` });
  const ref = await createVault(app, { name: spec.name });
  const v = await openVault(app, ref);
  const seeder = new Seeder(v);
  await seeder.pages(spec.pages ?? []);
  await seeder.files({ to: 'inbox' }, spec.inbox ?? []);
  await v.docs.flush();
  if (o.as) await addMember(v, google, user, o.as);

  // Events are written without anybody waiting for them, and sent after a while.
  await settle();
  const log = v.model.items('activity').find(({ name }) => name === `${v.me}.jsonl`);
  if (log) await createLog(app, { fileId: log.id, vaultId: v.id, space: 'drive' }).flush();
  v.feed.stop();
  if (!o.as) return ref;
  return { ...ref, role: o.as === 'full' ? 'full' : 'partial' };
}
