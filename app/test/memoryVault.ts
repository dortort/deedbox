import { signal } from '@preact/signals';
import { registry } from '@deedbox/registry';
import type { App } from '../src/app.ts';
import type { Drive, DriveItem, ItemUpdate, NewItem } from '../src/google/drive.ts';
import { createDocs } from '../src/sync/docs.ts';
import { createFeed } from '../src/sync/feed.ts';
import { itemsSignal, memoryDrive, testDevice } from '../src/sync/testing.ts';
import { createModel } from '../src/vault/model.ts';
import type { OpenVault } from '../src/vault/open.ts';
import { writeTags } from '../src/vault/tags.ts';

const ID = 'home';

const capabilities = (can: boolean): DriveItem['capabilities'] => ({
  canEdit: can,
  canTrash: can,
  canDelete: can,
  canShare: can,
  canAddChildren: can,
});

/**
 * A household of its owner for interface tests, which run in a browser and so cannot use the fake
 * Google. The operations on it are the real ones.
 */
export async function memoryVault(): Promise<OpenVault & { makeReadOnly(): void }> {
  const memory = memoryDrive();
  const items = itemsSignal();
  const base = memory.client();
  let made = 0;
  const put = ({ id = `made-${(made += 1)}`, ...item }: NewItem, text = '') => {
    const createdTime = new Date(Date.UTC(2027, 0, 1) + (made += 1) * 86_400_000).toISOString();
    const times = { createdTime, modifiedTime: createdTime };
    return memory.put(id, text, { ...times, capabilities: capabilities(true), ...item });
  };
  const update = async (id: string, change: ItemUpdate): Promise<DriveItem> => {
    const file = memory.files.get(id);
    const { addParents, appProperties, name, trashed } = change;
    const tags = Object.entries({ ...file?.item.appProperties, ...appProperties });
    return memory.put(id, file?.text ?? '', {
      ...file?.item,
      ...(name !== undefined && { name }),
      ...(trashed !== undefined && { trashed }),
      ...(addParents && { parents: addParents }),
      appProperties: Object.fromEntries(
        tags.filter((tag): tag is [string, string] => tag[1] !== null),
      ),
    });
  };
  const drive: Drive = {
    ...base,
    update,
    createFolder: async (m) => put({ mimeType: 'application/vnd.google-apps.folder', ...m }),
    createText: async (m, text) => put(m, text),
  };
  const device = testDevice({ drive });
  const app = { ...device, vault: signal(null) } as unknown as App;

  const folders: Record<string, object> = {};
  const add = (id: string, item: Omit<NewItem, 'id'>, doc?: object) => {
    const text = doc ? JSON.stringify(doc) : '';
    const entry = { item: put({ id, ...item }, text), ...(doc && { doc: doc as never }) };
    items.value = new Map([...items.value, [id, entry]]);
  };
  add(ID, { name: 'Home', parents: [], appProperties: writeTags({ kind: 'vault', vault: ID }) });
  add('folder-system', {
    name: '_system',
    parents: [ID],
    appProperties: writeTags({ kind: 'system', vault: ID }),
  });
  folders['system'] = { v: 'folder-system', t: '2027', by: 'ann' };
  for (const { id: cat, folder } of registry.categories) {
    const appProperties = writeTags({ kind: 'category', vault: ID, cat });
    add(`folder-${cat}`, { name: folder, parents: [ID], appProperties });
    folders[cat] = { v: `folder-${cat}`, t: '2027', by: 'ann' };
  }
  const appProperties = writeTags({ kind: 'vaultdoc', vault: ID });
  const doc = { schema: 1, kind: 'vault', id: ID, folders, dismissed: {} };
  add('vault-doc', { name: 'vault.json', parents: [ID], appProperties }, doc);

  const editable = signal(true);
  return {
    app,
    id: ID,
    driveId: null,
    me: 'ann',
    role: 'owner',
    model: createModel(items, ID, 'ann'),
    docs: createDocs(device, ID, items),
    feed: createFeed(device, { id: ID, name: 'Home', driveId: null, role: 'owner' }, items),
    log: () => {},
    editable,
    makeReadOnly() {
      items.value = new Map(
        [...items.value].map(([id, entry]) => [
          id,
          { ...entry, item: { ...entry.item, capabilities: capabilities(false) } },
        ]),
      );
    },
  };
}

/** A file as it would be after an upload, without its bytes. */
export async function addFile(v: OpenVault, pageId: string, name: string): Promise<string> {
  const parent = v.model.pages.peek().get(pageId)?.folderId ?? '';
  const appProperties = writeTags({ kind: 'file', vault: v.id, id: pageId, status: 'filed' });
  const item = await v.app.drive.createText({ name, parents: [parent], appProperties }, name);
  await v.feed.ingest([item]);
  return item.id;
}
