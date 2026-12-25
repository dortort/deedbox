import { signal } from '@preact/signals';
import type { App } from '../../app.ts';
import type { AuthState } from '../../google/auth.ts';
import type { Capabilities, DriveItem } from '../../google/drive.ts';
import type { Items } from '../../sync/docs.ts';
import type { FileEntry, Register } from '../formats.ts';
import { createModel } from '../model.ts';
import type { OpenVault } from '../open.ts';
import { writeTags } from '../tags.ts';
import type { Tags } from '../tags.ts';
import type { FileDest } from './files.ts';

const VAULT = 'vault';
const ME = 'ann';
const DAY = 86_400_000;
const START = Date.UTC(2027, 0, 1);

interface TestFile {
  id: string;
  name?: string;
  dest?: FileDest;
  entry?: Partial<FileEntry>;
  item?: Partial<DriveItem>;
  can?: Partial<Capabilities>;
}

interface TestPage {
  id: string;
  type: string;
  title: string;
  can?: Partial<Capabilities>;
  folders?: { id: string; name: string; slot?: string }[];
  order?: string[];
  /** File IDs of other pages that are shown here too. */
  links?: Record<string, string>;
}

export interface TestVault {
  v: OpenVault;
  app: App;
  /** What the preferences hold. */
  ui: Map<string, unknown>;
}

const register = <T>(v: T): Register<T> => ({ v, t: '2027-01-01T00:00:00.000Z', by: ME });

/** An open household without a Drive behind it, for screens that only read the model. */
export function filesVault(o: {
  pages?: TestPage[];
  files?: TestFile[];
  role?: OpenVault['role'];
  content?: (fileId: string) => Promise<Blob>;
}): TestVault {
  const { pages = [], files = [], role = 'owner' } = o;
  const can = {
    canEdit: true,
    canTrash: true,
    canDelete: true,
    canShare: true,
    canAddChildren: true,
  };
  const items: Items = signal(new Map());
  let made = 0;
  const put = (id: string, tags: Omit<Tags, 'vault'>, item: Partial<DriveItem>, doc?: object) => {
    made += 1;
    const at = new Date(START + made * DAY).toISOString();
    const whole: DriveItem = {
      id,
      name: id,
      mimeType: 'application/vnd.google-apps.folder',
      createdTime: at,
      modifiedTime: at,
      trashed: false,
      ownedByMe: true,
      owners: [{ permissionId: ME, displayName: 'Ann Stone' }],
      appProperties: writeTags({ vault: VAULT, ...tags }),
      capabilities: can,
      ...item,
    };
    const next = new Map(items.value);
    next.set(id, { item: whole, ...(doc && { doc: doc as never }) });
    items.value = next;
  };

  if (role !== 'partial') {
    const inRoot = { parents: [VAULT] };
    put(VAULT, { kind: 'vault' }, {});
    put('inbox', { kind: 'inbox' }, { name: 'Inbox', ...inRoot });
    put('system', { kind: 'system' }, inRoot);
    const folders = { inbox: register('inbox'), system: register('system') };
    const name = register('Stone household');
    put('vault.json', { kind: 'vaultdoc' }, inRoot, { name, folders });
    const member = { name: 'Bob Reed', email: 'bob@example.com', role: 'full' };
    const members = { bob: register(member) };
    put('access.json', { kind: 'access' }, { parents: ['system'] }, { members });
  }
  for (const page of pages) {
    const [cat = ''] = page.type.split('.');
    const capabilities = { ...can, ...page.can };
    const mine = files.filter(({ dest }) => dest?.to === 'page' && dest.pageId === page.id);
    const entries = mine.map((file) => [file.id, register(entryOf(file))]);
    const links = Object.entries(page.links ?? {}).map(([id, linkedFrom]) => {
      const file = files.find((found) => found.id === id) ?? { id };
      return [id, register({ ...entryOf(file), linkedFrom, shortcutId: `shortcut-${id}` })];
    });
    const doc = {
      id: page.id,
      type: register(page.type),
      title: register(page.title),
      files: Object.fromEntries([...entries, ...links]) as object,
      order: Object.fromEntries((page.order ?? []).map((id, i) => [id, register(i)])),
    };
    put(`folder-${page.id}`, { kind: 'page', id: page.id, cat }, { capabilities });
    const parents = [`folder-${page.id}`];
    const tags: Omit<Tags, 'vault'> = { kind: 'record', id: page.id, cat, type: page.type };
    put(`record-${page.id}`, tags, { capabilities, parents }, doc);
    for (const { id, name, slot } of page.folders ?? []) {
      const folder = { kind: 'folder', id: page.id, cat, ...(slot && { slot }) } as const;
      put(id, folder, { name, capabilities, parents });
    }
  }
  for (const file of files) {
    const { id, name = `${id}.pdf`, dest = { to: 'inbox' }, item } = file;
    const isFiled = dest.to === 'page';
    const parent = isFiled ? (dest.folderId ?? `folder-${dest.pageId}`) : 'inbox';
    put(
      id,
      { kind: 'file', status: isFiled ? 'filed' : 'inbox', ...(isFiled && { id: dest.pageId }) },
      {
        name,
        originalFilename: name,
        mimeType: 'application/pdf',
        size: '1200000',
        parents: [parent],
        capabilities: { ...can, ...file.can },
        ...item,
      },
    );
  }

  const ui = new Map<string, unknown>();
  const prefs = signal<object>({});
  const state = signal<AuthState>({
    status: 'active',
    account: { memberId: ME, email: 'ann@example.com', name: 'Ann Stone', photoUrl: null },
    expiresAt: 0,
  });
  const app = {
    auth: { state },
    cache: { blobs: async () => [], blob: async () => null, sealBlob: async () => {} },
    clock: { now: () => START },
    drive: { content: (id: string) => o.content?.(id) ?? Promise.reject(new Error('no content')) },
    private: {
      doc: () => ({
        value: prefs,
        edit: async (change: (e: unknown) => void) =>
          change({
            set([, key = '']: string[], value: unknown) {
              ui.set(key, value);
              prefs.value = {
                ui: Object.fromEntries([...ui].map(([k, found]) => [k, register(found)])),
              };
            },
          }),
      }),
    },
  } as unknown as App;
  const v = {
    app,
    id: VAULT,
    driveId: null,
    me: ME,
    role,
    model: createModel(items, VAULT, ME),
    editable: signal(true),
    log: () => {},
  } as unknown as OpenVault;
  Object.assign(app, { vault: signal(v) });
  return { v, app, ui };
}

function entryOf({ entry }: TestFile): FileEntry {
  return {
    docType: null,
    summary: null,
    keywords: [],
    extracted: {},
    addedBy: ME,
    addedAt: '2027-01-01T00:00:00.000Z',
    source: 'upload',
    ...entry,
  };
}
