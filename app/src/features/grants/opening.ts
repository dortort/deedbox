import type { App } from '../../app.ts';
import type { DriveItem } from '../../google/drive.ts';
import type { Households } from '../../shell/households.ts';
import type { Launch } from '../../shell/launch.ts';
import { isMissing } from '../../sync/converge.ts';
import type { ManifestDoc } from '../../vault/formats.ts';
import { findVaults } from '../../vault/open.ts';
import type { OpenVault } from '../../vault/open.ts';
import { readTags } from '../../vault/tags.ts';

export type OpenLaunch = Extract<Launch, { action: 'open' }>;

export type Outcome =
  | { kind: 'opened'; path: string; missing: number }
  | { kind: 'out-of-reach' }
  | { kind: 'not-ours' }
  | { kind: 'not-joined' };

/**
 * A full member who joined with only some of the documents was opened as a partial one. Which it is
 * gets decided when the household opens.
 */
export function hasOutgrown(v: OpenVault): boolean {
  const manifest = v.model.system<ManifestDoc>('manifest').peek();
  const canManage = v.model.items('vaultdoc')[0]?.capabilities.canEdit === true;
  return v.role === 'partial' && manifest?.role.v === 'full' && canManage;
}

async function reachable(app: App, ids: string[]): Promise<DriveItem[]> {
  const fetch = async (id: string) => {
    try {
      const item = await app.drive.get(id);
      return item.trashed ? [] : [item];
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
  };
  return (await Promise.all(ids.map(fetch))).flat();
}

/** The screen for one file or one record, or Home for several. */
function pathTo(v: OpenVault, items: DriveItem[]): string {
  const { files, folders, pages } = v.model;
  const [first] = items;
  const file = items.length === 1 && first ? files.peek().get(first.id) : undefined;
  if (file) return `${file.status === 'inbox' ? '/inbox' : '/f'}/${encodeURIComponent(file.id)}`;
  const pageOf = ({ id, appProperties }: DriveItem) =>
    (files.peek().get(id) ?? folders.peek().get(id))?.pageId ?? readTags(appProperties)?.id;
  const [pageId = '', ...others] = new Set(items.map(pageOf));
  const isOne = others.length === 0 && pages.peek().has(pageId);
  return isOne ? `/p/${encodeURIComponent(pageId)}` : '/';
}

/** Opening a file with Deedbox gives access to it, for the person who did so in Drive. */
export async function openLaunched(
  app: App,
  households: Pick<Households, 'open'>,
  { ids, resourceKeys }: OpenLaunch,
): Promise<Outcome> {
  if (Object.keys(resourceKeys).length > 0) {
    app.drive.setResourceKeys(new Map(Object.entries(resourceKeys)));
  }
  const items = await reachable(app, ids);
  if (items.length === 0) return { kind: 'out-of-reach' };

  const current = app.vault.peek()?.id;
  const vaults = items.flatMap(({ appProperties }) => readTags(appProperties)?.vault ?? []);
  const vaultId = vaults.find((id) => id === current) ?? vaults[0];
  if (vaultId === undefined) return { kind: 'not-ours' };

  if (vaultId !== current) {
    const ref = (await findVaults(app)).find(({ id }) => id === vaultId);
    if (!ref) {
      const manifest = items.find(
        ({ appProperties }) => readTags(appProperties)?.kind === 'manifest',
      );
      if (!manifest) return { kind: 'not-joined' };
      return { kind: 'opened', path: `/join/${encodeURIComponent(manifest.id)}`, missing: 0 };
    }
    await households.open(ref);
  }
  const v = app.vault.peek();
  // The shell says why the household did not open.
  if (v?.id !== vaultId) return { kind: 'opened', path: '/', missing: 0 };
  const ours = items.filter(({ appProperties }) => readTags(appProperties)?.vault === vaultId);
  await v.feed.ingest(ours);
  return { kind: 'opened', path: pathTo(v, ours), missing: ids.length - ours.length };
}
