import { computed } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import { categoryOf, pageType } from '@deedbox/registry';
import type { PageType } from '@deedbox/registry';
import type { Json } from '../core/json.ts';
import type { Capabilities, DriveItem } from '../google/drive.ts';
import type { Items } from '../sync/docs.ts';
import { live } from '../sync/registers.ts';
import type { FileEntry, ManifestDoc, PageDoc, Register, VaultDoc } from './formats.ts';
import { readTags } from './tags.ts';
import type { TagKind, Tags } from './tags.ts';

export interface Model {
  vault: ReadonlySignal<VaultDoc | null>;
  pages: ReadonlySignal<ReadonlyMap<string, Page>>;
  files: ReadonlySignal<ReadonlyMap<string, VaultFile>>;
  folders: ReadonlySignal<ReadonlyMap<string, VaultFolder>>;
  /** Records that are there, but whose document nobody can make sense of. */
  unreadable: ReadonlySignal<readonly UnreadableRecord[]>;
  item(id: string): DriveItem | undefined;
  /** Everything of one kind, the oldest first. For documents that exist once, the first one counts. */
  items(kind: TagKind): readonly DriveItem[];
  system<T>(kind: 'access' | 'links' | 'score' | 'manifest'): ReadonlySignal<T | null>;
  /** Also true when neither `vault.json` nor the own manifest can tell. */
  locked: ReadonlySignal<boolean>;
}

export interface Page {
  id: string;
  doc: PageDoc;
  type: PageType | null;
  category: string;
  title: string;
  recordId: string;
  folderId: string | null;
  can: Capabilities;
  modifiedAt: string;
}

export interface VaultFile {
  id: string;
  item: DriveItem;
  pageId: string | null;
  folderId: string | null;
  entry: FileEntry | null;
  status: 'inbox' | 'filed';
  can: Capabilities;
}

export interface VaultFolder {
  id: string;
  name: string;
  pageId: string;
  order: number;
  slot: string | null;
  accountId: string | null;
  can: Capabilities;
}

export interface UnreadableRecord {
  id: string;
  category: string;
  /** As its folder is called in Drive. */
  name: string;
  /** The document itself. */
  item: DriveItem;
  link?: string;
}

interface Tagged {
  item: DriveItem;
  tags: Tags;
  doc: Json | undefined;
}

type SystemKind = Parameters<Model['system']>[0];

const NEVER_SET: Register<never> = { v: null, t: '', by: '' };

/** Documents only hold the registers that somebody has set, so readers get the rest from here. */
const BLANK_PAGE = {
  type: NEVER_SET,
  title: NEVER_SET,
  archived: NEVER_SET,
  notes: NEVER_SET,
  fields: {},
  connections: {},
  reminders: {},
  reminderState: {},
  files: {},
  removed: {},
  folders: {},
  order: {},
  accounts: {},
  accountNumbers: {},
};
const BLANK_VAULT = { name: NEVER_SET, folders: {}, order: {}, onboarding: {}, dismissed: {} };
const BLANK_SYSTEM: Record<SystemKind, object> = {
  access: { members: {} },
  links: { links: {} },
  score: { snapshots: {} },
  manifest: { items: {} },
};

/** The same on every device, whatever order the items arrived in. */
export function oldestFirst(a: DriveItem, b: DriveItem): number {
  return a.createdTime < b.createdTime || (a.createdTime === b.createdTime && a.id < b.id) ? -1 : 1;
}

/** `me` is the member whose own manifest counts. */
export function createModel(items: Items, vaultId: string, me: string): Model {
  const byKind = computed(() => {
    const kinds = new Map<TagKind, Tagged[]>();
    for (const { item, doc } of items.value.values()) {
      const tags = readTags(item.appProperties);
      if (tags?.vault !== vaultId || item.trashed) continue;
      const same = kinds.get(tags.kind);
      if (same) same.push({ item, tags, doc });
      else kinds.set(tags.kind, [{ item, tags, doc }]);
    }
    for (const found of kinds.values()) found.sort((a, b) => oldestFirst(a.item, b.item));
    return kinds;
  });
  const all = (kind: TagKind) => byKind.value.get(kind) ?? [];
  const tagsOf = (id: string | undefined) =>
    id === undefined ? null : readTags(items.value.get(id)?.item.appProperties);

  const vault = computed(() => {
    const doc = all('vaultdoc').find((found) => found.doc !== undefined)?.doc;
    return doc === undefined ? null : { ...BLANK_VAULT, ...(doc as unknown as VaultDoc) };
  });

  /** With the pages that wait in the trash of their owner. */
  const everyPage = computed(() => {
    const folders = new Map<string | undefined, string>();
    for (const { item, tags } of all('page')) {
      if (!folders.has(tags.id)) folders.set(tags.id, item.id);
    }
    const pages = new Map<string, Page>();
    for (const { item, tags, doc: stored } of all('record')) {
      if (stored === undefined) continue;
      const doc = { ...BLANK_PAGE, ...(stored as unknown as PageDoc) };
      const id = doc.id ?? tags.id;
      if (id === undefined || pages.has(id)) continue;
      const type = doc.type.v ?? tags.type ?? '';
      pages.set(id, {
        id,
        doc,
        type: pageType(type) ?? null,
        category: categoryOf(type)?.id ?? tags.cat ?? '',
        title: doc.title.v ?? '',
        recordId: item.id,
        folderId: folders.get(id) ?? null,
        can: item.capabilities,
        modifiedAt: item.modifiedTime,
      });
    }
    return pages;
  });

  const removed = computed(() => {
    const ids = new Set<string>();
    for (const { doc } of everyPage.value.values()) {
      for (const id of Object.keys(live(doc.removed))) ids.add(id);
    }
    return ids;
  });
  const isRemoved = (id: string | null) => id !== null && removed.value.has(id);

  const pages = computed(
    () => new Map([...everyPage.value].filter(([, { folderId }]) => !isRemoved(folderId))),
  );
  const unreadable = computed(() => {
    const found = new Map<string, UnreadableRecord>();
    for (const { item, tags, doc } of all('record')) {
      const id = tags.id ?? item.id;
      const folder = all('page').find((page) => page.tags.id === id)?.item;
      if (doc !== undefined || everyPage.value.has(id) || isRemoved(folder?.id ?? null)) continue;
      const link = (folder ?? item).webViewLink;
      const name = folder?.name ?? '';
      const record = {
        id,
        category: categoryOf(tags.type ?? '')?.id ?? tags.cat ?? '',
        name,
        item,
      };
      if (!found.has(id)) found.set(id, { ...record, ...(link !== undefined && { link }) });
    }
    return [...found.values()];
  });
  const isHidden = (pageId: string | null) =>
    pageId !== null && everyPage.value.has(pageId) && !pages.value.has(pageId);

  const folders = computed(() => {
    const found = new Map<string, VaultFolder>();
    for (const { item, tags } of all('folder')) {
      const parent = tagsOf(item.parents?.[0]);
      const pageId = (parent?.kind === 'page' ? parent.id : tags.id) ?? null;
      if (pageId === null || isHidden(pageId) || isRemoved(item.id)) continue;
      const doc = pages.value.get(pageId)?.doc;
      const entry = doc?.folders[item.id]?.v;
      found.set(item.id, {
        id: item.id,
        name: item.name,
        pageId,
        order: doc?.order[item.id]?.v ?? Number.MAX_SAFE_INTEGER,
        slot: entry?.slot ?? tags.slot ?? null,
        accountId: entry?.accountId ?? null,
        can: item.capabilities,
      });
    }
    return found;
  });

  /** The folder a file is in decides. Its tags do when this person cannot see that folder. */
  function place({ item, tags }: Tagged): Pick<VaultFile, 'pageId' | 'folderId' | 'status'> {
    const parentId = item.parents?.[0];
    const parent = tagsOf(parentId);
    if (parent?.kind === 'inbox') return { pageId: null, folderId: null, status: 'inbox' };
    if (parent?.kind === 'page' || parent?.kind === 'folder') {
      const folderId = (parent.kind === 'folder' && parentId) || null;
      return { pageId: parent.id ?? null, folderId, status: 'filed' };
    }
    const status = tags.status === 'filed' ? 'filed' : 'inbox';
    return { pageId: tags.id ?? null, folderId: null, status };
  }

  const files = computed(() => {
    const found = new Map<string, VaultFile>();
    for (const tagged of all('file')) {
      const { item, tags } = tagged;
      const at = place(tagged);
      if (tags.status === 'removed' || isRemoved(item.id)) continue;
      if (isHidden(at.pageId) || isRemoved(at.folderId)) continue;
      const register = at.pageId && pages.value.get(at.pageId)?.doc.files[item.id];
      const entry = (register && !register.del && register.v) || null;
      found.set(item.id, { id: item.id, item, ...at, entry, can: item.capabilities });
    }
    return found;
  });

  const system = new Map<SystemKind, ReadonlySignal<unknown>>();
  const readSystem = (kind: SystemKind) =>
    computed(() => {
      const mine = ({ doc }: Tagged) =>
        doc !== undefined &&
        (kind !== 'manifest' || (doc as unknown as ManifestDoc).memberId === me);
      const doc = all(kind).find(mine)?.doc;
      return doc === undefined ? null : { ...BLANK_SYSTEM[kind], ...(doc as object) };
    });
  function systemDoc<T>(kind: SystemKind): ReadonlySignal<T | null> {
    let doc = system.get(kind);
    if (!doc) system.set(kind, (doc = readSystem(kind)));
    return doc as ReadonlySignal<T | null>;
  }

  return {
    vault,
    pages,
    files,
    folders,
    unreadable,
    item: (id) => items.value.get(id)?.item,
    items: (kind) => all(kind).map(({ item }) => item),
    system: systemDoc,
    locked: computed(() => {
      const { locks } = vault.value ?? {};
      if (locks && !locks.del && locks.v) return true;
      const manifest = systemDoc<ManifestDoc>('manifest').value;
      if (vault.value) return manifest?.locked?.v === true;
      // Without a document that says they are off, a value could be written in plain text.
      return all('vaultdoc').length > 0 || manifest?.locked?.v !== false;
    }),
  };
}
