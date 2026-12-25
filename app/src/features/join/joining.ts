import { signal } from '@preact/signals';
import type { App } from '../../app.ts';
import type { DriveItem } from '../../google/drive.ts';
import { listed } from '../../sharing/manifests.ts';
import type { Entry } from '../../sharing/manifests.ts';
import { isMissing } from '../../sync/converge.ts';
import { createFeed } from '../../sync/feed.ts';
import { collect } from '../../vault/find.ts';
import type { ManifestDoc } from '../../vault/formats.ts';
import type { VaultRef } from '../../vault/open.ts';
import { tagQuery } from '../../vault/tags.ts';

export interface Invitation {
  ref: VaultRef;
  entries: [string, Entry][];
  /** What Deedbox can already open for this person, by ID. */
  reachable: ReadonlyMap<string, DriveItem>;
  /** What is listed but not reachable. */
  missing: string[];
}

export type Look =
  /** The person has not given Deedbox access to it, or it is gone, or it is not for them. */
  | { kind: 'out-of-reach' }
  | { kind: 'no-invitation' }
  | { kind: 'other-person' }
  | { kind: 'invited'; invitation: Invitation };

function invitationOf(
  ref: VaultRef,
  entries: [string, Entry][],
  reachable: ReadonlyMap<string, DriveItem>,
): Invitation {
  const missing = entries.map(([id]) => id).filter((id) => !reachable.has(id));
  return { ref, entries, reachable, missing };
}

async function readManifest(app: App, item: DriveItem): Promise<ManifestDoc | null> {
  try {
    const doc = JSON.parse(await (await app.drive.content(item.id)).text()) as ManifestDoc | null;
    return doc?.kind === 'manifest' ? doc : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

/**
 * How far this person has come. All of it is in Drive, so it does not matter whether they stopped in
 * between, or go on with another device.
 */
export async function lookAt(app: App, manifestId: string): Promise<Look> {
  let item: DriveItem;
  try {
    item = await app.drive.get(manifestId);
  } catch (error) {
    if (isMissing(error)) return { kind: 'out-of-reach' };
    throw error;
  }
  const doc = item.trashed ? null : await readManifest(app, item);
  if (!doc) return { kind: 'no-invitation' };
  const state = app.auth.state.peek();
  if (state.status === 'signed-out' || state.account.memberId !== doc.memberId) {
    return { kind: 'other-person' };
  }

  const role = doc.role.v === 'full' ? 'full' : 'partial';
  const driveId = item.driveId ?? null;
  const ref: VaultRef = { id: doc.vaultId, name: doc.vaultName.v ?? '', driveId, role };
  // Someone who was given a folder in a shared drive is no member of it and may not search it.
  const within = role === 'full' && driveId !== null ? { driveId } : {};
  const found = await collect(app.drive.list(tagQuery({ vault: ref.id }), within));
  const reachable = new Map([item, ...found].map((one) => [one.id, one]));
  return { kind: 'invited', invitation: invitationOf(ref, listed(doc), reachable) };
}

/** Fetches what was just picked by its ID, because a search may not know it yet. */
export async function addPicked(
  app: App,
  { ref, entries, reachable }: Invitation,
  picked: string[],
): Promise<Invitation> {
  const all = new Map(reachable);
  const fetch = async (id: string) => {
    try {
      const item = await app.drive.get(id);
      if (!item.trashed) all.set(id, item);
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  };
  await Promise.all(picked.map(fetch));
  return invitationOf(ref, entries, all);
}

/** Puts what is reachable on this device, so that the household opens with it. */
export async function prepare(app: App, { ref, reachable }: Invitation): Promise<void> {
  // The household of one person must not follow into the session of the next.
  const feed = createFeed({ ...app, cache: app.cache.pin() }, ref, signal(new Map()));
  try {
    await feed.ingest([...reachable.values()]);
  } finally {
    feed.stop();
  }
}
