import { prefsOf } from '../vault/privateStore.ts';
import type { App } from '../app.ts';
import { createLimit } from '../core/limit.ts';
import type { DriveItem } from '../google/drive.ts';
import { isMissing } from '../sync/converge.ts';
import type { Editor } from '../sync/docs.ts';
import { householdFolder } from '../vault/bootstrap.ts';
import { findTagged } from '../vault/find.ts';
import type { ExtractionDoc } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';
import { forgetTrashed, relocate } from '../vault/ops/place.ts';
import { readTags, writeTags } from '../vault/tags.ts';

/** What was read from one file, and where it is kept until the file is filed. */
export interface Extraction {
  /** Of the document in Drive. */
  id: string;
  doc: Partial<ExtractionDoc>;
}

/** Another device gave up on a file it has been reading for this long. */
export const READING_LIFE = 10 * 60_000;

export type ReadState =
  /** Nobody reads it, because the person has turned suggestions off. */
  | 'off'
  | 'waiting'
  | 'reading'
  | 'ready'
  | 'failed'
  /** Somebody accepted it, and that is not finished yet. */
  | 'filing';

const SWITCH = 'inbox.suggestions';

/** On until the person turns them off. */
export const areSuggestionsOn = (app: App): boolean =>
  prefsOf(app).value.value?.ui?.[SWITCH]?.v !== false;

export const turnSuggestions = (app: App, isOn: boolean): Promise<void> =>
  prefsOf(app).edit((e) => e.set(['ui', SWITCH], isOn));

const tagsOf = (item: DriveItem) => readTags(item.appProperties);

/** Two devices may each have made one for the same file. The oldest counts for everybody. */
export function extractionsOf(v: OpenVault): Map<string, Extraction> {
  const found = new Map<string, Extraction>();
  for (const item of v.model.items('extraction')) {
    const { id: fileId, status } = tagsOf(item) ?? {};
    if (fileId === undefined || status === 'removed' || found.has(fileId)) continue;
    const doc = v.docs.get<ExtractionDoc>(item.id);
    if (doc) found.set(fileId, { id: item.id, doc });
  }
  return found;
}

export const extractionOf = (v: OpenVault, fileId: string): Extraction | undefined =>
  extractionsOf(v).get(fileId);

export function stateOf(v: OpenVault, extraction: Extraction | undefined): ReadState {
  const { accepted, status } = extraction?.doc ?? {};
  if (accepted?.v) return 'filing';
  if (status?.v) return status.v;
  return extraction || areSuggestionsOn(v.app) ? 'waiting' : 'off';
}

/** Takes in what other devices have written meanwhile, about one file or all of them. */
export async function refreshExtractions(v: OpenVault, fileId?: string): Promise<void> {
  const known = v.model
    .items('extraction')
    .filter((item) => fileId === undefined || tagsOf(item)?.id === fileId)
    .map(({ id }) => id);
  const found = await findTagged(v, {
    kind: 'extraction',
    ...(fileId !== undefined && { id: fileId }),
  });
  const listed = new Set(found.map(({ id }) => id));
  // One that is not listed is in the trash, or Drive does not have it yet.
  const unsent = new Set((await v.app.cache.outbox(v.id)).map((entry) => entry.fileId));
  const gone = known.filter((id) => !listed.has(id) && !unsent.has(id));
  await v.feed.ingest([...found, ...gone]);
}

/** Call `refreshExtractions` first, so that it does not make a second document. */
export async function editExtraction(
  v: OpenVault,
  fileId: string,
  change: (e: Editor, current: Partial<ExtractionDoc> | undefined) => void,
): Promise<string> {
  let id = '';
  await v.app.locks.run(`extraction:${fileId}`, async () => {
    const known = extractionOf(v, fileId)?.id;
    if (known !== undefined) {
      id = known;
      await v.docs.edit({ fileId: id }, change);
      return;
    }
    [id = ''] = await v.app.drive.ids(1);
    const create = {
      name: `${fileId}.json`,
      parents: [await householdFolder(v, 'system.inbox')],
      mimeType: 'application/json',
      appProperties: writeTags({ kind: 'extraction', vault: v.id, id: fileId }),
    };
    await v.docs.edit({ fileId: id, create, base: { kind: 'extraction', fileId } }, change);
  });
  return id;
}

/** Changes one that is there. What somebody has dropped meanwhile stays away. */
export async function editKnown(
  v: OpenVault,
  fileId: string,
  change: (e: Editor, current: Partial<ExtractionDoc>) => void,
): Promise<void> {
  await v.app.locks.run(`extraction:${fileId}`, async () => {
    const known = extractionOf(v, fileId);
    if (!known) return;
    await v.docs.edit<Partial<ExtractionDoc>>({ fileId: known.id }, (e, current = {}) =>
      change(e, current),
    );
  });
}

/** Only an owner can trash in My Drive. What somebody else made is marked for their app. */
async function drop(v: OpenVault, { id, capabilities }: DriveItem): Promise<void> {
  try {
    if (!capabilities.canTrash) {
      await relocate(v, id, { tags: { status: 'removed' } });
      return;
    }
    await v.app.drive.update(id, { trashed: true });
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  await forgetTrashed(v, [id]);
}

export async function dropExtractions(v: OpenVault, fileId: string): Promise<void> {
  const mine = v.model.items('extraction').filter((item) => {
    const tags = tagsOf(item);
    return tags?.id === fileId && tags.status !== 'removed';
  });
  for (const item of mine) await drop(v, item);
}

const KEPT = 86_400_000;

/**
 * Trashes what no longer waits for anybody. After a day, so that a file whose move or deletion is
 * undone still has its suggestion.
 */
export async function cleanUp(v: OpenVault, signal: AbortSignal): Promise<void> {
  const now = v.app.clock.now() + v.app.http.serverOffset();
  const isDone = (item: DriveItem) => {
    const { id: fileId = '', status } = tagsOf(item) ?? {};
    if (status === 'removed') return item.capabilities.canTrash;
    if (v.model.files.peek().get(fileId)?.status === 'inbox') return false;
    const isAccepted = v.docs.get<ExtractionDoc>(item.id)?.accepted?.v;
    return !isAccepted && now - Date.parse(item.modifiedTime) > KEPT;
  };
  const places = createLimit(2);
  await Promise.all(
    v.model
      .items('extraction')
      .filter(isDone)
      .map((item) => places(() => drop(v, item), signal)),
  );
}
