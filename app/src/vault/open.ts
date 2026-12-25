import { computed, effect, signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { App } from '../app.ts';
import { uuid } from '../core/ids.ts';
import type { Json } from '../core/json.ts';
import { online } from '../core/online.ts';
import type { DriveItem } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import { createDocs } from '../sync/docs.ts';
import type { Docs, Items } from '../sync/docs.ts';
import { createFeed, unlessRefused } from '../sync/feed.ts';
import type { Feed } from '../sync/feed.ts';
import { showCached } from '../sync/items.ts';
import { createLog } from '../sync/log.ts';
import type { Log } from '../sync/log.ts';
import { fence } from '../sync/migrate.ts';
import { activityFile, completeVault, keepMembers } from './bootstrap.ts';
import { collect, getReachable } from './find.ts';
import type { AccessDoc, ActivityEvent, ManifestDoc, Member, PrefsDoc } from './formats.ts';
import { createModel } from './model.ts';
import type { Model } from './model.ts';
import { prefsOf } from './privateStore.ts';
import { readTags, tagQuery, writeTags } from './tags.ts';

export interface VaultRef {
  id: string;
  name: string;
  driveId: string | null;
  role: 'owner' | 'full' | 'partial';
  /** This person has left it, although Google Drive still lets them open it. */
  left?: true;
}

export interface OpenVault {
  app: App;
  id: string;
  driveId: string | null;
  me: string;
  role: 'owner' | 'full' | 'partial';
  model: Model;
  docs: Docs;
  feed: Feed;
  log(e: {
    /** Given for what several devices may finish and report, so that readers count it once. */
    id?: string;
    /** Who has caused it, if not the person here. */
    by?: string;
    type: string;
    page?: string;
    file?: string;
    created?: string[];
    data?: Record<string, Json>;
  }): void;
  editable: ReadonlySignal<boolean>;
}

function memberOf(app: App): string {
  const state = app.auth.state.peek();
  if (state.status === 'signed-out') throw new GoogleError('unauthorized', 401, 'signed-out');
  return state.account.memberId;
}

const LEFT = 'left.';
const leftKey = (vaultId: string) => LEFT + vaultId;

const hasLeft = (prefs: PrefsDoc | undefined, vaultId: string): boolean =>
  prefs?.ui?.[leftKey(vaultId)]?.v === true;

export const leftVaults = (prefs: PrefsDoc | undefined): string[] =>
  Object.entries(prefs?.ui ?? {}).flatMap(([key, { v }]) =>
    v === true && key.startsWith(LEFT) ? [key.slice(LEFT.length)] : [],
  );

const leftMark = (prefs: PrefsDoc | undefined, vaultId: string) =>
  hasLeft(prefs, vaultId) && { left: true as const };

/** Drive goes on listing a household that somebody has left, so their preferences must say it. */
export function markLeft(app: App, vaultId: string): Promise<void> {
  return prefsOf(app).edit((e) => e.set(['ui', leftKey(vaultId)], true));
}

/** For whoever follows an invitation again. Opening it says so only on a device without a copy. */
export async function markReturned(app: App, vaultId: string): Promise<void> {
  const prefs = prefsOf(app);
  if (!hasLeft(await prefs.load(), vaultId)) return;
  await prefs.edit((e) => e.del(['ui', leftKey(vaultId)]));
}

/**
 * The households this person can open, the one opened last first. The ones they have left are among
 * them, for whoever follows an invitation again.
 */
export async function findVaults(app: App): Promise<VaultRef[]> {
  const me = memberOf(app);
  const tagged = (kind: 'vault' | 'manifest') => collect(app.drive.list(tagQuery({ kind })));
  const [prefs, roots, manifests] = await Promise.all([
    // The list from Drive is enough to go on with.
    prefsOf(app)
      .load()
      .catch(() => undefined),
    tagged('vault'),
    tagged('manifest'),
  ]);
  const known = prefs?.vaults ?? {};
  const refs = new Map<string, VaultRef>();
  const addRoot = (root: DriveItem) => {
    const { id, name, driveId = null, ownedByMe, capabilities } = root;
    const wasOwner = known[id]?.v?.role === 'owner';
    const role = ownedByMe || wasOwner ? 'owner' : capabilities.canEdit ? 'full' : 'partial';
    refs.set(id, { id, name, driveId, role, ...leftMark(prefs, id) });
  };
  for (const root of roots) addRoot(root);

  const addManifest = async (item: DriveItem) => {
    const id = readTags(item.appProperties)?.vault;
    if (id === undefined || refs.has(id) || item.name !== `${me}.json`) return;
    const doc = JSON.parse(await (await app.drive.content(item.id)).text()) as ManifestDoc;
    if (doc.memberId !== me) return;
    refs.set(id, {
      id,
      name: doc.vaultName.v ?? '',
      driveId: item.driveId ?? null,
      role: 'partial',
      ...leftMark(prefs, id),
    });
  };
  await Promise.all(manifests.map(addManifest));

  // A list of one's own files leaves out a shared drive that was not opened on this account yet.
  const others = Object.entries(known).filter(([id, entry]) => !entry.del && !refs.has(id));
  const elsewhere = others.map(([id]) => id);
  for (const root of await getReachable(app.drive, elsewhere)) addRoot(root);

  const opened = ({ id }: VaultRef) => known[id]?.v?.lastOpenedAt ?? '';
  return [...refs.values()].toSorted((a, b) =>
    opened(a) === opened(b) ? a.name.localeCompare(b.name) : opened(a) > opened(b) ? -1 : 1,
  );
}

/** `members` are people who already have access, as everybody in a shared drive has. */
export async function createVault(
  current: App,
  o: { name: string; parentId?: string; members?: Record<string, Member> },
): Promise<VaultRef> {
  const app = forSession(current);
  const parent = o.parentId === undefined ? null : await app.drive.get(o.parentId);
  const driveId = parent?.driveId ?? null;
  // Taken first, so that the new household opens from the cache and the first poll finds the rest.
  // Without it, that poll lists everything once.
  const cursor = await unlessRefused(driveId, () => app.drive.startPageToken(driveId ?? undefined));
  const [id = '', doc = ''] = await app.drive.ids(2);
  if (o.members) await keepMembers(app, id, o.members);
  const root = await app.drive.createFolder({
    id,
    name: o.name,
    parents: [parent?.id ?? 'root'],
    appProperties: writeTags({ kind: 'vault', vault: id, doc }),
  });
  const rebuiltAt = new Date(app.clock.now()).toISOString();
  const at = cursor !== null && { cursor, rebuiltAt };
  await app.cache.apply(id, { put: [{ item: root }], remove: [], ...at });
  const ref: VaultRef = { id, name: o.name, driveId, role: 'owner' };
  const v = await assemble(app, ref);
  try {
    await completeVault(v);
  } finally {
    v.feed.stop();
  }
  return ref;
}

export async function openVault(current: App, ref: VaultRef): Promise<OpenVault> {
  const app = forSession(current);
  const wasHere = (await app.cache.cursor(ref.id)) !== null;
  const v = await assemble(app, ref);
  void v.docs.flush().catch(() => {});
  // What is missing is made in the background. Whoever needs a folder before that waits for it.
  void completeVault(v).catch(() => {});
  void remember(v, wasHere).catch(() => {});
  return v;
}

/** The household of one person must not follow into the session of the next. */
function forSession(app: App): App {
  return { ...app, cache: app.cache.pin() };
}

/** From the cache, or from Drive when the cache does not know the household. */
async function assemble(app: App, ref: VaultRef): Promise<OpenVault> {
  const me = memberOf(app);
  const items: Items = signal(new Map());
  const feed = createFeed(app, ref, items);
  try {
    await showCached(app.cache, ref.id, items);
    const model = createModel(items, ref.id, me);
    const isKnown = () => model.item(ref.id) !== undefined || ownManifest(model) !== null;
    if (!isKnown()) await feed.rebuild();
    if (!isKnown()) throw new GoogleError('no-access', 404, 'household not found');

    const role = roleOf(model, ref, me);
    const v: OpenVault = {
      app,
      id: ref.id,
      driveId: ref.driveId,
      me,
      role,
      model,
      docs: createDocs(app, ref.id, items, (fileId) => {
        const page = [...model.pages.peek().values()].find(({ recordId }) => recordId === fileId);
        // Or the history would take it for a change that was made in Google Drive itself.
        if (page) v.log({ type: 'record.save', page: page.id });
      }),
      feed,
      log: () => {},
      editable: editableWhile(feed),
    };
    if (role !== 'partial') v.log = createActivity(v);
    return v;
  } catch (error) {
    feed.stop();
    throw error;
  }
}

function ownManifest(model: Model): ManifestDoc | null {
  return model.system<ManifestDoc>('manifest').value;
}

function roleOf(model: Model, ref: VaultRef, me: string): OpenVault['role'] {
  const root = model.item(ref.id);
  const access = model.system<AccessDoc>('access').value;
  if (root?.ownedByMe || access?.members[me]?.v?.role === 'owner') return 'owner';
  if (model.items('vaultdoc')[0]?.capabilities.canEdit) {
    // Nobody owns a file in a shared drive. Until there is a roster, the household is of whoever
    // wrote its first line.
    const founder = model.vault.value?.folders['inbox']?.by;
    return access === null && root?.driveId !== undefined && founder === me ? 'owner' : 'full';
  }
  const isUnfinished = root?.driveId !== undefined && model.items('vaultdoc').length === 0;
  return isUnfinished && root.lastModifyingUser?.permissionId === me ? 'owner' : 'partial';
}

function editableWhile(feed: Feed): ReadonlySignal<boolean> {
  const reachable = signal(true);
  effect(() => {
    const status = feed.status.value;
    // Trying again is no sign of a connection, so 'syncing' leaves it as it was.
    if (status === 'offline') reachable.value = false;
    else if (status === 'idle') reachable.value = true;
  });
  return computed(() => online.value && reachable.value && !fence.value);
}

function createActivity(v: OpenVault): OpenVault['log'] {
  const { app, model } = v;
  let log: Promise<Log | null> | null = null;
  let written = Promise.resolve();
  let last = 0;

  const openLog = async (): Promise<Log | null> => {
    let file = activityFile(v);
    // The file of a member is made with the invitation, by whoever can give them access to it.
    if (!file && v.role === 'owner') {
      await completeVault(v);
      file = activityFile(v);
    }
    return file ? createLog(app, { fileId: file.id, vaultId: v.id, space: 'drive' }) : null;
  };
  const write = async (event: ActivityEvent) => {
    const opening = (log ??= openLog());
    try {
      const opened = await opening;
      if (opened) await opened.append(event);
      else log = null;
    } catch (error) {
      log = null;
      throw error;
    }
  };

  /** What it is about, as it is called now. Nothing from Passwords leaves its record. */
  const titleOf = (e: Parameters<OpenVault['log']>[0]): string | undefined => {
    const file = e.file === undefined ? undefined : model.files.peek().get(e.file);
    const page = model.pages.peek().get(e.page ?? file?.pageId ?? '');
    if (page?.category === 'passwords') return undefined;
    return e.type.startsWith('file.') ? file?.item.name : page?.title;
  };

  if (activityFile(v)) {
    log = openLog();
    // What an earlier tab left.
    void log.then((opened) => opened?.flush()).catch(() => {});
  }
  return (e) => {
    // Events are sorted by time and then by a random ID, so no two may share a time.
    last = Math.max(app.clock.now() + app.http.serverOffset(), last + 1);
    const t = new Date(last).toISOString();
    const title = titleOf(e);
    const event = { id: uuid(), t, by: v.me, ...e, ...(title !== undefined && { title }) };
    // Sealing takes a varying time, so writes that overlap could be stored in another order.
    written = written.then(() => write(event)).catch(() => {});
  };
}

async function remember(v: OpenVault, wasHere: boolean): Promise<void> {
  const { app, id, model, role } = v;
  const prefs = prefsOf(app);
  const name = model.vault.value?.name.v ?? ownManifest(model)?.vaultName.v;
  const lastOpenedAt = new Date(app.clock.now()).toISOString();
  const isActive = app.auth.state.peek().status === 'active';
  const isReturning = hasLeft(isActive ? await prefs.load() : prefs.value.peek(), id);
  // This device only had not heard yet that the person has left it on another one.
  if (isReturning && wasHere) return;
  await prefs.edit((e) => {
    e.set(['vaults', id], { name: name ?? model.item(id)?.name ?? '', role, lastOpenedAt });
    if (isReturning) e.del(['ui', leftKey(id)]);
  });
}
