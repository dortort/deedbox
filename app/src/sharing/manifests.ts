import { computed } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { DriveItem } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import type { DocRef, Editor } from '../sync/docs.ts';
import { live } from '../sync/registers.ts';
import { householdFolder } from '../vault/bootstrap.ts';
import type { ManifestDoc, Member, PageDoc, ShareLink } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';
import { readTags, writeTags } from '../vault/tags.ts';
import type { TagKind } from '../vault/tags.ts';
import { linksOf, linkState } from './links.ts';
import { grantWithExpiry } from './permissions.ts';
import { nowOf, rosterOf } from './roster.ts';
import { covers } from './scope.ts';

/** The order in which a person should get access: without the first ones nothing else opens. */
const ORDER: Record<TagKind, number> = {
  vault: 0,
  vaultdoc: 1,
  access: 2,
  system: 3,
  activity: 4,
  links: 5,
  score: 6,
  inbox: 7,
  category: 8,
  page: 9,
  record: 10,
  folder: 11,
  file: 12,
  manifest: 13,
  extraction: 14,
  linkcopy: 15,
  shortcut: 16,
};
const KINDS = Object.keys(ORDER) as TagKind[];

export type Entry = { kind: string; pageId: string | null };
type Contents = Map<string, Entry & { category?: string }>;

/** The items that a manifest lists, the most needed ones first. */
export function listed(doc: ManifestDoc | null | undefined): [string, Entry][] {
  const entries = Object.entries(live(doc?.items ?? {}));
  const rank = ({ kind }: Entry) => ORDER[kind as TagKind] ?? KINDS.length;
  return entries
    .flatMap(([id, { v }]): [string, Entry][] => (v ? [[id, v]] : []))
    .toSorted(([, a], [, b]) => rank(a) - rank(b));
}

const manifests = (v: OpenVault): { item: DriveItem; doc: ManifestDoc }[] =>
  v.model.items('manifest').flatMap((item) => {
    const doc = v.docs.get<ManifestDoc>(item.id);
    return doc ? [{ item, doc }] : [];
  });

/**
 * The lists made for one person, or with null those whose access has ended. The roster tells whose
 * each one is, because a member can write anything into their own.
 */
function listsOf(v: OpenVault, memberId: string | null): { item: DriveItem; doc: ManifestDoc }[] {
  const holders = new Map(
    Object.entries(rosterOf(v)).map(([id, { manifestId }]) => [manifestId, id]),
  );
  return manifests(v).filter(({ item, doc }) =>
    memberId === null ? !doc.role.v : (holders.get(item.id) ?? doc.memberId) === memberId,
  );
}

export const manifestsOf = (v: OpenVault, memberId: string | null): DriveItem[] =>
  listsOf(v, memberId).map(({ item }) => item);

/** Links of others that still work, and that only whoever can open the copy can end. */
function linksOfOthers(v: OpenVault): ShareLink[] {
  const now = nowOf(v);
  return linksOf(v).flatMap(([, link]) => {
    const state = linkState(link, now);
    const isOver = state === 'overdue' && link.enforcedBy === 'drive';
    const isOpen = ['active', 'overdue', 'unfinished'].includes(state) && !isOver;
    return isOpen && link.createdBy !== v.me ? [link] : [];
  });
}

/** What this person should have access to: all that is on a list they can see, and open links. */
export function listedIn(v: OpenVault): [string, Entry][] {
  const copies = linksOfOthers(v).map(({ copyFileId }): [string, Entry] => [
    copyFileId,
    { kind: 'linkcopy', pageId: null },
  ]);
  return [...manifests(v).flatMap(({ doc }) => listed(doc)), ...copies];
}

/** What was taken out of a record, although its file may still wait for its owner to trash it. */
function removedIds(v: OpenVault): Set<string> {
  const docs = v.model.items('record').map(({ id }) => v.docs.get<PageDoc>(id));
  return new Set(docs.flatMap((doc) => Object.keys(live(doc?.removed ?? {}))));
}

/** Everything in the household as this person sees it. */
function contentsOf(v: OpenVault): Contents {
  const { model } = v;
  const removed = removedIds(v);
  const categories = new Map<string, string>();
  const gone = new Set<string>();
  for (const { id, appProperties } of [...model.items('page'), ...model.items('record')]) {
    const tags = readTags(appProperties);
    if (tags?.id === undefined) continue;
    if (tags.cat !== undefined) categories.set(tags.id, tags.cat);
    if (removed.has(id)) gone.add(tags.id);
  }
  for (const page of model.pages.peek().values()) categories.set(page.id, page.category);

  /** Undefined for what has left the household. */
  const pageOf = (kind: TagKind, { id, appProperties }: DriveItem): string | null | undefined => {
    if (kind === 'file') return model.files.peek().get(id)?.pageId;
    if (kind === 'folder') return model.folders.peek().get(id)?.pageId;
    if (kind !== 'page' && kind !== 'record') return null;
    const pageId = readTags(appProperties)?.id;
    return pageId !== undefined && gone.has(pageId) ? undefined : (pageId ?? null);
  };
  const contents: Contents = new Map();
  for (const kind of KINDS) {
    for (const item of model.items(kind)) {
      const pageId = pageOf(kind, item);
      if (pageId === undefined) continue;
      const category = pageId === null ? readTags(item.appProperties)?.cat : categories.get(pageId);
      contents.set(item.id, { kind, pageId, ...(category !== undefined && { category }) });
    }
  }
  return contents;
}

interface Missing {
  /** What this tab has had: when it is not there any more, nobody can give access to it. */
  seen: Set<string>;
  ids: ReadonlySignal<string[]>;
}

const known = new WeakMap<OpenVault, Missing>();

function missingIn(v: OpenVault): Missing {
  let state = known.get(v);
  if (state) return state;
  const seen = new Set<string>();
  const ids = computed(() => {
    const removed = removedIds(v);
    const found = new Set<string>();
    for (const [id] of listedIn(v)) {
      if (v.model.item(id)) seen.add(id);
      else if (!seen.has(id) && !removed.has(id)) found.add(id);
    }
    return v.app.config.has('drive') ? [] : [...found];
  });
  state = { seen, ids };
  known.set(v, state);
  return state;
}

/** What this person could see but has not given Deedbox access to yet. */
export function missingGrants(v: OpenVault): ReadonlySignal<string[]> {
  return missingIn(v).ids;
}

/** What only somebody else has shown Deedbox so far: files they have added, and copies of links. */
export function missingOf(v: OpenVault, memberId: string): string[] {
  const theirs = new Set([
    ...listsOf(v, memberId).flatMap(({ doc }) => listed(doc).map(([id]) => id)),
    ...linksOfOthers(v).flatMap((link) => (link.createdBy === memberId ? [link.copyFileId] : [])),
  ]);
  return missingGrants(v)
    .peek()
    .filter((id) => theirs.has(id));
}

/** Opens Google's file picker for these items and shows what was picked. */
export async function requestGrants(
  v: OpenVault,
  ids: string[],
): Promise<{ granted: string[]; missing: string[] }> {
  const picked = await v.app.picker.pick({ kind: 'grant', fileIds: ids });
  const found = new Set((await v.feed.ingest(picked)).found);
  for (const id of found) missingIn(v).seen.add(id);
  return {
    granted: ids.filter((id) => found.has(id)),
    missing: ids.filter((id) => !found.has(id)),
  };
}

/** Brings a manifest in line with what the member may see. Writes only what differs. */
function bringUpToDate(
  v: OpenVault,
  contents: Contents,
  member: Member,
  manifestId: string,
): (e: Editor, current: ManifestDoc | undefined) => void {
  const { seen, ids } = missingIn(v);
  // Notes what is there now, so that it is known later if it goes.
  ids.peek();
  const isCovered = (fileId: string, { pageId, ...item }: Entry & { category?: string }) =>
    covers(member, { ...item, ...(pageId !== null && { pageId }), fileId });

  /** What somebody else has listed and this person never saw may only lack access here. */
  const isGone = (id: string, by: string) =>
    by === v.me || v.model.item(id) !== undefined || seen.has(id);
  const isUncovered = (id: string, item: Entry & { category?: string }) => {
    const isUnclear = item.pageId !== null && item.category === undefined;
    return !isUnclear && !isCovered(id, item);
  };

  return (e, current) => {
    e.set(['role'], member.role);
    const vault = v.model.vault.peek();
    if (vault) {
      const { locks, name } = vault;
      e.set(['vaultName'], name.v ?? '');
      e.set(['locked'], !!locks && !locks.del && locks.v !== null);
    }
    for (const [id, item] of contents) {
      const { kind, pageId } = item;
      if (id !== manifestId && isCovered(id, item)) e.set(['items', id], { kind, pageId });
    }
    for (const [id, { by }] of Object.entries(live(current?.items ?? {}))) {
      const item = contents.get(id);
      if (item ? isUncovered(id, item) : isGone(id, by)) e.del(['items', id]);
    }
  };
}

/**
 * Where a member joins. The address they were invited with is in the part after `#`, which a browser
 * sends to nobody, and lets Google suggest the right account.
 */
export function invitationPath(manifestId: string, email: string): string {
  return `/join/${encodeURIComponent(manifestId)}?for=${encodeURIComponent(email)}`;
}

/**
 * Makes the list of everything a member may see, which their app reads when they join. With a
 * `manifestId` it gets that ID, so that an invitation can lead to it before it is there.
 */
export async function createManifest(
  v: OpenVault,
  memberId: string,
  member: Member,
): Promise<string> {
  const { app } = v;
  // One without a role belongs to an access that has ended, and an earlier invitation leads to it.
  const before = listsOf(v, memberId).find(({ doc }) => !!doc.role.v)?.item.id;
  const fileId = before ?? member.manifestId ?? (await app.drive.ids(1))[0] ?? '';
  const ref: DocRef = {
    fileId,
    create: {
      name: `${memberId}.json`,
      parents: [await householdFolder(v, 'system.access')],
      mimeType: 'application/json',
      appProperties: writeTags({ kind: 'manifest', vault: v.id }),
    },
    base: { kind: 'manifest', vaultId: v.id, memberId },
  };
  await v.docs.edit<ManifestDoc>(ref, bringUpToDate(v, contentsOf(v), member, fileId));
  await app.auth.token();
  await v.docs.flush();
  // Drive has to know the file before it can be shared.
  if (v.docs.state(fileId).peek() !== 'saved') {
    throw new GoogleError('offline', 0, 'the manifest is not saved');
  }
  // A full member can open it through the household's folder.
  if (member.role !== 'partial') return fileId;
  const permission = {
    type: 'user',
    role: 'writer',
    emailAddress: member.email,
    notify: false,
  } as const;
  await grantWithExpiry(app.drive, fileId, permission, member.expiresAt, nowOf(v));
  return fileId;
}

/**
 * Ends the list of somebody whose access has ended. Only its owner can put it in the trash, so
 * anybody else empties it. What they have added and nobody here has picked yet stays listed until
 * then: nothing else knows of it. Safe to repeat.
 */
export async function endManifest(v: OpenVault, manifestId: string): Promise<void> {
  const item = v.model.item(manifestId);
  if (!item) return;
  const missing = new Set(missingGrants(v).peek());
  const isKept = ([id]: [string, Entry]) => missing.has(id);
  const isNeeded = listed(v.docs.get<ManifestDoc>(manifestId)).some(isKept);
  if (item.capabilities.canTrash && !isNeeded) {
    await v.feed.ingest([await v.app.drive.update(manifestId, { trashed: true })]);
  } else if (item.capabilities.canEdit) {
    await v.docs.edit<ManifestDoc>({ fileId: manifestId }, (e, current) => {
      if (current?.role.v) e.del(['role']);
      for (const id of Object.keys(live(current?.items ?? {}))) {
        if (!missing.has(id)) e.del(['items', id]);
      }
    });
  }
}

/** Adds what this person has made to their own list, which whoever manages the household watches. */
async function listOwn(v: OpenVault): Promise<void> {
  const [own] = manifests(v).filter(({ doc }) => doc.memberId === v.me);
  if (!own?.item.capabilities.canEdit) return;
  await v.docs.edit<ManifestDoc>({ fileId: own.item.id }, (e, current) => {
    const contents = contentsOf(v);
    for (const [id, { kind, pageId }] of contents) {
      const register = current?.items?.[id];
      // Somebody else may have taken it off because it is not shared with this person any more.
      const isOpen = !register || (register.del && register.by === v.me);
      if (kind !== 'manifest' && isOpen) e.set(['items', id], { kind, pageId });
    }
    for (const [id, { by }] of Object.entries(live(current?.items ?? {}))) {
      if (by === v.me && !contents.has(id)) e.del(['items', id]);
    }
  });
}

/** Repeats what a client does after each change, so that a crash in between loses nothing. */
export async function reconcileManifests(v: OpenVault): Promise<void> {
  if (v.role === 'partial') return listOwn(v);
  const contents = contentsOf(v);
  for (const [memberId, member] of Object.entries(rosterOf(v))) {
    for (const { item, doc } of listsOf(v, memberId)) {
      if (!doc.role.v || !item.capabilities.canEdit) continue;
      const change = bringUpToDate(v, contents, member, item.id);
      await v.docs.edit<ManifestDoc>({ fileId: item.id }, change);
    }
  }
}
