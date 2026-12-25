import type { Drive, DriveItem } from '../google/drive.ts';
import { isMissing } from '../sync/converge.ts';
import type { OpenVault } from './open.ts';
import { tagQuery } from './tags.ts';
import type { Tags } from './tags.ts';

export async function collect(items: AsyncIterable<DriveItem>): Promise<DriveItem[]> {
  const found: DriveItem[] = [];
  for await (const item of items) found.push(item);
  return found;
}

/** Those of the items that this person can open and that are not in the trash. */
export async function getReachable(drive: Drive, ids: readonly string[]): Promise<DriveItem[]> {
  const get = async (id: string) => {
    try {
      const item = await drive.get(id);
      return item.trashed ? [] : [item];
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
  };
  return (await Promise.all(ids.map(get))).flat();
}

/** Asks Drive, for when the cache may be behind another device. */
export function findTagged(
  v: Pick<OpenVault, 'id' | 'driveId' | 'role'> & { app: { drive: Drive } },
  tags: Partial<Tags>,
  o: { trashed?: true } = {},
): Promise<DriveItem[]> {
  // Someone who was given a folder in a shared drive is no member of it and may not search it.
  const driveId = v.role === 'partial' ? null : v.driveId;
  const query = tagQuery({ vault: v.id, ...tags });
  return collect(v.app.drive.list(query, { ...o, ...(driveId && { driveId }) }));
}
