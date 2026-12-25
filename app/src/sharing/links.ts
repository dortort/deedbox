import { MAX_LOCKED_BYTES, newPassphrase, sealDbx } from '../core/dbx.ts';
import { uuid } from '../core/ids.ts';
import type { Json } from '../core/json.ts';
import type { DriveItem, NewItem } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import { uploadFile } from '../google/upload.ts';
import { isNeverSent } from '../suggest/secrets.ts';
import { isMissing } from '../sync/converge.ts';
import type { Editor } from '../sync/docs.ts';
import { live } from '../sync/registers.ts';
import { completeVault, householdFolder } from '../vault/bootstrap.ts';
import { openContent } from '../vault/content.ts';
import type { LinksDoc, ShareLink } from '../vault/formats.ts';
import type { VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { noAccess } from '../vault/ops/record.ts';
import { readTags, TAG, writeTags } from '../vault/tags.ts';
import { sameEmail } from './address.ts';
import { grantWithExpiry } from './permissions.ts';
import { nowOf, rosterOf } from './roster.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const DURATIONS = { hour: HOUR, day: DAY, week: 7 * DAY, month: 30 * DAY } as const;
export type Duration = keyof typeof DURATIONS;

/** From the entry to the permission. Whatever takes longer has been interrupted. */
const MAKING_MS = 10 * 60_000;

export type LinkProblem = 'has-access' | 'needs-passphrase' | 'cannot-lock';

/** Why Deedbox makes no such link. */
export class LinkRefused extends Error {
  override name = 'LinkRefused';
  problem: LinkProblem;

  constructor(problem: LinkProblem) {
    super(problem);
    this.problem = problem;
  }
}

/**
 * `making` and `unfinished` have no permission on record yet. The access of `leftover` has ended,
 * but its copy still waits for whoever may delete it.
 */
export type LinkState = 'making' | 'unfinished' | 'active' | 'overdue' | 'leftover' | 'ended';

export function linkState(link: ShareLink, now: number): LinkState {
  switch (link.status) {
    case 'ended':
      return 'ended';
    case 'active':
      return Date.parse(link.expiresAt) <= now ? 'overdue' : 'active';
    case 'pendingDelete':
      if (link.permissionId !== '') return 'leftover';
      return now - Date.parse(link.createdAt) < MAKING_MS ? 'making' : 'unfinished';
  }
}

/** Links that somebody can still open. */
export function openLinks(v: OpenVault): [string, ShareLink][] {
  return linksOf(v).filter(
    ([, link]) => !['ended', 'leftover'].includes(linkState(link, nowOf(v))),
  );
}

const linksIn = (doc: LinksDoc | null | undefined): [string, ShareLink][] =>
  Object.entries(live(doc?.links ?? {})).flatMap(([id, { v }]) => (v ? [[id, v]] : []));

/** Every link of the household, the newest first. */
export function linksOf(v: OpenVault): [string, ShareLink][] {
  const links = linksIn(v.model.system<LinksDoc>('links').value);
  return links.toSorted(([, a], [, b]) => (a.createdAt < b.createdAt ? 1 : -1));
}

/** Whether a file may leave the household only behind a passphrase. */
export const needsPassphrase = isNeverSent;

/** A document of Google Docs has no content of its own that could be locked. */
export function canLock({ item }: VaultFile): boolean {
  return item.size !== undefined && Number(item.size) <= MAX_LOCKED_BYTES;
}

async function documentId(v: OpenVault): Promise<string> {
  if (v.model.items('links').length === 0) await completeVault(v);
  const [file] = v.model.items('links');
  if (!file) throw noAccess('the household has no list of links here');
  return file.id;
}

type Change = (current: ShareLink | undefined) => ShareLink | null;

/** With null nothing changes. */
async function editLink(v: OpenVault, linkId: string, change: Change): Promise<void> {
  const fileId = await documentId(v);
  await v.docs.edit<LinksDoc>({ fileId }, (e: Editor, doc) => {
    const next = change(Object.fromEntries(linksIn(doc))[linkId]);
    if (next) e.set(['links', linkId], next as unknown as Json);
  });
}

/** Other devices have to know of a link before anybody can open it, or nobody would ever end it. */
async function saved(v: OpenVault): Promise<void> {
  await v.docs.flush();
  if (v.docs.state(await documentId(v)).peek() !== 'saved') {
    throw new GoogleError('offline', 0, 'the list of links is not saved');
  }
}

export type LinkStep = 'copy' | 'lock' | 'upload' | 'share';

export interface NewLink {
  fileId: string;
  /** Null: anyone who has the link. */
  recipient: string | null;
  lasts: Duration;
  locked: boolean;
  /** What Google puts into its email to the recipient. */
  message: (expiresAt: string) => string;
}

export interface MadeLink {
  id: string;
  link: ShareLink;
  /** Kept nowhere. */
  passphrase: string | null;
  /** The person has access, but Google could not tell them. */
  emailFailed: boolean;
}

/**
 * Puts a copy into a folder of its own and shares that. Nobody else can open the copy until the
 * list says that it exists, so what is interrupted can be found and removed.
 */
export async function createLink(
  v: OpenVault,
  { fileId, recipient, lasts, locked, message }: NewLink,
  onStep: (step: LinkStep, fraction?: number) => void = () => {},
): Promise<MadeLink> {
  const { app } = v;
  const file = v.model.files.peek().get(fileId);
  if (!file || v.role === 'partial') throw noAccess('file cannot be shared here');
  const isSecret = needsPassphrase(v, file);
  if (isSecret && !locked) throw new LinkRefused('needs-passphrase');
  if (locked && !canLock(file)) throw new LinkRefused('cannot-lock');
  if (recipient !== null && (await canOpen(v, fileId, recipient))) {
    throw new LinkRefused('has-access');
  }

  const id = uuid();
  const passphrase = locked ? newPassphrase() : null;
  const [folderId = '', copyId = ''] = await app.drive.ids(2);
  let isListed = false;
  try {
    onStep('copy');
    const tags = writeTags({ kind: 'linkcopy', vault: v.id, id });
    const folder = await app.drive.createFolder({
      id: folderId,
      name: id,
      parents: [await householdFolder(v, 'system.links')],
      appProperties: tags,
    });
    const into = { id: copyId, parents: [folder.id], appProperties: tags };
    const copy =
      passphrase === null
        ? await copyInto(v, file, into)
        : await lockInto(v, file, passphrase, { ...into, name: `Deedbox share ${id}.dbx` }, onStep);
    await v.feed.ingest([folder, copy]);

    onStep('share');
    const madeAt = nowOf(v);
    const expiresAt = new Date(madeAt + DURATIONS[lasts]).toISOString();
    const entry: ShareLink = {
      sourceFileId: fileId,
      name: isSecret ? '' : file.item.name,
      copyFileId: copy.id,
      permissionId: '',
      url: copy.webViewLink ?? `https://drive.google.com/file/d/${copy.id}/view`,
      recipient,
      passphrase: locked,
      createdAt: new Date(madeAt).toISOString(),
      createdBy: v.me,
      expiresAt,
      enforcedBy: 'app',
      status: 'pendingDelete',
    };
    isListed = true;
    await editLink(v, id, () => entry);
    await saved(v);

    const { emailFailed, enforcedBy, permission } = await grantWithExpiry(
      app.drive,
      copy.id,
      recipient === null
        ? { type: 'anyone', role: 'reader' }
        : {
            type: 'user',
            role: 'reader',
            emailAddress: recipient,
            emailMessage: message(expiresAt),
          },
      expiresAt,
      nowOf(v),
    );
    const link: ShareLink = {
      ...entry,
      permissionId: permission.id,
      enforcedBy: enforcedBy ?? 'app',
      status: 'active',
    };
    await v.feed.ingest([await documentId(v)]);
    let isStanding = false;
    await editLink(v, id, (current) => {
      // Another device may have taken it for an interrupted one.
      isStanding = !!current && linkState(current, nowOf(v)) === 'making';
      return isStanding ? link : null;
    });
    if (!isStanding) throw new GoogleError('offline', 0, 'making the link took too long');
    await saved(v);
    v.log({ type: 'link.create', ...subjectOf(v, fileId), data: { link: id } });
    return { id, link, passphrase, emailFailed };
  } catch (error) {
    // What this cannot reach now, a later `expireLinks` does.
    const undo = isListed && !hasEnded(v, id) ? close(v, id) : removeItems(v, [copyId, folderId]);
    await undo.catch((failure: unknown) => console.warn(failure));
    throw error;
  }
}

/** Ending such a link would change nothing, so it must not look as if it did. */
async function canOpen(v: OpenVault, fileId: string, email: string): Promise<boolean> {
  const all = await v.app.drive.permissions.list(fileId);
  return all.some(({ emailAddress }) => sameEmail(emailAddress ?? '', email));
}

/** Drive hands the tags of a file on to its copies. They are about the original. */
const NO_TAGS = Object.fromEntries(Object.values(TAG).map((key) => [key, null]));

type Into = Pick<NewItem, 'parents' | 'appProperties'> & { id: string };

function copyInto(v: OpenVault, { item }: VaultFile, { id, ...into }: Into): Promise<DriveItem> {
  const { name } = item;
  return v.app.drive.copy(item.id, {
    ...into,
    // Google takes no ID for a new document of Google Docs.
    ...(item.size !== undefined && { id, originalFilename: name }),
    name,
    appProperties: { ...NO_TAGS, ...into.appProperties } as unknown as Record<string, string>,
  });
}

async function lockInto(
  v: OpenVault,
  { item }: VaultFile,
  passphrase: string,
  into: Into & { name: string },
  onStep: (step: LinkStep, fraction?: number) => void,
): Promise<DriveItem> {
  onStep('lock');
  const content = await openContent(v, item.id);
  const bytes = new Uint8Array(await content.arrayBuffer());
  const sealed = await sealDbx({ name: item.name, type: item.mimeType, bytes }, passphrase);
  const file = new File([sealed], into.name, { type: 'application/octet-stream' });
  onStep('upload', 0);
  return uploadFile(v.app.upload, into, file, {
    onProgress: (sent) => onStep('upload', sent / file.size),
  });
}

const subjectOf = (v: OpenVault, fileId: string) => {
  const pageId = v.model.files.peek().get(fileId)?.pageId ?? null;
  return { file: fileId, ...(pageId !== null && { page: pageId }) };
};

const hasEnded = (v: OpenVault, linkId: string) =>
  linksOf(v).some(([id, { status }]) => id === linkId && status === 'ended');

/**
 * Ends the links that somebody has made, because they cannot do it themselves any more. Those whose
 * copy is out of reach stay on the list, until whoever manages the household gives access to it.
 */
export async function endLinksOf(v: OpenVault, memberId: string): Promise<void> {
  for (const [id, { createdBy }] of openLinks(v)) {
    if (createdBy !== memberId) continue;
    try {
      await endLink(v, id);
      // Nobody else can open the copy, and the app that was to delete it does not get here again.
      await finish(v, id);
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }
}

/** Ends the access at once, then deletes the copy or leaves that to its owner. Safe to repeat. */
export const endLink = (v: OpenVault, linkId: string): Promise<void> => close(v, linkId);

async function close(v: OpenVault, linkId: string, o: { expired?: true } = {}): Promise<void> {
  const link = Object.fromEntries(linksOf(v))[linkId];
  if (!link || link.status === 'ended') return;
  const { copyFileId, createdBy, permissionId, sourceFileId } = link;
  const found = await unlessMissing(v.app.drive.get(copyFileId));
  // For anybody else it may only be out of reach, and then the link would go on working.
  if (!found && createdBy !== v.me) throw noAccess('the copy is out of reach');
  // Others can write to the list too, and must not have this person delete just any file with it.
  const copy = found && isCopyFor(v, found, linkId) ? found : null;
  if (copy) await unshare(v, copy, permissionId);

  let wasActive = false;
  await editLink(v, linkId, (current) => {
    if (!current) return null;
    wasActive = current.status === 'active';
    return wasActive ? { ...current, status: 'pendingDelete' } : null;
  });
  if (wasActive) {
    // Several devices may get here at once.
    v.log({
      id: `link.end:${linkId}`,
      type: 'link.end',
      ...subjectOf(v, sourceFileId),
      data: { link: linkId, ...o },
    });
  }
  if (copy && !(await remove(v, copy, linkId))) return;
  await finish(v, linkId);
}

const finish = (v: OpenVault, linkId: string): Promise<void> =>
  editLink(v, linkId, (current) => (current ? { ...current, status: 'ended' } : null));

async function unlessMissing<T>(answer: Promise<T>): Promise<T | null> {
  try {
    return await answer;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** Takes away everything that is given on the copy itself. */
async function unshare(v: OpenVault, copy: DriveItem, permissionId: string): Promise<void> {
  const { permissions } = v.app.drive;
  const [folderId = ''] = copy.parents ?? [];
  const [here, above] = await Promise.all([
    permissions.list(copy.id),
    // Somebody else's folder can be out of reach although the copy in it is not.
    folderId ? unlessMissing(permissions.list(folderId)) : null,
  ]);
  const inherited = new Set(above?.map(({ id }) => id));
  const given = here.filter(({ id }) => id === permissionId || !inherited.has(id));
  for (const { id, role } of given) {
    if (role === 'owner') continue;
    try {
      await unlessMissing(permissions.delete(copy.id, id));
    } catch (error) {
      // They have become a member since, and see the copy as they see everything else.
      const isInherited =
        error instanceof GoogleError && error.reason.startsWith('cannotModifyInherited');
      if (!isInherited) throw error;
    }
  }
}

function isCopyFor(v: OpenVault, { appProperties }: DriveItem, linkId: string): boolean {
  const tags = readTags(appProperties);
  return tags?.kind === 'linkcopy' && tags.vault === v.id && tags.id === linkId;
}

/** Whether it is the folder that `createLink` has made for a link. */
function isLinkFolder(v: OpenVault, item: DriveItem, linkId: string): boolean {
  const links = live(v.model.vault.peek()?.folders ?? {})['system.links']?.v;
  return links !== undefined && item.parents?.[0] === links && isCopyFor(v, item, linkId);
}

/** False when only the owner of the copy can. */
async function remove(v: OpenVault, copy: DriveItem, linkId: string): Promise<boolean> {
  const [folderId] = copy.parents ?? [];
  const folder = folderId === undefined ? null : await unlessMissing(v.app.drive.get(folderId));
  // It is not where Deedbox puts a copy, so nobody can tell what it is. It is not shared any more.
  if (folder && !isLinkFolder(v, folder, linkId)) return true;
  if (!folder) return copy.ownedByMe === true;
  const { canDelete, canTrash } = copy.capabilities;
  const ids = [copy.id, folder.id];
  if (canDelete) {
    await removeItems(v, ids);
    return true;
  }
  if (!canTrash) return false;
  // In a shared drive only its managers can delete for good. The copy is not shared any more.
  for (const id of ids) await unlessMissing(v.app.drive.update(id, { trashed: true }));
  await v.feed.ingest(ids);
  return true;
}

async function removeItems(v: OpenVault, ids: string[]): Promise<void> {
  for (const id of ids) await unlessMissing(v.app.drive.delete(id));
  await v.feed.ingest(ids);
}

/**
 * Ends what is over, finishes what was interrupted, and deletes own copies whose links others have
 * ended. The first error counts once everything was tried.
 */
export async function expireLinks(v: OpenVault, signal: AbortSignal): Promise<void> {
  const errors: unknown[] = [];
  const attempt = async (work: () => Promise<void>) => {
    signal.throwIfAborted();
    try {
      await work();
    } catch (error) {
      // Somebody who can reach the copy ends it.
      if (!isMissing(error)) errors.push(error);
    }
  };
  for (;;) {
    const [doc] = v.model.items('links');
    if (!doc) return;
    // The copy on this device can be from before another one has finished a link.
    await v.feed.ingest([doc.id]);
    const states = linksOf(v).map(([id, link]) => ({
      id,
      link,
      is: linkState(link, nowOf(v)),
    }));
    for (const { id, link, is } of states) {
      if (is === 'overdue') await attempt(() => close(v, id, { expired: true }));
      const isOurs = is === 'leftover' && mayRemove(v, link);
      const isLeft = is === 'active' && hasGone(v, link);
      if (is === 'unfinished' || isOurs || isLeft) await attempt(() => close(v, id));
    }
    for (const [id, link] of linksOf(v)) {
      if (linkState(link, nowOf(v)) !== 'leftover' || !hasGone(v, link)) continue;
      await finish(v, id);
    }
    await attempt(() => sweep(v));
    if (errors.length > 0) throw errors[0];
    const begun = states.filter(({ is }) => is === 'making').map(({ link }) => link.createdAt);
    const [first] = begun.toSorted();
    if (first === undefined) return;
    await v.app.clock.sleep(Date.parse(first) + MAKING_MS - nowOf(v), signal);
  }
}

/** Whether it was made by somebody who does not manage the household any more. */
function hasGone(v: OpenVault, { createdBy }: ShareLink): boolean {
  const members = rosterOf(v);
  const isManager = (id: string) => ['owner', 'full'].includes(members[id]?.role ?? '');
  return isManager(v.me) && !isManager(createdBy);
}

function mayRemove(v: OpenVault, { copyFileId, createdBy }: ShareLink): boolean {
  const can = v.model.item(copyFileId)?.capabilities;
  return createdBy === v.me || can?.canDelete === true || can?.canTrash === true;
}

/** Folders of copies that no link leads to, from one that was interrupted before it was listed. */
async function sweep(v: OpenVault): Promise<void> {
  const links = new Map(linksOf(v));
  const strays = v.model.items('linkcopy').filter((item) => {
    const linkId = readTags(item.appProperties)?.id ?? '';
    const link = links.get(linkId);
    const isOld = nowOf(v) - Date.parse(item.createdTime) > DAY;
    const isOver = isOld && (!link || link.status === 'ended');
    return isOver && item.capabilities.canDelete && isLinkFolder(v, item, linkId);
  });
  if (strays.length === 0) return;
  // Google deletes a folder with everything in it.
  const isInOne = ({ parents }: DriveItem) => strays.some(({ id }) => id === parents?.[0]);
  const copies = v.model.items('linkcopy').filter(isInOne);
  await removeItems(
    v,
    [...copies, ...strays].map(({ id }) => id),
  );
}
