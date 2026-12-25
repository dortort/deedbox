import { registry } from '@deedbox/registry';
import type { App } from '../app.ts';
import type { DriveItem, NewItem } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import { isMissing, RECHECK_MS } from '../sync/converge.ts';
import type { Json } from '../core/json.ts';
import type { DocRef, Editor } from '../sync/docs.ts';
import { CURRENT_SCHEMA } from '../sync/migrate.ts';
import { live } from '../sync/registers.ts';
import { findTagged } from './find.ts';
import type { AccessDoc, Member, Register, VaultDoc } from './formats.ts';
import { oldestFirst } from './model.ts';
import type { OpenVault } from './open.ts';
import { readTags, TAG, writeTags } from './tags.ts';
import type { Tags } from './tags.ts';

/** Keys of `vault.json.folders` that are not category IDs, with the folder each one is in. */
const SYSTEM_FOLDERS: Record<string, { name: string; parent?: string }> = {
  system: { name: '_system' },
  'system.inbox': { name: 'inbox', parent: 'system' },
  'system.access': { name: 'access', parent: 'system' },
  'system.links': { name: 'links', parent: 'system' },
  'system.activity': { name: 'activity', parent: 'system' },
};

interface FolderSpec {
  key: string;
  name: string;
  tags: Omit<Tags, 'vault'>;
  parent?: string;
}

/** Parents come before what is in them. */
function folderSpecs(): FolderSpec[] {
  return [
    { key: 'inbox', name: 'Inbox', tags: { kind: 'inbox' } },
    ...registry.categories.map(({ id, folder }): FolderSpec => ({
      key: id,
      name: folder,
      tags: { kind: 'category', cat: id },
    })),
    ...Object.entries(SYSTEM_FOLDERS).map(([key, folder]): FolderSpec => ({
      key,
      ...folder,
      tags: { kind: 'system' },
    })),
  ];
}

const DOCUMENTS = ['access', 'links', 'score'] as const;
const KINDS = [...DOCUMENTS, 'activity'] as const;

const activityItem = (v: OpenVault, name: string, id = ''): NewItem => ({
  id,
  name,
  mimeType: 'application/x-ndjson',
  parents: [registerOf(v, 'system.activity')?.v ?? ''],
  appProperties: writeTags({ kind: 'activity', vault: v.id }),
});

function activityName(memberId: string): string {
  return `${memberId}.jsonl`;
}

export function activityFile(v: OpenVault): DriveItem | undefined {
  return v.model.items('activity').find(({ name }) => name === activityName(v.me));
}

function registerOf(v: OpenVault, key: string): Register<string> | undefined {
  return live(v.model.vault.peek()?.folders ?? {})[key];
}

function isComplete(v: OpenVault): boolean {
  const hasFolders = folderSpecs().every(({ key }) => {
    const id = registerOf(v, key)?.v;
    return id && v.model.item(id);
  });
  if (!hasFolders || v.role !== 'owner') return hasFolders;
  return DOCUMENTS.every((kind) => v.model.items(kind).length > 0) && !!activityFile(v);
}

/** Written together with the vault, before anybody else could have written another ID. */
function isOriginal(v: OpenVault, register: Register<string>): boolean {
  const created = registerOf(v, 'inbox')?.t ?? '';
  return Date.parse(register.t) - Date.parse(created) < RECHECK_MS;
}

const partitionOf = (vaultId: string) => `creating/${vaultId}`;

/**
 * Keeps who else a new household belongs to until its roster is saved. Nothing on Drive could tell
 * a later run, should this one be interrupted.
 */
export function keepMembers(
  { cache }: App,
  vaultId: string,
  members: Record<string, Member>,
): Promise<void> {
  const kept = { item: { id: vaultId } as DriveItem, doc: members as unknown as Json };
  return cache.apply(partitionOf(vaultId), { put: [kept], remove: [] });
}

async function keptMembers({ app, id }: OpenVault): Promise<Record<string, Member> | null> {
  const [kept] = await app.cache.loadVault(partitionOf(id));
  return (kept?.doc ?? null) as Record<string, Member> | null;
}

const running = new WeakMap<OpenVault, Promise<void>>();

/**
 * Finishes an interrupted creation and adds the folders of categories the vault does not have yet.
 * Safe to repeat: every ID is written down before anything is made with it. A new category takes
 * more than a minute, because its ID has to be settled between all devices first.
 */
export function completeVault(v: OpenVault): Promise<void> {
  let run = running.get(v);
  if (!run) {
    run = complete(v).finally(() => running.delete(v));
    running.set(v, run);
  }
  return run;
}

async function complete(v: OpenVault): Promise<void> {
  if (v.role === 'partial') return;
  const members = v.role === 'owner' ? await keptMembers(v) : null;
  if (!members && isComplete(v)) return;
  // Before the lock, so that a tab without a token does not hold up another.
  await v.app.auth.token();
  await v.app.locks.run(`vault:${v.id}`, async () => {
    await ensureVaultDoc(v);
    const open = await ensureFolders(v);
    // Only the owner's app has a grant for everything it made. For anybody else a document that
    // seems to be missing may just not be granted yet.
    if (v.role === 'owner') await ensureDocuments(v, members ?? {});
    if (members) await ensureMembers(v, members);
    if (open.length > 0) await settleFolders(v, open);
  });
}

function now(v: OpenVault): number {
  return v.app.clock.now() + v.app.http.serverOffset();
}

/** Resolves when Drive has it, because what comes next relies on it. */
async function saveDoc(v: OpenVault, ref: DocRef, change: (e: Editor) => void): Promise<void> {
  await v.docs.edit(ref, change);
  await savedDoc(v, ref.fileId);
}

async function savedDoc(v: OpenVault, fileId: string): Promise<void> {
  const { auth } = v.app;
  for (;;) {
    await v.docs.flush();
    if (v.docs.state(fileId).peek() === 'saved') return;
    if (auth.state.peek().status === 'active') break;
    await auth.token();
  }
  throw new GoogleError('offline', 0, 'a household document is not saved');
}

async function ensureVaultDoc(v: OpenVault): Promise<void> {
  const { app, feed, model } = v;
  let [item] = model.items('vaultdoc');
  if (!item) {
    await feed.ingest(await findTagged(v, { kind: 'vaultdoc' }));
    [item] = model.items('vaultdoc');
  }
  if (item) return savedDoc(v, item.id);

  const specs = folderSpecs();
  const known = readTags(model.item(v.id)?.appProperties)?.doc;
  const ids = await app.drive.ids(specs.length + KINDS.length + 1);
  const fileId = known ?? ids[specs.length + KINDS.length] ?? '';
  const t = new Date(now(v)).toISOString();
  // Not through `docs.edit`: another device may be at the same point, and merging both would mix
  // their folder IDs. Of two files made under one ID, the first one counts, whole.
  const register = (value: string) => ({ v: value, t, by: v.me });
  const doc: Partial<VaultDoc> = {
    schema: CURRENT_SCHEMA,
    kind: 'vault',
    id: v.id,
    createdAt: t,
    mode: v.driveId ? 'shared-drive' : 'my-drive',
    documents: Object.fromEntries(KINDS.map((kind, i) => [kind, ids[specs.length + i]])),
    name: register(model.item(v.id)?.name ?? ''),
    folders: Object.fromEntries(specs.map(({ key }, i) => [key, register(ids[i] ?? '')])),
  };
  const create = {
    id: fileId,
    name: 'vault.json',
    parents: [v.id],
    mimeType: 'application/json',
    appProperties: writeTags({ kind: 'vaultdoc', vault: v.id }),
  };
  const madeId = await makeDocument(v, create, JSON.stringify(doc));
  if (known === undefined || madeId === known) return;
  // Only the one that the root names counts, and what is in the household belongs to it again.
  await feed.ingest([await app.drive.update(v.id, { appProperties: { [TAG.doc]: madeId } })]);
  const found = await foldersByKey(v);
  const system = await findTagged(v, { kind: 'system' });
  await saveDoc(v, { fileId: madeId }, (e) => {
    const folderIds = new Map([...found].map(([key, [id = '']]) => [key, id]));
    for (const { key, name, tags, parent } of specs) {
      if (tags.kind === 'system') {
        const around = parent === undefined ? v.id : folderIds.get(parent);
        const one = system.find((it) => it.name === name && it.parents?.[0] === around);
        if (one) folderIds.set(key, one.id);
      }
      const id = folderIds.get(key);
      if (id !== undefined) e.set(['folders', key], id);
    }
  });
}

/** Shows what was made, or what was there under its ID, which may be in the trash. */
async function adopt(v: OpenVault, item: DriveItem): Promise<void> {
  const restore = item.trashed && item.capabilities.canTrash;
  await v.feed.ingest([restore ? await v.app.drive.update(item.id, { trashed: false }) : item]);
}

/** Several devices can do this at once. All of them end up with the file of the first. */
async function makeDocument(v: OpenVault, create: NewItem, text: string): Promise<string> {
  const { drive } = v.app;
  let made: DriveItem;
  try {
    made = await drive.createText(create, text);
  } catch (error) {
    if (!isMissing(error)) throw error;
    // The ID of a file that was deleted for good cannot be used again.
    const [id = ''] = await drive.ids(1);
    made = await drive.createText({ ...create, id }, text);
  }
  await adopt(v, made);
  return made.id;
}

/** False when the folder is not there for this person: not granted, or deleted for good. */
async function makeFolder(v: OpenVault, spec: FolderSpec, id: string): Promise<boolean> {
  const { drive } = v.app;
  const parent = spec.parent === undefined ? v.id : registerOf(v, spec.parent)?.v;
  const item = {
    id,
    name: spec.name,
    parents: [parent ?? ''],
    appProperties: writeTags({ ...spec.tags, vault: v.id }),
  };
  try {
    await adopt(v, await drive.createFolder(item));
  } catch (error) {
    if (!isMissing(error)) throw error;
    return false;
  }
  return true;
}

/** Makes what has a settled ID, and returns what still needs one. */
async function ensureFolders(v: OpenVault): Promise<FolderSpec[]> {
  const open: FolderSpec[] = [];
  const ensure = async (spec: FolderSpec) => {
    const register = registerOf(v, spec.key);
    const id = register?.v;
    if (id && v.model.item(id)) return;
    if (!id || !isOriginal(v, register)) {
      open.push(spec);
      return;
    }
    const made = await makeFolder(v, spec, id);
    if (!made && v.role === 'owner') open.push(spec);
  };
  const specs = folderSpecs();
  await Promise.all(specs.filter(({ parent }) => parent === undefined).map(ensure));
  await Promise.all(specs.filter(({ parent }) => parent !== undefined).map(ensure));
  return open;
}

async function ensureDocuments(v: OpenVault, members: Record<string, Member>): Promise<void> {
  const { app, feed, model } = v;
  const isThere = (kind: (typeof KINDS)[number]) =>
    kind === 'activity' ? activityFile(v) !== undefined : model.items(kind).length > 0;
  const missing = KINDS.filter((kind) => !isThere(kind));
  if (missing.length === 0) return;
  // An earlier run may have made them without hearing back from Drive.
  const found = (await Promise.all(missing.map((kind) => findTagged(v, { kind })))).flat();
  if (found.length > 0) await feed.ingest(found);

  const vault = model.vault.peek();
  const fresh = await app.drive.ids(missing.length);
  const make = async (kind: (typeof KINDS)[number], i: number) => {
    if (isThere(kind)) return;
    const isLog = kind === 'activity';
    const isFounder = registerOf(v, 'inbox')?.by === v.me;
    const known = isLog && !isFounder ? undefined : vault?.documents?.[kind];
    const id = known ?? fresh[i] ?? '';
    if (isLog) {
      await makeDocument(v, activityItem(v, activityName(v.me), id), '');
      return;
    }
    const create = {
      id,
      name: `${kind}.json`,
      mimeType: 'application/json',
      parents: [registerOf(v, 'system')?.v ?? ''],
      appProperties: writeTags({ kind, vault: v.id }),
    };
    const t = new Date(now(v)).toISOString();
    const everyone = Object.entries({ ...members, [v.me]: owner(v) });
    const roster = everyone.map(([memberId, member]) => [memberId, { v: member, t, by: v.me }]);
    const doc = {
      schema: CURRENT_SCHEMA,
      kind,
      ...(kind === 'access' && { members: Object.fromEntries(roster) }),
    };
    await makeDocument(v, create, JSON.stringify(doc));
  };
  await Promise.all(missing.map(make));
}

/** Makes the activity files that these people do not have yet. */
export async function ensureLogs(v: OpenVault, memberIds: readonly string[]): Promise<void> {
  await v.feed.ingest(await findTagged(v, { kind: 'activity' }));
  const logs = new Set(v.model.items('activity').map(({ name }) => name));
  const missing = memberIds.map(activityName).filter((name) => !logs.has(name));
  const ids = missing.length > 0 ? await v.app.drive.ids(missing.length) : [];
  await Promise.all(missing.map((name, i) => makeDocument(v, activityItem(v, name, ids[i]), '')));
}

/**
 * The roster may have been made by a device that did not know these people. No invitation makes
 * their activity files, so that is done here.
 */
async function ensureMembers(v: OpenVault, members: Record<string, Member>): Promise<void> {
  await ensureLogs(v, Object.keys(members));
  const access = v.model.items('access')[0]?.id ?? '';
  await saveDoc(v, { fileId: access }, (e) => {
    const known = v.docs.get<AccessDoc>(access)?.members ?? {};
    for (const [id, member] of Object.entries(members)) {
      if (!known[id]) e.set(['members', id], { ...member });
    }
  });
  await v.app.cache.wipe(partitionOf(v.id));
}

function owner(v: OpenVault): Member {
  const state = v.app.auth.state.peek();
  const account = state.status === 'signed-out' ? null : state.account;
  return {
    email: account?.email ?? '',
    name: account?.name ?? '',
    pageId: null,
    role: 'owner',
    scope: [],
    grants: [],
    manifestId: null,
    invitedAt: new Date(now(v)).toISOString(),
    expiresAt: null,
    enforcedBy: null,
  };
}

/** The folders on Drive that could be the one of a key, the oldest first. */
async function foldersByKey(v: OpenVault): Promise<Map<string, string[]>> {
  const byKey = new Map<string, string[]>();
  const add = (key: string, { id, parents }: DriveItem) => {
    // Whoever can edit some folder could tag it as one of these.
    if (parents?.[0] === v.id) byKey.set(key, [...(byKey.get(key) ?? []), id]);
  };
  const [categories, inboxes] = await Promise.all([
    findTagged(v, { kind: 'category' }),
    findTagged(v, { kind: 'inbox' }),
  ]);
  for (const item of categories.toSorted(oldestFirst)) {
    add(item.appProperties?.['vf.cat'] ?? '', item);
  }
  for (const item of inboxes.toSorted(oldestFirst)) add('inbox', item);
  return byKey;
}

/** Folders whose ID is not known, or was written by somebody who may still be at it. */
async function settleFolders(v: OpenVault, specs: FolderSpec[]): Promise<void> {
  const { app, docs, feed, model } = v;
  const fileId = model.items('vaultdoc')[0]?.id ?? '';
  const refresh = () => feed.ingest([fileId]);
  const idOf = (key: string) => registerOf(v, key)?.v;

  await refresh();
  let found = await foldersByKey(v);
  /** Points registers at folders that exist, and gives the others a new ID if `create` is set. */
  const point = async (create: boolean): Promise<boolean> => {
    const wrong = specs.filter(({ key }) => {
      const id = idOf(key);
      if (!id) return true;
      if (found.get(key)?.includes(id)) return false;
      const register = registerOf(v, key);
      const isGone = v.role === 'owner' && register !== undefined && isOriginal(v, register);
      return (found.get(key)?.length ?? 0) > 0 || (create && isGone);
    });
    const without = wrong.filter(({ key }) => !found.get(key)?.length);
    const ids = without.length > 0 ? await app.drive.ids(without.length) : [];
    if (wrong.length > 0) {
      await saveDoc(v, { fileId }, (e) => {
        for (const spec of wrong) {
          const id = found.get(spec.key)?.[0] ?? ids[without.indexOf(spec)] ?? '';
          e.set(['folders', spec.key], id);
        }
      });
    }
    return without.length > 0;
  };

  if (await point(true)) {
    await docs.settled(fileId);
    found = await foldersByKey(v);
  } else {
    const newest = Math.max(
      ...specs.map(({ key }) => Date.parse(registerOf(v, key)?.t ?? '') || 0),
    );
    const wait = newest + RECHECK_MS - now(v);
    const unmade = specs.some(({ key }) => !found.get(key)?.includes(idOf(key) ?? ''));
    if (unmade && wait > 0) {
      await app.clock.sleep(wait);
      await refresh();
      found = await foldersByKey(v);
    }
  }
  await point(false);
  for (const spec of specs) {
    const id = idOf(spec.key);
    if (!id) continue;
    if (found.get(spec.key)?.includes(id)) await feed.ingest([id]);
    else await makeFolder(v, spec, id);
  }
}

/** The ID of a folder of the household. Waits for it when the household is not complete yet. */
export async function householdFolder(v: OpenVault, key: string): Promise<string> {
  const find = () => {
    const id = registerOf(v, key)?.v;
    if (id && v.model.item(id)) return id;
    // A partial member has no vault.json, but may have been given the category.
    if (v.role !== 'partial') return undefined;
    return v.model.items('category').find(({ appProperties }) => appProperties?.['vf.cat'] === key)
      ?.id;
  };
  const known = find();
  if (known) return known;
  await completeVault(v);
  const made = find();
  if (!made) throw new GoogleError('no-access', 404, `no folder for ${key}`);
  return made;
}
